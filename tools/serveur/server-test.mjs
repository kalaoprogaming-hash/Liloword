// Prérequis : un Postgres de test vide avec supabase/schema.sql (et un schéma auth.users), puis : npm i esbuild postgres ; node tools/serveur/build-fn.mjs ; node tools/serveur/server-test.mjs
// Test de la vraie fonction serveur (anti-triche compris) contre un Postgres local.  node server-test.mjs
import { readFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import postgres from 'postgres';
const require = createRequire(import.meta.url);
process.env.SUPABASE_DB_URL = process.env.PGURL || 'postgres://postgres@127.0.0.1:55432/postgres';
process.env.SUPABASE_URL = 'https://test.local';
process.env.SUPABASE_ANON_KEY = 'anon';
const ROOT = new URL('../../', import.meta.url).pathname;
const db = postgres(process.env.SUPABASE_DB_URL, { max: 2, onnotice: () => {} });
const mots = readFileSync(ROOT + 'docs/mots.txt', 'utf8'), niveaux = readFileSync(ROOT + 'docs/niveaux.txt', 'utf8');
const sha = t => createHash('sha256').update(t, 'utf8').digest('hex');
for (const t of ['flags', 'suspects', 'starts', 'daily', 'levels', 'totals', 'saves', 'players', 'dict']) await db`delete from ${db('liloword.' + t)}`;
await db`delete from auth.users`;
await db`insert into liloword.dict (hash, body) values (${sha(mots)}, ${mots}), (${sha(niveaux)}, ${niveaux})`;
const users = {};
for (const k of ['A', 'B', 'C', 'D', 'E']) { users[k] = randomUUID(); await db`insert into auth.users (id) values (${users[k]})`; }
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = k => b64({ alg: 'HS256' }) + '.' + b64({ sub: users[k], exp: 4102444800 }) + '.sig' + k;
globalThis.fetch = async (url, opts) => {
  if (String(url).startsWith('https://test.local/auth/v1/user')) {
    const k = Object.keys(users).find(x => opts.headers.authorization === 'Bearer ' + tok(x));
    return k ? new Response(JSON.stringify({ id: users[k] }), { status: 200 }) : new Response('{}', { status: 401 });
  }
  throw new Error('pas de réseau dans ce test : ' + url);
};
await import('./fn.mjs');
const H = globalThis.__handler;
async function call(k, body, ip = '1.2.3.4') {
  const r = await H(new Request('https://test.local/functions/v1/liloword', { method: 'POST', body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', authorization: k ? 'Bearer ' + tok(k) : '', origin: 'http://127.0.0.1:8766', 'x-forwarded-for': ip } }));
  const j = await r.json(); j.status = r.status; return j;
}
async function get(q) { const r = await H(new Request('https://test.local/functions/v1/liloword?' + q)); const j = await r.json(); j.status = r.status; return j; }
require(ROOT + 'src/engine.js');
const LW = globalThis.LW, data = LW.parseLevels(niveaux), common = LW.parseWords(readFileSync(ROOT + 'docs/courants.txt', 'utf8'));
const G = {}; for (let L = 4; L <= 6; L++) G[L] = new LW.Graph(common, L);
const sol = (a, b) => G[a.length].path(a, b).join(' ');
const solve = (n, v = 0) => sol(...data.levels[n - 1].v[v]);
let fails = 0, passes = 0;
const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (c) passes++; else fails++; };

let r = await get('op=ping'); ok(r.status === 200 && r.ok && typeof r.now === 'number', 'ping, avec l’heure du serveur');
r = await get('op=data'); ok(r.levels === 1000 && r.words > 20000, 'fichiers lus depuis la base : ' + r.levels + ' niveaux, ' + r.words + ' mots');
r = await call(null, { op: 'me' }); ok(r.status === 401, 'sans connexion : refusé');

// A : joueur normal
r = await call('A', { op: 'me' }); ok(r.status === 200 && r.player === null && r.levels.length === 0 && r.hidden === false, 'me : nouveau joueur');
r = await call('A', { op: 'pseudo', pseudo: 'Alpha' }); ok(r.ok, 'pseudo');
r = await call('A', { op: 'start', kind: 'niveau', n: 1 }); ok(r.ok, 'départ du niveau 1 noté par le serveur');
await db`update liloword.starts set started_at = now() - interval '1 minute' where user_id = ${users.A}`;
r = await call('A', { op: 'submit', kind: 'niveau', n: 1, log: 'VOIR SOIR < SOIR SOIN', secs: 25 });
ok(r.status === 200 && r.moves === 3 && r.levelStars === 2 && r.hidden === false, 'niveau 1 : le mot annulé compte (3 coups, 2 étoiles)');
r = await call('A', { op: 'submit', kind: 'niveau', n: 3, log: solve(3), secs: 30 }); ok(r.status === 409, 'niveau 3 avant le 2 : refusé');
r = await call('A', { op: 'submit', kind: 'niveau', n: 2, log: 'VOIR SOIR SOIN', secs: 30 }); ok(r.status === 422 && /pas ce niveau/.test(r.error), 'niveau 2 avec la partie du niveau 1 : refusé');
r = await call('A', { op: 'submit', kind: 'niveau', n: 2, log: 'VOIR SOIR SOIN <', secs: 30 }); ok(r.status === 422, 'journal invalide (annuler après l’arrivée) : refusé');
r = await call('A', { op: 'submit', kind: 'niveau', n: 2, log: solve(2, 3), secs: 30 }); ok(r.status === 200 && r.levelStars === 3, 'niveau 2, une autre version : acceptée');
r = await call('A', { op: 'submit', kind: 'niveau', n: 1, chain: ['VOIR', 'SOIR', 'SOIN'] }); ok(r.status === 200 && r.moves === 2, 'ancienne appli (échelle sans journal) : acceptée');
r = await call('A', { op: 'me' });
ok(r.levels.length === 2 && r.levels[0][1] === 2 && r.levels[0][2] === 3 && r.levels[0][4] === 25 && r.levels[0][5] === 'VOIR SOIR SOIN' && r.levels[1][4] === 30,
   'me : meilleur score, meilleur temps et journal : ' + JSON.stringify(r.levels[0]));
let fl = await db`select count(*)::int n from liloword.flags where user_id = ${users.A}`; ok(fl[0].n === 0, 'joueur normal : aucune alerte');

// B : un robot, plus rapide qu'un humain (temps mesuré par le serveur)
await call('B', { op: 'pseudo', pseudo: 'Robot' });
for (let n = 1; n <= 3; n++) { await call('B', { op: 'start', kind: 'niveau', n }); r = await call('B', { op: 'submit', kind: 'niveau', n, log: solve(n), secs: 20 }); }
fl = await db`select kind, detail from liloword.flags where user_id = ${users.B} order by id`;
ok(fl.length === 3 && fl.every(f => f.kind === 'rapide' && /serveur/.test(f.detail)), 'robot : 3 alertes « trop rapide » (temps du serveur, malgré les 20 s annoncées) : ' + fl[0].detail);
ok(r.status === 200 && r.hidden === true, 'après 3 alertes : progression gardée mais retiré des classements');
r = await get('op=top&board=etoiles'); ok(r.rows.some(x => x.pseudo === 'Alpha') && !r.rows.some(x => x.pseudo === 'Robot'), 'classement des étoiles sans le robot');
r = await call('B', { op: 'top', board: 'etoiles' }); ok(r.mine && r.mine.hidden === true && r.mine.rank === undefined, 'le robot voit « compte en vérification »');
r = await call('A', { op: 'top', board: 'etoiles' }); ok(r.mine && r.mine.rank === 1, 'Alpha est 1er (le robot ne compte pas)');

// C : reprise d'une progression faite hors connexion
r = await call('C', { op: 'batch', levels: [1, 2, 3, 4, 5, 7].map(n => [n, solve(n), 40]).reverse() });
ok(r.status === 200 && r.accepted === 5 && r.refused === 1, 'reprise : 5 niveaux acceptés dans l’ordre, le 7 refusé (le 6 manque)');
r = await call('C', { op: 'batch', levels: [[6, solve(6), 0]] });
fl = await db`select kind from liloword.flags where user_id = ${users.C}`;
ok(r.accepted === 1 && fl.length === 1 && fl[0].kind === 'rapide', 'reprise : un niveau fait en 0 s est signalé');

// D : trop de niveaux d'un coup
for (let n = 1; n <= 40; n++) await db`insert into liloword.levels (user_id, level, moves, stars, chain, log) values (${users.D}, ${n}, 2, 3, 'X', 'X')`;
r = await call('D', { op: 'submit', kind: 'niveau', n: 41, log: solve(41), secs: 60 });
fl = await db`select kind from liloword.flags where user_id = ${users.D}`;
ok(r.status === 200 && fl.some(f => f.kind === 'cadence'), '41 nouveaux niveaux en 10 minutes : signalé');

// défi du jour
const day = LW.dayNumber(data, new Date()), d = LW.daily(data, day), dl = sol(d.a, d.b).split(' ');
r = await call('A', { op: 'start', day }); ok(r.ok, 'défi : départ noté');
await db`update liloword.daily set started_at = now() - interval '2 minutes' where user_id = ${users.A}`;
r = await call('A', { op: 'submit', kind: 'jour', day, log: [dl[0], dl[1], '<'].concat(dl.slice(1)).join(' '), secs: 90 });
ok(r.status === 200 && r.moves === d.par + 1 && r.rank === 1 && r.count === 1 && r.secs >= 119, 'défi : journal rejoué (mot annulé compté), temps du serveur ' + r.secs + ' s');
r = await call('E', { op: 'submit', kind: 'jour', day, log: 'VOIR SOIR SOIN' }); ok(r.status === 422, 'défi : partie d’un autre défi refusée');
await call('E', { op: 'start', day }); r = await call('E', { op: 'submit', kind: 'jour', day, log: dl.join(' '), secs: 1 });
fl = await db`select kind from liloword.flags where user_id = ${users.E}`;
ok(r.status === 200 && fl.length === 1, 'défi réussi en 0 s : signalé');
r = await get('op=top&board=jour&day=' + day); ok(r.status === 200 && r.rows.length === 2, 'classement du jour : ' + r.rows.map(x => x.pseudo + ' ' + x.moves + ' coups').join(', '));

// trop de requêtes
let last; for (let i = 0; i < 155; i++) last = await call('C', { op: 'me' }, '9.9.' + Math.floor(i / 200) + '.' + (i % 200));
ok(last.status === 429, 'plus de 150 requêtes en une minute : refusées');

// suppression
r = await call('A', { op: 'delete' });
const left = await db`select (select count(*) from liloword.levels where user_id = ${users.A}) + (select count(*) from liloword.daily where user_id = ${users.A})
                       + (select count(*) from liloword.players where user_id = ${users.A}) as n`;
ok(r.ok && Number(left[0].n) === 0, 'suppression : tout est effacé');
console.log(`${passes} réussis, ${fails} échecs`);
await db.end();
process.exit(fails ? 1 : 0);
