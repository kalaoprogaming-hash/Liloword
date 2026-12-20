// Liloword · fonction serveur : pseudo, progression, échelles vérifiées (même moteur que l'app) et classements.
// Données dans le schéma privé « liloword » (projet Supabase partagé avec Kalword), lu par connexion Postgres directe.
import postgres from 'https://deno.land/x/postgresjs@v3.4.5/mod.js';
import './engine.js';
import { DATA_URLS, DICT_HASH, LEVELS_HASH } from './config.js';

const LW = (globalThis as any).LW;
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 3, idle_timeout: 20 });
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || 'https://kwocfntnpsambrdakjpi.supabase.co';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';   // clé publique du projet, fournie par Supabase à la fonction
const ORIGINS = ['https://kalaoprogaming-hash.github.io', 'https://kalao14.github.io', 'https://liloword.com', 'https://www.liloword.com', 'http://127.0.0.1:8766', 'http://localhost:8766'];
const NO_TIME = 2147483647;

type Body = Record<string, any>;
function cors(req: Request): Record<string, string> {
  const o = req.headers.get('origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0],
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}
const json = (req: Request, status: number, data: unknown) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors(req), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

/* ---------------- joueur connecté (jeton Supabase Auth vérifié auprès du serveur d'authentification) ---------------- */
const tokens = new Map<string, { uid: string; until: number }>();
async function userOf(req: Request): Promise<string | null> {
  const m = /^Bearer\s+([\w-]+\.[\w-]+\.[\w-]+)$/.exec(req.headers.get('authorization') ?? '');
  const jwt = m ? m[1] : '';
  if (!jwt || jwt.length > 4000) return null;
  const hit = tokens.get(jwt);
  if (hit && hit.until > Date.now()) return hit.uid;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { authorization: 'Bearer ' + jwt, apikey: ANON } });
  if (!r.ok) return null;
  const u = await r.json();
  if (!isUuid(u?.id)) return null;
  let exp = Date.now() + 300e3;
  try { const p = JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); if (p.exp) exp = Math.min(exp, p.exp * 1000); } catch { /* contenu illisible */ }
  if (tokens.size > 5000) tokens.clear();
  tokens.set(jwt, { uid: u.id, until: exp });
  return u.id;
}

/* ---------------- fichiers publiés par l'app (dictionnaire, niveaux) : vérifiés par leur empreinte ---------------- */
async function pinned(file: string, hash: string): Promise<string | null> {
  const [row] = await sql`select body from liloword.dict where hash = ${hash}`;
  if (row) return row.body;
  for (const t of DATA_URLS) {
    const u = t.replace('{f}', file);
    try {
      const r = await fetch(u);
      if (!r.ok) continue;
      const txt = await r.text();
      if (hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt))) !== hash) { console.error('fichier différent', u); continue; }
      await sql`insert into liloword.dict (hash, body) values (${hash}, ${txt}) on conflict (hash) do nothing`;
      return txt;
    } catch (e) { console.error(file, u, String(e)); }
  }
  return null;
}
let DICT: Set<string> | null = null, LEVELS: any = null;
async function data() {
  if (!DICT) { const t = await pinned('mots.txt', DICT_HASH); if (t) DICT = LW.parseWords(t); }
  if (!LEVELS) { const t = await pinned('niveaux.txt', LEVELS_HASH); if (t) LEVELS = LW.parseLevels(t); }
  return DICT && LEVELS ? { dict: DICT, levels: LEVELS } : null;
}
const today = (levels: any) => LW.dayNumber(levels, new Date());

/* ---------------- pseudo ---------------- */
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const RESERVES = ['admin', 'administrateur', 'moderateur', 'liloword', 'kalword', 'kalao', 'groupekalao', 'support', 'officiel', 'anonyme'];
const INTERDITS = ['connard', 'connasse', 'salope', 'encule', 'enculer', 'batard', 'bougnoul', 'youpin', 'hitler', 'negro', 'negre', 'pedophile', 'nique', 'niquer', 'putain', 'grossepute', 'filsdepute', 'fdp', 'ntm', 'tafiole', 'tapette', 'fuck', 'bitch', 'nazi'];
function pseudoError(p: unknown): string | null {
  if (typeof p !== 'string') return 'Pseudo manquant.';
  const s = p.trim();
  if (!/^[\p{L}\p{N}_.-]{3,16}$/u.test(s)) return 'De 3 à 16 caractères : lettres, chiffres, point, tiret ou tiret bas.';
  const f = fold(s);
  if (RESERVES.includes(f) || INTERDITS.some(w => f.includes(w)) || ['pute', 'pd', 'con'].includes(f) || /^joueur/.test(f)) return 'Ce pseudo n’est pas autorisé.';
  return null;
}

