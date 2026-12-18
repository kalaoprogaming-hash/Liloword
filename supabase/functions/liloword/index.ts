// Liloword · fonction serveur : pseudo, progression, parties classées (rejouées par le serveur) et classements.
// Données dans le schéma privé « liloword » (projet Supabase partagé avec Kalword), lu par connexion Postgres directe.
import postgres from 'https://deno.land/x/postgresjs@v3.4.5/mod.js';
import './engine.js';
import { DICT_HASH, DICT_URLS } from './config.js';

const LW = (globalThis as any).LW;
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 3, idle_timeout: 20 });
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || 'https://kwocfntnpsambrdakjpi.supabase.co';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';   // clé publique du projet, fournie par Supabase à la fonction
const ORIGINS = ['https://kalaoprogaming-hash.github.io', 'https://kalao14.github.io', 'https://liloword.com', 'https://www.liloword.com', 'http://127.0.0.1:8766', 'http://localhost:8766'];

type Body = Record<string, any>;
function cors(req: Request): Record<string, string> {
  const o = req.headers.get('origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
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

/* ---------------- dictionnaire : même fichier que l'app, vérifié par son empreinte ---------------- */
let DICT: any = null;
async function getDict() {
  if (DICT) return DICT;
  let body = '';
  const [row] = await sql`select body from liloword.dict where hash = ${DICT_HASH}`;
  if (row) body = row.body;
  else {
    for (const u of DICT_URLS) {
      try {
        const r = await fetch(u);
        if (!r.ok) continue;
        const t = await r.text();
        if (hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))) !== DICT_HASH) { console.error('dictionnaire différent', u); continue; }
        body = t;
        await sql`insert into liloword.dict (hash, body) values (${DICT_HASH}, ${t}) on conflict (hash) do nothing`;
        break;
      } catch (e) { console.error('dictionnaire', u, String(e)); }
    }
  }
  if (!body) return null;
  DICT = LW.parseDict(body);
  return DICT;
}

/* ---------------- pseudo ---------------- */
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const RESERVES = ['admin', 'administrateur', 'moderateur', 'liloword', 'kalword', 'kalao', 'groupekalao', 'support', 'officiel', 'anonyme'];
const INTERDITS = ['connard', 'connasse', 'salope', 'encule', 'enculer', 'batard', 'bougnoul', 'youpin', 'hitler', 'negro', 'negre', 'pedophile', 'nique', 'niquer', 'putain', 'grossepute', 'filsdepute', 'fdp', 'ntm', 'tafiole', 'tapette', 'fuck', 'bitch', 'nazi'];
function pseudoError(p: unknown): string | null {
  if (typeof p !== 'string') return 'Pseudo manquant.';
  const s = p.trim();
  if (!/^[\p{L}\p{N}_.-]{3,16}$/u.test(s)) return 'De 3 à 16 caractères : lettres, chiffres, point, tiret ou tiret bas.';
  const f = fold(s);
  if (RESERVES.includes(f) || INTERDITS.some(w => f.includes(w)) || ['pute', 'pd', 'con'].includes(f)) return 'Ce pseudo n’est pas autorisé.';
  return null;
}

