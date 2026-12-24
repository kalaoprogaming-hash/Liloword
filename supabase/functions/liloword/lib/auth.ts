// Liloword · qui joue ? Un compte invité (jeton gardé sur le téléphone, sans e-mail), ou un compte Supabase
// (e-mail, Google, Facebook) ; à la première connexion, l'invité devient ce compte (rien n'est perdu).
import { sql, SUPABASE_URL, ANON, sha256, hmac, token, code, newSeed, isUuid, unb64url, intIn, normCode } from './core.ts';

export type Who = { pid: string; uid: string | null; seed: number; admin: boolean; plus: boolean; refCode: string; guest: boolean; merged?: boolean;
  device?: string };   // device : empreinte du jeton de ce téléphone

/* ---------- jetons Supabase : vérifiés sur place avec les clés publiques (JWKS), sinon auprès du serveur d'authentification ---------- */
let keys: { list: any[]; until: number } = { list: [], until: 0 };
const imported = new Map<string, CryptoKey>();
async function jwks() {
  if (keys.until > Date.now()) return keys.list;
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`);
    const j = r.ok ? await r.json() : null;
    keys = { list: Array.isArray(j?.keys) ? j.keys : [], until: Date.now() + 600_000 };
  } catch { keys = { list: [], until: Date.now() + 60_000 }; }
  return keys.list;
}
function part(s: string) { return JSON.parse(new TextDecoder().decode(unb64url(s))); }
const viaServer = new Map<string, { uid: string; until: number }>();
export async function userOf(req: Request): Promise<string | null> {
  const m = /^Bearer\s+([\w-]+\.[\w-]+\.[\w-]+)$/.exec(req.headers.get('authorization') ?? '');
  const jwt = m ? m[1] : '';
  if (!jwt || jwt.length > 4000) return null;
  let head: any, body: any;
  try { const p = jwt.split('.'); head = part(p[0]); body = part(p[1]); } catch { return null; }
  if (!body || typeof body.exp !== 'number' || body.exp * 1000 < Date.now()) return null;
  // un vrai compte connecté de ce projet : audience « authenticated », émis par son serveur d'authentification, pas une session anonyme
  const aud = Array.isArray(body.aud) ? body.aud : [body.aud];
  if (!aud.includes('authenticated') || body.is_anonymous === true) return null;
  if (body.iss !== undefined && (typeof body.iss !== 'string' || !body.iss.endsWith('/auth/v1'))) return null;
  if (head && (head.alg === 'ES256' || head.alg === 'RS256') && head.kid) {
    const jwk = (await jwks()).find((k: any) => k.kid === head.kid);
    if (jwk) {
      try {
        let key = imported.get(head.kid);
        if (!key) {
          const alg = head.alg === 'ES256' ? { name: 'ECDSA', namedCurve: 'P-256' } : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
          key = await crypto.subtle.importKey('jwk', jwk, alg, false, ['verify']);
          imported.set(head.kid, key);
        }
        const [h, p, s] = jwt.split('.');
        const ok = await crypto.subtle.verify(head.alg === 'ES256' ? { name: 'ECDSA', hash: 'SHA-256' } : { name: 'RSASSA-PKCS1-v1_5' },
          key, unb64url(s), new TextEncoder().encode(h + '.' + p));
        return ok && isUuid(body.sub) && body.role === 'authenticated' ? body.sub : null;
      } catch { return null; }
    }
  }
  // clé partagée (ancien système, HS256 seulement) : on demande au serveur d'authentification, réponse gardée 5 minutes
  if (!head || head.alg !== 'HS256') return null;
  const hit = viaServer.get(jwt);
  if (hit && hit.until > Date.now()) return hit.uid;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { authorization: 'Bearer ' + jwt, apikey: ANON } });
  if (!r.ok) return null;
  const u = await r.json();
  if (!isUuid(u?.id)) return null;
  if (viaServer.size > 5000) viaServer.clear();
  viaServer.set(jwt, { uid: u.id, until: Math.min(Date.now() + 300e3, body.exp * 1000) });
  return u.id;
}

/* ---------- comptes ---------- */
const row = (r: any): Who => ({ pid: r.pid, uid: r.user_id, seed: r.seed, admin: r.admin, plus: !!r.plus_until && new Date(r.plus_until) > new Date(),
  refCode: r.ref_code, guest: !r.user_id });

async function create(fields: { uid?: string; recoveryHash?: string; seed?: unknown; ref?: unknown }) {
  const seed = intIn(fields.seed, 1, 2147483647) ? fields.seed as number : newSeed();
  let by: string | null = null;
  if (typeof fields.ref === 'string') {
    const [p] = await sql`select pid from liloword.accounts where ref_code = ${normCode(fields.ref).slice(0, 6)}`;
    if (p) by = p.pid;
  }
  for (let i = 0; i < 5; i++) {
    try {
      const [r] = await sql`insert into liloword.accounts (user_id, recovery_hash, seed, ref_code, referred_by)
                            values (${fields.uid ?? null}, ${fields.recoveryHash ?? null}, ${seed}, ${code(6)}, ${by})
                            returning *`;
      return r;
    } catch (e) {
      if (!String(e).includes('ref_code')) throw e;   // code de parrainage déjà pris : on en tire un autre
    }
  }
  throw new Error('code de parrainage');
}

/* invité : jeton secret (gardé sur le téléphone) et code de sauvegarde (à noter), seules leurs empreintes sont gardées */
const TOKENS_MAX = 10;   // appareils par compte : au-delà, le plus ancien jeton ne marche plus
async function addToken(pid: string) {
  const t = token();
  await sql`insert into liloword.tokens (hash, pid) values (${await sha256(t)}, ${pid})`;
  await sql`delete from liloword.tokens where pid = ${pid} and hash not in
            (select hash from liloword.tokens where pid = ${pid} order by created_at desc limit ${TOKENS_MAX})`;
  return t;
}
export async function newGuest(b: Record<string, unknown>) {
  const rc = code(12);
  const r = await create({ recoveryHash: await hmac(rc), seed: b.seed, ref: b.ref });
  return { pid: r.pid, token: await addToken(r.pid), recovery: rc.replace(/(.{4})(?=.)/g, '$1-'), seed: r.seed, refCode: r.ref_code };
}
/* code de sauvegarde : un nouveau jeton pour ce téléphone ; les autres téléphones du joueur gardent le leur */
export async function restore(c: unknown) {
  const rc = normCode(c);
  if (rc.length !== 12) return null;
  const h = await hmac(rc);
  let [r] = await sql`select pid, seed, user_id from liloword.accounts where recovery_hash = ${h}`;
  if (!r) {   // ancien code (empreinte SHA-256 simple, avant le poivre) : accepté une fois, puis gardé en HMAC
    [r] = await sql`update liloword.accounts set recovery_hash = ${h} where recovery_hash = ${await sha256(rc)} returning pid, seed, user_id`;
  }
  return r ? { pid: r.pid, token: await addToken(r.pid), seed: r.seed, linked: !!r.user_id } : null;
}
export async function newRecovery(pid: string) {
  const rc = code(12);
  await sql`update liloword.accounts set recovery_hash = ${await hmac(rc)} where pid = ${pid}`;
  return rc.replace(/(.{4})(?=.)/g, '$1-');
}

async function guestOf(req: Request) {
  const h = req.headers.get('x-lilo-id') || '';
  const m = /^([0-9a-f-]{36})\.([\w-]{43})$/.exec(h);
  if (!m || !isUuid(m[1])) return null;
  // le jeton suffit (256 bits) ; l'identifiant qui l'accompagne peut être ancien après une fusion de comptes
  const th = await sha256(m[2]);
  const [r] = await sql`select a.*, t.used_at as token_used from liloword.tokens t join liloword.accounts a on a.pid = t.pid where t.hash = ${th}`;
  if (r && Date.now() - new Date(r.token_used).getTime() > 864e5) await sql`update liloword.tokens set used_at = now() where hash = ${th}`;
  return r ? { ...r, device: th } : null;
}

/* fusion d'un invité dans un compte existant (même joueur sur un nouveau téléphone, déjà connecté ailleurs) */
async function merge(from: string, to: string) {
  await sql.begin(async (t: any) => {
    await t`insert into liloword.levels (pid, level, path, words, stars, gem, vi, ranked, chain, log, secs, created_at, updated_at)
            select ${to}, level, path, words, stars, gem, vi, ranked, chain, log, secs, created_at, updated_at from liloword.levels where pid = ${from}
            on conflict (pid, level) do update set
              stars = greatest(liloword.levels.stars, excluded.stars), gem = liloword.levels.gem or excluded.gem,
              chain = case when excluded.path < liloword.levels.path then excluded.chain else liloword.levels.chain end,
              log = case when excluded.path < liloword.levels.path then excluded.log else liloword.levels.log end,
              secs = least(coalesce(liloword.levels.secs, excluded.secs), coalesce(excluded.secs, liloword.levels.secs)),
              path = least(liloword.levels.path, excluded.path)`;
    await t`insert into liloword.reveals (pid, level, n) select ${to}, level, n from liloword.reveals where pid = ${from}
            on conflict (pid, level) do update set n = greatest(liloword.reveals.n, excluded.n)`;
    await t`insert into liloword.daily (pid, day, started_at, path, words, secs, chain, log, play_secs, ranked, done_at)
            select ${to}, day, started_at, path, words, secs, chain, log, play_secs, ranked, done_at from liloword.daily where pid = ${from}
            on conflict (pid, day) do update set
              path = case when liloword.daily.path is null or excluded.path < liloword.daily.path then excluded.path else liloword.daily.path end,
              secs = case when liloword.daily.path is null or excluded.path < liloword.daily.path then excluded.secs else liloword.daily.secs end,
              chain = case when liloword.daily.path is null or excluded.path < liloword.daily.path then excluded.chain else liloword.daily.chain end,
              done_at = coalesce(liloword.daily.done_at, excluded.done_at)`;
    await t`update liloword.course set pid = ${to} where pid = ${from}`;
    await t`insert into liloword.duel_results (code, pid, started_at, path, words, secs, chain, done_at)
            select code, ${to}, started_at, path, words, secs, chain, done_at from liloword.duel_results where pid = ${from} on conflict do nothing`;
    await t`update liloword.push_subs set pid = ${to} where pid = ${from}`;
    await t`update liloword.tokens set pid = ${to} where pid = ${from}`;   // ce téléphone garde l'accès au compte fusionné
    await t`update liloword.gifts set pid = ${to} where pid = ${from}`;
    await t`insert into liloword.league (week, pid, tier, grp, points) select week, ${to}, tier, grp, points from liloword.league where pid = ${from}
            on conflict (week, pid) do update set points = liloword.league.points + excluded.points`;
    await t`insert into liloword.players (pid, pseudo, avatar) select ${to}, pseudo, avatar from liloword.players where pid = ${from}
            and not exists (select 1 from liloword.players where pid = ${to}) on conflict do nothing`;
    await t`delete from liloword.accounts where pid = ${from}`;
  });
}

/* l'identité d'une requête ; « create » : un compte Supabase sans compte Liloword en reçoit un (graine du téléphone si fournie) */
export async function identify(req: Request, b: Record<string, unknown>): Promise<Who | null> {
  const [uid, g] = await Promise.all([userOf(req), guestOf(req)]);
  let who: Who | null = null;
  if (uid) {
    const [acct] = await sql`select * from liloword.accounts where user_id = ${uid}`;
    if (acct) {
      who = row(acct);
      if (g && g.pid !== acct.pid && !g.user_id) { await merge(g.pid, acct.pid); who.merged = true; }
    } else if (g && !g.user_id) {
      const [r] = await sql`update liloword.accounts set user_id = ${uid} where pid = ${g.pid} returning *`;
      who = row(r);
    } else who = row(await create({ uid, seed: b.seed, ref: b.ref }));
  } else if (g) who = row(g);
  if (who && g) who.device = g.device;
  if (who) await sql`update liloword.accounts set seen_at = now() where pid = ${who.pid} and seen_at < now() - interval '10 minutes'`;
  return who;
}

/* appareils du compte : combien, et « déconnecter les autres » (téléphone perdu, code de sauvegarde vu par quelqu'un) */
export async function devices(pid: string) {
  const [r] = await sql`select count(*)::int as n from liloword.tokens where pid = ${pid}`;
  return r.n;
}
export async function logoutOthers(who: Who) {
  const gone = who.device
    ? await sql`delete from liloword.tokens where pid = ${who.pid} and hash <> ${who.device} returning hash`
    : await sql`delete from liloword.tokens where pid = ${who.pid} returning hash`;
  return gone.length;
}