async function me(req: Request, uid: string) {
  const [p] = await sql`select pseudo from liloword.players where user_id = ${uid}`;
  const [s] = await sql`select data from liloword.saves where user_id = ${uid}`;
  const lv = await sql`select level, moves, stars, chain from liloword.levels where user_id = ${uid} order by level`;
  return json(req, 200, { player: p ? { pseudo: p.pseudo } : null, save: s ? s.data : null, levels: lv.map((r: any) => [r.level, r.moves, r.stars, r.chain]) });
}
async function setPseudo(req: Request, uid: string, b: Body) {
  const e = pseudoError(b.pseudo);
  if (e) return json(req, 400, { error: e });
  const pseudo = b.pseudo.trim();
  try {
    await sql`insert into liloword.players (user_id, pseudo) values (${uid}, ${pseudo})
              on conflict (user_id) do update set pseudo = excluded.pseudo, updated_at = now()`;
  } catch (err) {
    if (String(err).includes('players_pseudo_key')) return json(req, 409, { error: 'Ce pseudo est déjà pris.' });
    throw err;
  }
  return json(req, 200, { ok: true, pseudo });
}
async function save(req: Request, uid: string, b: Body) {
  const txt = JSON.stringify(b.data ?? null);
  if (!b.data || typeof b.data !== 'object' || Array.isArray(b.data) || txt.length > 65536) return json(req, 400, { error: 'sauvegarde invalide' });
  await sql`insert into liloword.saves (user_id, data) values (${uid}, ${sql.json(b.data)})
            on conflict (user_id) do update set data = excluded.data, updated_at = now()`;
  return json(req, 200, { ok: true });
}

/* ---------------- niveaux : échelle revérifiée, meilleur score gardé ---------------- */
async function keepLevel(uid: string, n: number, moves: number, stars: number, chain: string) {
  await sql`insert into liloword.levels (user_id, level, moves, stars, chain) values (${uid}, ${n}, ${moves}, ${stars}, ${chain})
            on conflict (user_id, level) do update set
              stars = greatest(liloword.levels.stars, excluded.stars),
              chain = case when excluded.moves < liloword.levels.moves then excluded.chain else liloword.levels.chain end,
              updated_at = case when excluded.moves < liloword.levels.moves then now() else liloword.levels.updated_at end,
              moves = least(liloword.levels.moves, excluded.moves)`;
}
async function totals(uid: string) {
  const [t] = await sql`insert into liloword.totals (user_id, stars, levels)
                        select ${uid}, coalesce(sum(stars), 0), count(*) from liloword.levels where user_id = ${uid}
                        on conflict (user_id) do update set stars = excluded.stars, levels = excluded.levels,
                          updated_at = case when liloword.totals.stars <> excluded.stars or liloword.totals.levels <> excluded.levels then now() else liloword.totals.updated_at end
                        returning stars, levels, updated_at`;
  const [r] = await sql`select count(*)::int + 1 as r from liloword.totals
                        where stars > ${t.stars} or (stars = ${t.stars} and levels > ${t.levels})
                           or (stars = ${t.stars} and levels = ${t.levels} and updated_at < ${t.updated_at})`;
  return { stars: t.stars, levels: t.levels, rank: r.r };
}
function checkLevel(d: any, n: unknown, chain: unknown) {
  if (!Number.isInteger(n) || (n as number) < 1 || (n as number) > d.levels.levels.length) return { ok: false, err: 'niveau inconnu' };
  const lv = d.levels.levels[(n as number) - 1];
  const r = LW.check(d.dict, lv.a, lv.b, chain);
  return r.ok ? { ok: true, moves: r.moves, stars: LW.stars(r.moves, lv.par) } : { ok: false, err: r.err };
}
async function submitLevel(req: Request, uid: string, b: Body, d: any) {
  const c = checkLevel(d, b.n, b.chain);
  if (!c.ok) return json(req, 422, { error: 'échelle refusée (' + c.err + ')' });
  await keepLevel(uid, b.n, c.moves!, c.stars!, b.chain.join(' '));
  const t = await totals(uid);
  return json(req, 200, { ok: true, moves: c.moves, levelStars: c.stars, stars: t.stars, levels: t.levels, rank: t.rank });
}
/* reprise d'une progression faite hors connexion : [[niveau, « MOT MOT MOT »], …] */
async function batch(req: Request, uid: string, b: Body, d: any) {
  if (!Array.isArray(b.levels) || b.levels.length > 300) return json(req, 400, { error: 'paramètres' });
  let ok = 0, refused = 0;
  for (const x of b.levels) {
    const chain = Array.isArray(x) && typeof x[1] === 'string' && x[1].length <= 500 ? x[1].split(' ') : null;
    const c = chain ? checkLevel(d, x[0], chain) : { ok: false };
    if (!c.ok) { refused++; continue; }
    await keepLevel(uid, x[0], c.moves!, c.stars!, chain!.join(' '));
    ok++;
  }
  const t = await totals(uid);
  return json(req, 200, { ok: true, accepted: ok, refused, stars: t.stars, levels: t.levels, rank: t.rank });
}