async function me(req: Request, uid: string) {
  const [p] = await sql`select pseudo, avatar from liloword.players where user_id = ${uid}`;
  const [s] = await sql`select data, updated_at from liloword.saves where user_id = ${uid}`;
  const [t] = await sql`select total, stars, levels from liloword.totals where user_id = ${uid}`;
  return json(req, 200, { player: p || null, save: s ? s.data : null, savedAt: s ? s.updated_at : null, total: t ? Number(t.total) : 0, stars: t ? t.stars : 0 });
}
async function setPseudo(req: Request, uid: string, b: Body) {
  const e = pseudoError(b.pseudo);
  if (e) return json(req, 400, { error: e });
  const pseudo = b.pseudo.trim(), avatar = Number.isInteger(b.avatar) && b.avatar >= 0 && b.avatar < 32 ? b.avatar : 0;
  try {
    await sql`insert into liloword.players (user_id, pseudo, avatar) values (${uid}, ${pseudo}, ${avatar})
              on conflict (user_id) do update set pseudo = excluded.pseudo, avatar = excluded.avatar, updated_at = now()`;
  } catch (err) {
    if (String(err).includes('players_pseudo_key')) return json(req, 409, { error: 'Ce pseudo est déjà pris.' });
    throw err;
  }
  return json(req, 200, { ok: true, pseudo, avatar });
}
async function save(req: Request, uid: string, b: Body) {
  const txt = JSON.stringify(b.data ?? null);
  if (!b.data || typeof b.data !== 'object' || txt.length > 65536) return json(req, 400, { error: 'sauvegarde invalide' });
  await sql`insert into liloword.saves (user_id, data) values (${uid}, ${sql.json(b.data)})
            on conflict (user_id) do update set data = excluded.data, updated_at = now()`;
  return json(req, 200, { ok: true });
}

/* ---------------- parties classées ---------------- */
async function start(req: Request, uid: string, b: Body) {
  const level = b.level;
  if (!Number.isInteger(level) || level < 1 || level > 100000) return json(req, 400, { error: 'niveau' });
  const [n] = await sql`select count(*)::int as n from liloword.seeds where user_id = ${uid} and created_at > now() - interval '1 hour'`;
  if (n.n >= 150) return json(req, 429, { error: 'Trop de parties d’un coup : réessaie dans quelques minutes.' });
  const seed = hex(crypto.getRandomValues(new Uint8Array(12)).buffer);
  const [s] = await sql`insert into liloword.seeds (user_id, level, seed) values (${uid}, ${level}, ${seed}) returning id`;
  await sql`delete from liloword.seeds where user_id = ${uid} and created_at < now() - interval '3 days'`;
  return json(req, 200, { id: s.id, seed, dict: DICT_HASH });
}
async function submit(req: Request, uid: string, b: Body) {
  if (!isUuid(b.id) || !Array.isArray(b.log) || b.log.length > 400) return json(req, 400, { error: 'paramètres' });
  const [s] = await sql`update liloword.seeds set used_at = now() where id = ${b.id} and user_id = ${uid} and used_at is null
                        and created_at > now() - interval '2 days' returning level, seed`;
  if (!s) return json(req, 409, { error: 'partie déjà envoyée ou expirée' });
  const dict = await getDict();
  if (!dict) { await sql`update liloword.seeds set used_at = null where id = ${b.id}`; return json(req, 503, { error: 'dictionnaire indisponible' }); }
  const g = LW.replay(dict, s.level, s.seed, b.log);
  if (!g || !g.over) return json(req, 422, { error: 'partie invalide' });
  if (Number.isInteger(b.score) && b.score !== g.score) console.error('score différent', uid, s.level, b.score, g.score);
  let best = 0, rank = 0;
  if (g.won) {
    await sql`insert into liloword.scores (user_id, level, score, stars, words) values (${uid}, ${s.level}, ${g.score}, ${g.stars}, ${g.words.length})
              on conflict (user_id, level) do update set
                stars = greatest(liloword.scores.stars, excluded.stars),
                words = case when excluded.score > liloword.scores.score then excluded.words else liloword.scores.words end,
                created_at = case when excluded.score > liloword.scores.score then now() else liloword.scores.created_at end,
                score = greatest(liloword.scores.score, excluded.score)`;
    await sql`insert into liloword.totals (user_id, total, stars, levels)
              select ${uid}, coalesce(sum(score), 0), coalesce(sum(stars), 0), count(*) from liloword.scores where user_id = ${uid}
              on conflict (user_id) do update set total = excluded.total, stars = excluded.stars, levels = excluded.levels, updated_at = now()`;
    const [m] = await sql`select score from liloword.scores where user_id = ${uid} and level = ${s.level}`;
    best = m.score;
    const [r] = await sql`select count(*)::int + 1 as r from liloword.scores where level = ${s.level} and score > ${best}`;
    rank = r.r;
  }
  return json(req, 200, { won: g.won, score: g.score, stars: g.stars, words: g.words.length, best, rank, checked: Number.isInteger(b.score) ? b.score === g.score : null });
}

