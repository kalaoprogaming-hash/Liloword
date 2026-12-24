// La vraie fonction serveur, servie en HTTP sur un port local, contre le Postgres local : pour les tests dans Chrome (tools/test.py).
//   bash tools/serveur/pg-local.sh ; node tools/build.mjs ; node tools/serveur/build-fn.mjs ; node tools/serveur/http.mjs [port]
// Réseau simulé comme dans server-test.mjs (clés de connexion, Wiktionnaire, services de notification).
// Routes d'essai sous /__test/ : user (compte connecté + jeton signé), admin?pid=, ago?pid=&kind=&ref=&s=, count?t=, pushed, tick.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { createHash, randomUUID, webcrypto } from 'node:crypto';
import postgres from 'postgres';
import * as LW from '../../supabase/functions/_shared/engine.js';

const PORT = +(process.argv[2] || 8787);
process.env.SUPABASE_DB_URL = process.env.PGURL || 'postgres://postgres@127.0.0.1:55433/postgres';
process.env.SUPABASE_URL = 'https://test.local';
process.env.SUPABASE_ANON_KEY = 'anon';
process.env.LILO_DEV = '1';   // adresses locales et services de test acceptés (jamais en ligne)
const ROOT = new URL('../../', import.meta.url).pathname;
const db = postgres(process.env.SUPABASE_DB_URL, { max: 3, onnotice: () => {} });
const sha = t => createHash('sha256').update(t, 'utf8').digest('hex');
const DATA = ROOT + 'src/data/';

async function reset() {
  for (const t of ['accounts', 'days', 'dict', 'duels', 'config', 'defs', 'events', 'errors', 'ratelimit', 'messages', 'flags', 'suspects']) await db`delete from ${db('liloword.' + t)}`;
  await db`delete from auth.users`;
  for (const f of readdirSync(DATA).filter(f => f.endsWith('.txt'))) {
    const t = readFileSync(DATA + f, 'utf8');
    await db`insert into liloword.dict (hash, body) values (${sha(t)}, ${t}) on conflict do nothing`;
  }
  const today = LW.dayNumber(new Date());
  const jours = existsSync(ROOT + 'tools/gen/cache/jours.tsv') ? readFileSync(ROOT + 'tools/gen/cache/jours.tsv', 'utf8').trim().split('\n').map(l => l.split('\t'))
    : [[String(today), 'VOIR', 'SOIN', '2']];
  for (const [d, a, b, p] of jours) if (Math.abs(+d - today) <= 9) await db`insert into liloword.days (day, a, b, par) values (${+d}, ${a}, ${b}, ${+p})`;
  await db`insert into liloword.config (key, value) values ('cron', ${db.json({ token: 'jeton-cron-test' })})`;
}
await reset();

// ---------- réseau simulé ----------
const kp = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const jwk = { ...(await webcrypto.subtle.exportKey('jwk', kp.publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
const b64 = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
async function es256(sub, email, provider = 'email') {
  const h = b64({ alg: 'ES256', kid: 'k1', typ: 'JWT' });
  const p = b64({ sub, email, exp: Math.floor(Date.now() / 1000) + 86400 * 30, iat: Math.floor(Date.now() / 1000), role: 'authenticated', aud: 'authenticated', app_metadata: { provider } });
  const sig = Buffer.from(await webcrypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.privateKey, Buffer.from(h + '.' + p))).toString('base64url');
  return h + '.' + p + '.' + sig;
}
const WIKI = {
  soin: "== {{langue|fr}} ==\n=== {{S|nom|fr}} ===\n'''soin''' {{m}}\n# [[attention|Attention]] que l'on porte à quelque chose.\n# {{au pluriel}} [[traitement|Traitements]] donnés à un malade.\n",
  voir: "== {{langue|fr}} ==\n=== {{S|verbe|fr}} ===\n'''voir'''\n# [[percevoir|Percevoir]] par les yeux.\n"
};
const pushed = [];
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u === 'https://test.local/auth/v1/.well-known/jwks.json') return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
  if (u.startsWith('https://test.local/auth/v1/user')) return new Response('{}', { status: 401 });
  if (u.startsWith('https://fr.wiktionary.org/')) {
    const page = decodeURIComponent(new URL(u).searchParams.get('page'));
    return WIKI[page] ? new Response(JSON.stringify({ parse: { title: page, wikitext: WIKI[page] } }), { status: 200 })
      : new Response(JSON.stringify({ error: { code: 'missingtitle' } }), { status: 200 });
  }
  pushed.push({ url: u, at: Date.now() });
  return new Response('', { status: 201 });
};
await import('./fn.mjs');
const H = globalThis.__handler;

const TABLES = new Set(['accounts', 'players', 'saves', 'levels', 'reveals', 'starts', 'flags', 'suspects', 'totals', 'daily', 'course', 'duels', 'duel_results',
  'league', 'gifts', 'reports', 'messages', 'events', 'errors', 'push_subs', 'tokens']);
async function test(u, res) {
  const q = u.searchParams, send = (o, st = 200) => { res.writeHead(st, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(o)); };
  switch (u.pathname) {
    case '/__test/user': {
      const uid = randomUUID(), email = (q.get('email') || 'joueur') + '@example.org', provider = q.get('provider') || 'email';
      await db`insert into auth.users (id, email, raw_app_meta_data) values (${uid}, ${email}, ${db.json({ provider })})`;
      return send({ uid, email, jwt: await es256(uid, email, provider) });
    }
    case '/__test/admin': await db`update liloword.accounts set admin = true where pid = ${q.get('pid')}`; return send({ ok: true });
    case '/__test/ago':
      await db`update liloword.starts set started_at = started_at - make_interval(secs => ${+q.get('s')}) where pid = ${q.get('pid')}`;
      return send({ ok: true });
    case '/__test/count': {
      const t = q.get('t');
      if (!TABLES.has(t)) return send({ error: 'table' }, 400);
      const pid = q.get('pid');
      const [r] = pid ? await db`select count(*)::int as n from ${db('liloword.' + t)} where pid = ${pid}` : await db`select count(*)::int as n from ${db('liloword.' + t)}`;
      return send(r);
    }
    case '/__test/rows': {
      const t = q.get('t');
      if (!TABLES.has(t)) return send({ error: 'table' }, 400);
      return send(await db`select * from ${db('liloword.' + t)} order by 1 desc limit 50`);
    }
    case '/__test/pushed': return send(pushed);
    case '/__test/reset': await reset(); return send({ ok: true });
    default: return send({ error: 'inconnu' }, 404);
  }
}

createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://127.0.0.1:' + PORT);
    if (u.pathname.startsWith('/__test/')) return await test(u, res);
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
    if (!headers.get('x-forwarded-for')) headers.set('x-forwarded-for', '10.0.0.' + (1 + (Math.random() * 200 | 0)));
    const r = await H(new Request('https://test.local/functions/v1/liloword' + u.search, { method: req.method, headers, body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? undefined : body }));
    const out = Buffer.from(await r.arrayBuffer());
    const h = {};
    r.headers.forEach((v, k) => { h[k] = v; });
    res.writeHead(r.status, h);
    res.end(out);
  } catch (e) {
    console.error(e);
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: String(e) }));
  }
}).listen(PORT, '127.0.0.1', () => console.log('fonction locale sur http://127.0.0.1:' + PORT));