/* ---------------- défi du jour : le temps est compté par le serveur depuis le premier « start » ---------------- */
function dayOk(d: any, day: unknown) { const now = today(d.levels); return Number.isInteger(day) && (day as number) >= now - 1 && (day as number) <= now; }
async function start(req: Request, uid: string, b: Body, d: any) {
  if (!dayOk(d, b.day)) return json(req, 400, { error: 'Ce défi est terminé.' });
  const [row] = await sql`insert into liloword.daily (user_id, day) values (${uid}, ${b.day})
                          on conflict (user_id, day) do update set day = excluded.day returning started_at, moves, secs`;
  return json(req, 200, { ok: true, startedAt: row.started_at, moves: row.moves, secs: row.secs });
}
async function dayRank(day: number, moves: number, secs: number | null, doneAt: Date) {
  const s = secs ?? NO_TIME;
  const [r] = await sql`select count(*)::int + 1 as r from liloword.daily where day = ${day} and moves is not null and (
                          moves < ${moves} or (moves = ${moves} and coalesce(secs, ${NO_TIME}) < ${s})
                          or (moves = ${moves} and coalesce(secs, ${NO_TIME}) = ${s} and done_at < ${doneAt}))`;
  return r.r;
}
async function submitDay(req: Request, uid: string, b: Body, d: any) {
  if (!dayOk(d, b.day)) return json(req, 400, { error: 'Ce défi est terminé.' });
  const p = LW.daily(d.levels, b.day);
  const r = LW.check(d.dict, p.a, p.b, b.chain);
  if (!r.ok) return json(req, 422, { error: 'échelle refusée (' + r.err + ')' });
  const [row] = await sql`insert into liloword.daily (user_id, day, moves, secs, chain, done_at) values (${uid}, ${b.day}, ${r.moves}, null, ${b.chain.join(' ')}, now())
                          on conflict (user_id, day) do update set
                            secs = case when liloword.daily.moves is null or excluded.moves < liloword.daily.moves
                                        then extract(epoch from now() - liloword.daily.started_at)::int else liloword.daily.secs end,
                            chain = case when liloword.daily.moves is null or excluded.moves < liloword.daily.moves then excluded.chain else liloword.daily.chain end,
                            done_at = case when liloword.daily.moves is null or excluded.moves < liloword.daily.moves then now() else liloword.daily.done_at end,
                            moves = case when liloword.daily.moves is null then excluded.moves else least(liloword.daily.moves, excluded.moves) end
                          returning moves, secs, done_at`;
  const rank = await dayRank(b.day, row.moves, row.secs, row.done_at);
  const [c] = await sql`select count(*)::int as n from liloword.daily where day = ${b.day} and moves is not null`;
  return json(req, 200, { ok: true, moves: row.moves, secs: row.secs, rank, count: c.n });
}