/* ---------------- classements ---------------- */
async function top(req: Request, uid: string | null, b: Body) {
  const level = Number.isInteger(b.level) && b.level > 0 ? b.level : 0;
  let rows, mine = null;
  if (level) {
    rows = await sql`select p.pseudo, p.avatar, s.score, s.stars from liloword.scores s join liloword.players p on p.user_id = s.user_id
                     where s.level = ${level} order by s.score desc, s.created_at asc limit 50`;
    if (uid) {
      const [m] = await sql`select score, stars from liloword.scores where user_id = ${uid} and level = ${level}`;
      if (m) { const [r] = await sql`select count(*)::int + 1 as r from liloword.scores where level = ${level} and score > ${m.score}`; mine = { score: m.score, stars: m.stars, rank: r.r }; }
    }
  } else {
    rows = await sql`select p.pseudo, p.avatar, t.total as score, t.stars, t.levels from liloword.totals t join liloword.players p on p.user_id = t.user_id
                     where t.total > 0 order by t.total desc, t.updated_at asc limit 50`;
    if (uid) {
      const [m] = await sql`select total, stars, levels from liloword.totals where user_id = ${uid}`;
      if (m) { const [r] = await sql`select count(*)::int + 1 as r from liloword.totals where total > ${m.total}`; mine = { score: Number(m.total), stars: m.stars, levels: m.levels, rank: r.r }; }
    }
  }
  return json(req, 200, { level, rows: rows.map((r: any) => ({ pseudo: r.pseudo, avatar: r.avatar, score: Number(r.score), stars: r.stars, levels: r.levels ?? undefined })), mine });
}

/* ---------------- suppression : données Liloword, et le compte entier s'il ne sert pas à Kalword ---------------- */
async function remove(req: Request, uid: string) {
  await sql.begin(async (t: any) => {
    for (const tb of ['players', 'saves', 'seeds', 'scores', 'totals']) await t`delete from ${t('liloword.' + tb)} where user_id = ${uid}`;
  });
  const [k] = await sql`select (select count(*) from public.scores where user_id = ${uid}) + (select count(*) from public.level_wins where user_id = ${uid})
                        + (select count(*) from public.purchases where user_id = ${uid}) as n`;
  let account = false;
  if (Number(k.n) === 0) { await sql`delete from auth.users where id = ${uid}`; account = true; }
  return json(req, 200, { ok: true, account });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'POST attendu' });
  const t = await req.text();
  if (t.length > 200_000) return json(req, 413, { error: 'trop volumineux' });
  let b: Body;
  try { b = JSON.parse(t || '{}'); } catch { return json(req, 400, { error: 'JSON invalide' }); }
  if (!b || typeof b !== 'object') b = {};
  const op = String(b.op || '');
  try {
    if (op === 'top') return await top(req, await userOf(req).catch(() => null), b);
    if (op === 'ping') return json(req, 200, { ok: true, dict: DICT_HASH, anon: ANON.length > 0 });
    if (op === 'dict') { const d = await getDict(); return json(req, d ? 200 : 503, { ok: !!d, size: d ? d.size : 0, dict: DICT_HASH }); }
    const uid = await userOf(req);
    if (!uid) return json(req, 401, { error: 'connexion requise' });
    switch (op) {
      case 'me': return await me(req, uid);
      case 'pseudo': return await setPseudo(req, uid, b);
      case 'save': return await save(req, uid, b);
      case 'start': return await start(req, uid, b);
      case 'submit': return await submit(req, uid, b);
      case 'delete': return await remove(req, uid);
      default: return json(req, 404, { error: 'opération inconnue' });
    }
  } catch (e) {
    console.error(op, String(e));
    return json(req, 500, { error: 'erreur serveur' });
  }
});