/* ---------------- classements ---------------- */
async function top(req: Request, uid: string | null, b: Body, d: any) {
  if (b.board === 'jour') {
    const day = Number.isInteger(b.day) ? b.day : today(d.levels);
    const rows = await sql`select coalesce(p.pseudo, 'Joueur ' || upper(substr(md5(x.user_id::text), 1, 4))) as pseudo, x.moves, x.secs
                           from liloword.daily x left join liloword.players p on p.user_id = x.user_id
                           where x.day = ${day} and x.moves is not null order by x.moves, x.secs nulls last, x.done_at limit 50`;
    let mine = null;
    if (uid) {
      const [m] = await sql`select moves, secs, done_at from liloword.daily where user_id = ${uid} and day = ${day} and moves is not null`;
      if (m) mine = { moves: m.moves, secs: m.secs, rank: await dayRank(day, m.moves, m.secs, m.done_at) };
    }
    return json(req, 200, { board: 'jour', day, rows: rows.map((r: any) => ({ pseudo: r.pseudo, moves: r.moves, secs: r.secs })), mine });
  }
  const rows = await sql`select coalesce(p.pseudo, 'Joueur ' || upper(substr(md5(t.user_id::text), 1, 4))) as pseudo, t.stars, t.levels
                         from liloword.totals t left join liloword.players p on p.user_id = t.user_id
                         where t.levels > 0 order by t.stars desc, t.levels desc, t.updated_at limit 50`;
  let mine = null;
  if (uid) {
    const [m] = await sql`select stars, levels, updated_at from liloword.totals where user_id = ${uid} and levels > 0`;
    if (m) {
      const [r] = await sql`select count(*)::int + 1 as r from liloword.totals where levels > 0 and (stars > ${m.stars} or (stars = ${m.stars} and levels > ${m.levels})
                              or (stars = ${m.stars} and levels = ${m.levels} and updated_at < ${m.updated_at}))`;
      mine = { stars: m.stars, levels: m.levels, rank: r.r };
    }
  }
  return json(req, 200, { board: 'etoiles', rows: rows.map((r: any) => ({ pseudo: r.pseudo, stars: r.stars, levels: r.levels })), mine });
}

/* ---------------- suppression : données Liloword, et le compte entier s'il ne sert pas à Kalword ---------------- */
async function remove(req: Request, uid: string) {
  await sql.begin(async (t: any) => {
    for (const tb of ['players', 'saves', 'levels', 'totals', 'daily']) await t`delete from ${t('liloword.' + tb)} where user_id = ${uid}`;
  });
  const [k] = await sql`select (select count(*) from public.scores where user_id = ${uid}) + (select count(*) from public.level_wins where user_id = ${uid})
                        + (select count(*) from public.purchases where user_id = ${uid}) as n`;
  let account = false;
  if (Number(k.n) === 0) { await sql`delete from auth.users where id = ${uid}`; account = true; }
  return json(req, 200, { ok: true, account });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
  let b: Body;
  if (req.method === 'GET') {
    // lecture seule, pour les contrôles : ?op=ping, ?op=data, ?op=top&board=jour
    const q = new URL(req.url).searchParams, day = Number(q.get('day'));
    b = { op: q.get('op') || 'ping', board: q.get('board') || undefined, day: Number.isInteger(day) && q.has('day') ? day : undefined };
    if (!['ping', 'data', 'top'].includes(b.op)) return json(req, 405, { error: 'POST attendu' });
  } else if (req.method === 'POST') {
    const t = await req.text();
    if (t.length > 200_000) return json(req, 413, { error: 'trop volumineux' });
    try { b = JSON.parse(t || '{}'); } catch { return json(req, 400, { error: 'JSON invalide' }); }
    if (!b || typeof b !== 'object') b = {};
  } else return json(req, 405, { error: 'POST attendu' });
  const op = String(b.op || '');
  try {
    if (op === 'ping') return json(req, 200, { ok: true, dict: DICT_HASH, levels: LEVELS_HASH, anon: ANON.length > 0 });
    const d = await data();
    if (!d) return json(req, 503, { error: 'mots indisponibles sur le serveur' });
    if (op === 'data') return json(req, 200, { ok: true, words: d.dict.size, levels: d.levels.levels.length, days: d.levels.days.length, today: today(d.levels) });
    if (op === 'top') return await top(req, await userOf(req).catch(() => null), b, d);
    const uid = await userOf(req);
    if (!uid) return json(req, 401, { error: 'connexion requise' });
    switch (op) {
      case 'me': return await me(req, uid);
      case 'pseudo': return await setPseudo(req, uid, b);
      case 'save': return await save(req, uid, b);
      case 'start': return await start(req, uid, b, d);
      case 'submit': return b.kind === 'jour' ? await submitDay(req, uid, b, d) : await submitLevel(req, uid, b, d);
      case 'batch': return await batch(req, uid, b, d);
      case 'delete': return await remove(req, uid);
      default: return json(req, 404, { error: 'opération inconnue' });
    }
  } catch (e) {
    console.error(op, String(e));
    return json(req, 500, { error: 'erreur serveur' });
  }
});
