// Test de la vraie fonction serveur contre un Postgres local (anti-triche, comptes invités, défis, Course, Duel, ligues,
// parrainage, notifications, définitions, administration).
//   bash tools/serveur/pg-local.sh ; node tools/build.mjs --fonction ; node tools/serveur/build-fn.mjs ; node tools/serveur/server-test.mjs
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash, randomUUID, webcrypto, createECDH, createHmac, createDecipheriv, randomBytes } from 'node:crypto';
import postgres from 'postgres';
import * as LW from '../../supabase/functions/_shared/engine.js';

process.env.SUPABASE_DB_URL = process.env.PGURL || 'postgres://postgres@127.0.0.1:55433/postgres';
process.env.SUPABASE_URL = 'https://test.local';
process.env.SUPABASE_ANON_KEY = 'anon';
process.env.LILO_DEV = '1';   // adresses locales et services de test acceptés (jamais en ligne)
const ROOT = new URL('../../', import.meta.url).pathname;
const db = postgres(process.env.SUPABASE_DB_URL, { max: 2, onnotice: () => {} });
const sha = t => createHash('sha256').update(t, 'utf8').digest('hex');
const DATA = ROOT + 'src/data/';
const files = readdirSync(DATA).filter(f => f.endsWith('.txt'));
for (const t of ['accounts', 'days', 'dict', 'duels', 'config', 'defs', 'events', 'errors', 'ratelimit', 'messages']) await db`delete from ${db('liloword.' + t)}`;
await db`delete from auth.users`;
for (const f of files) { const t = readFileSync(DATA + f, 'utf8'); await db`insert into liloword.dict (hash, body) values (${sha(t)}, ${t})`; }
const today = LW.dayNumber(new Date());
const jours = existsSync(ROOT + 'tools/gen/cache/jours.tsv') ? readFileSync(ROOT + 'tools/gen/cache/jours.tsv', 'utf8').trim().split('\n').map(l => l.split('\t'))
  : [[String(today), 'VOIR', 'SOIN', '2']];
for (const [d, a, b, p] of jours) if (Math.abs(+d - today) <= 2) await db`insert into liloword.days (day, a, b, par) values (${+d}, ${a}, ${b}, ${+p})`;

const DICT = LW.parseWords(readFileSync(DATA + 'mots.txt', 'utf8')), COMMON = LW.parseWords(readFileSync(DATA + 'courants.txt', 'utf8'));
const LEVELS = LW.parseLevels(files.filter(f => /^niveaux-/.test(f)).sort().map(f => readFileSync(DATA + f, 'utf8')));
const COURSE = LW.parsePairs(readFileSync(DATA + 'course.txt', 'utf8'));
const graphs = {}; for (let L = 4; L <= 6; L++) graphs[L] = [new LW.Graph(COMMON, L), new LW.Graph(DICT, L)];
const solveP = p => LW.solve(graphs[p.a.length], p.a, p, new Set([p.a])).join(' ');
const solveLevel = (n, seed, t = 0) => solveP(LW.pick(LEVELS[n - 1], seed, t));

// ---------- réseau simulé : authentification, clés publiques, Wiktionnaire, services de notification ----------
const users = {}, pushed = [];
const kp = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const jwk = { ...(await webcrypto.subtle.exportKey('jwk', kp.publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
const b64 = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
async function es256(sub, provider = 'email', extra = {}, kid = 'k1') {
  const h = b64({ alg: 'ES256', kid, typ: 'JWT' }), p = b64({ sub, exp: 4102444800, role: 'authenticated', aud: 'authenticated', iss: 'https://test.local/auth/v1',
    is_anonymous: false, app_metadata: { provider }, ...extra });
  const sig = Buffer.from(await webcrypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.privateKey, Buffer.from(h + '.' + p))).toString('base64url');
  return h + '.' + p + '.' + sig;
}
let userCalls = 0;
const WIKI = { chat: "== {{langue|fr}} ==\n=== {{S|étymologie}} ===\n: Du latin.\n=== {{S|nom|fr}} ===\n'''chat''' {{pron|ʃa|fr}} {{m}}\n# {{zoologie|fr}} [[mammifère|Mammifère]] [[carnivore]] de la famille des [[félidé]]s.<ref>Dictionnaire</ref>\n#* ''Le chat dort.''\n# {{figuré|fr}} Jeu d’enfants.\n== {{langue|en}} ==\n# cat\n" };
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u === 'https://test.local/auth/v1/.well-known/jwks.json') return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
  if (u.startsWith('https://test.local/auth/v1/user')) { userCalls++; return new Response('{}', { status: 401 }); }
  if (u.startsWith('https://fr.wiktionary.org/')) {
    const page = decodeURIComponent(new URL(u).searchParams.get('page'));
    return WIKI[page] ? new Response(JSON.stringify({ parse: { title: page, wikitext: WIKI[page] } }), { status: 200 }) : new Response(JSON.stringify({ error: { code: 'missingtitle' } }), { status: 200 });
  }
  if (u.startsWith('https://push.test/')) { pushed.push({ url: u, body: Buffer.from(opts.body), headers: opts.headers }); return new Response('', { status: u.endsWith('/parti') ? 410 : 201 }); }
  throw new Error('pas de réseau dans ce test : ' + u);
};
await import('./fn.mjs');
const H = globalThis.__handler;
async function call(id, body, ip = '1.2.3.4', extra = {}) {
  const headers = { 'content-type': 'application/json', origin: 'http://127.0.0.1:8766', 'x-forwarded-for': ip, ...extra };
  if (id && id.pid) headers['x-lilo-id'] = id.pid + '.' + id.token;
  if (id && id.jwt) headers.authorization = 'Bearer ' + id.jwt;
  const r = await H(new Request('https://test.local/functions/v1/liloword', { method: 'POST', body: JSON.stringify(body), headers }));
  const j = await r.json(); j.status = r.status; return j;
}
async function get(q) { const r = await H(new Request('https://test.local/functions/v1/liloword?' + q, { headers: { origin: 'http://127.0.0.1:8766' } })); const j = await r.json(); j.status = r.status; return j; }
let fails = 0, passes = 0;
const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (c) passes++; else fails++; };
async function guest(extra = {}, ip) { const r = await call(null, { op: 'guest', ...extra }, ip); return { pid: r.pid, token: r.token, seed: r.seed, recovery: r.recovery, refCode: r.refCode }; }
const ago = (pid, kind, ref, s) => db`update liloword.starts set started_at = now() - make_interval(secs => ${s}) where pid = ${pid} and kind = ${kind} and ref = ${ref}`;

let r = await get('op=ping'); ok(r.status === 200 && r.ok && typeof r.now === 'number', 'ping, avec l’heure du serveur');
r = await get('op=data'); ok(r.levels === 1000 && r.words > 20000 && r.course > 900 && r.duel === 600, `fichiers lus depuis la base : ${r.levels} niveaux, ${r.words} mots`);
r = await get('op=health'); ok(r.ok && r.db && r.days >= 1, 'sonde de santé (base jointe)');
r = await call(null, { op: 'me' }); ok(r.status === 401, 'sans compte : refusé');

// ---------- comptes invités ----------
const A = await guest();
ok(A.pid && A.token && /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(A.recovery) && A.seed > 0 && /^[0-9A-Z]{6}$/.test(A.refCode), 'compte invité : jeton, code de sauvegarde, graine, code de parrainage');
r = await call(A, { op: 'me' }); ok(r.status === 200 && r.guest && r.player === null && r.levels.length === 0 && r.seed === A.seed, 'me : nouvel invité');
r = await call({ pid: A.pid, token: 'x'.repeat(43) }, { op: 'me' }); ok(r.status === 401, 'mauvais jeton : refusé');
const acc = await db`select t.hash as guest_hash, a.recovery_hash from liloword.accounts a join liloword.tokens t on t.pid = a.pid where a.pid = ${A.pid}`;
ok(acc.length === 1 && acc[0].guest_hash === sha(A.token) && acc[0].guest_hash !== A.token, 'seule l’empreinte du jeton est gardée');
r = await call(A, { op: 'pseudo', pseudo: 'N1qu3r' }); ok(r.status === 400, 'pseudo interdit, même écrit avec des chiffres');
r = await call(A, { op: 'pseudo', pseudo: 'Alpha' }); ok(r.ok, 'pseudo');
const B = await guest();
r = await call(B, { op: 'pseudo', pseudo: 'alpha' }); ok(r.status === 409, 'pseudo déjà pris (sans tenir compte des majuscules)');
await call(B, { op: 'pseudo', pseudo: 'Bravo' });

// ---------- niveaux : la version du joueur seulement ----------
r = await call(A, { op: 'start', kind: 'niveau', n: 1 }); ok(r.ok, 'départ du niveau 1 noté par le serveur');
await ago(A.pid, 'niveau', 1, 60);
r = await call(A, { op: 'submit', kind: 'niveau', n: 1, log: 'VOIR VOIE < SOIR SOIN', secs: 25 });
ok(r.status === 200 && r.path === 2 && r.levelStars === 3 && !r.gem, 'niveau 1 : le mot annulé compte dans les coups, pas dans les étoiles (3 étoiles)');
const L2 = LEVELS[1], mine2 = LW.version(L2, A.seed, 0), other2 = (mine2 + 1) % 6;
r = await call(A, { op: 'submit', kind: 'niveau', n: 2, log: solveP({ ...L2.v[other2], k: -1, w: '' }) });
ok(r.status === 422 && /pas ta version/.test(r.error), 'niveau 2 avec la version d’un autre joueur : refusé');
r = await call(A, { op: 'submit', kind: 'niveau', n: 3, log: solveLevel(3, A.seed) }); ok(r.status === 409, 'niveau 3 avant le 2 : refusé');
await call(A, { op: 'start', kind: 'niveau', n: 2 }); await ago(A.pid, 'niveau', 2, 60);
r = await call(A, { op: 'submit', kind: 'niveau', n: 2, log: solveLevel(2, A.seed), secs: 30 }); ok(r.status === 200 && r.levelStars === 3 && r.ranked, 'niveau 2, sa version : acceptée');
r = await call(A, { op: 'reveal', n: 3 }); ok(r.ok && r.n === 1, 'solution vue au niveau 3');
r = await call(A, { op: 'submit', kind: 'niveau', n: 3, log: solveLevel(3, A.seed, 1), secs: 30 }); ok(r.status === 200 && r.ranked === false, 'après une solution vue : la version suivante est acceptée, hors classement');
r = await call(A, { op: 'me' });
ok(r.levels.length === 3 && r.levels[0][1] === 2 && r.levels[0][2] === 3 && r.reveals['3'] === 1, 'me : meilleurs chemins et solutions vues');
let fl = await db`select count(*)::int n from liloword.flags where pid = ${A.pid}`; ok(fl[0].n === 0, 'joueur normal : aucune alerte');
// règles : case verrouillée, mot imposé, sans annulation (rejouées par le serveur)
const C = await guest();
const lockN = LEVELS.find(l => l.rules.lock).n, viaN = LEVELS.find(l => l.rules.via && !l.rules.boss && l.n > 200).n, noN = LEVELS.find(l => l.rules.noundo).n;
for (let n = 1; n < noN; n++) await db`insert into liloword.levels (pid, level, path, words, stars, vi, chain) values (${C.pid}, ${n}, 2, 2, 3, 0, 'X')`;
for (const [n, what] of [[lockN, 'verrou'], [viaN, 'passage'], [noN, 'annuler']]) {
  const p = LW.pick(LEVELS[n - 1], C.seed, 0), s = solveP(p).split(' ');
  let bad;
  if (what === 'verrou') {   // un mot qui change la lettre verrouillée, quelque part sur le chemin
    for (let i = 0; i < s.length - 1 && !bad; i++) {
      const w = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(c => s[i].slice(0, p.k) + c + s[i].slice(p.k + 1)).find(x => x !== s[i] && DICT.has(x) && !s.includes(x));
      if (w) bad = [...s.slice(0, i + 1), w, p.b].join(' ');
    }
  }
  else if (what === 'passage') bad = LW.solve(graphs[p.a.length], p.a, { ...p, w: '' }, new Set([p.a])).join(' ');
  else { const g = graphs[p.a.length][1]; const w = g.neighbors(p.a).find(x => x !== s[1] && x !== p.b); bad = [p.a, w, '<', ...s.slice(1)].join(' '); }
  r = await call(C, { op: 'submit', kind: 'niveau', n, log: bad });
  ok(r.status === 422 && r.error.includes(what), `niveau ${n} (${what}) : partie hors règle refusée (${r.error})`);
  r = await call(C, { op: 'submit', kind: 'niveau', n, log: s.join(' ') });
  ok(r.status === 200 && r.path === LEVELS[n - 1].par, `niveau ${n} (${what}) : la solution est acceptée en ${r.path} coups`);
}

// ---------- anti-triche : robot trop rapide, puis retiré des classements ----------
const R = await guest();
await call(R, { op: 'pseudo', pseudo: 'Robot' });
for (let n = 1; n <= 3; n++) { await call(R, { op: 'start', kind: 'niveau', n }); r = await call(R, { op: 'submit', kind: 'niveau', n, log: solveLevel(n, R.seed), secs: 20 }); }
fl = await db`select kind, detail from liloword.flags where pid = ${R.pid} order by id`;
ok(fl.length === 3 && fl.every(f => f.kind === 'rapide' && /serveur/.test(f.detail)), 'robot : 3 alertes « trop rapide » (temps du serveur, malgré les 20 s annoncées)');
ok(r.status === 200 && r.hidden === true, 'après 3 alertes : progression gardée mais retiré des classements');
r = await get('op=top&board=etoiles'); ok(r.rows.some(x => x.pseudo === 'Alpha') && !r.rows.some(x => x.pseudo === 'Robot'), 'classement des étoiles sans le robot');
r = await call(R, { op: 'top', board: 'etoiles' }); ok(r.mine && r.mine.hidden === true, 'le robot voit « compte en vérification »');
// reprise hors connexion
const D = await guest();
r = await call(D, { op: 'batch', levels: [1, 2, 3, 4, 5, 7].map(n => [n, solveLevel(n, D.seed), 40]).reverse() });
ok(r.status === 200 && r.accepted === 5 && r.refused === 1, 'reprise : 5 niveaux acceptés dans l’ordre, le 7 refusé (le 6 manque)');

// ---------- défi du jour : servi par le serveur, temps mesuré par le serveur ----------
r = await get('op=day'); const day = r;
ok(r.ok && r.day === today && r.a && r.b && r.par >= 2, `défi du jour servi le jour même (${r.a} → ${r.b})`);
r = await get('op=day&day=' + (today + 1)); ok(r.status === 400, 'le défi de demain reste secret');
r = await call(A, { op: 'start', day: today }); ok(r.ok, 'départ du défi');
await db`update liloword.daily set started_at = now() - interval '95 seconds' where pid = ${A.pid}`;
const dsol = solveP({ a: day.a, b: day.b, k: -1, w: '' });
r = await call(A, { op: 'submit', kind: 'jour', day: today, log: dsol, secs: 80 });
ok(r.status === 200 && r.secs >= 95 && r.rank === 1 && r.ranked, `défi réussi, temps du serveur (${r.secs} s), 1er`);
r = await call(B, { op: 'submit', kind: 'jour', day: today, log: dsol, gave: true });
ok(r.status === 200 && r.ranked === false && r.rank === null, 'solution vue : réussi mais pas classé');
r = await get('op=top&board=jour'); ok(r.rows.length === 1 && r.rows[0].pseudo === 'Alpha', 'classement du jour');

// ---------- Course ----------
r = await call(A, { op: 'course' }); const run = r;
ok(r.ok && r.id && r.seed > 0 && r.secs === 180, 'Course : graine tirée par le serveur');
const set = LW.courseSet(COURSE, run.seed, 80);
const items = set.slice(0, 5).map((i, k) => ({ log: solveP({ ...COURSE[i], k: -1, w: '' }), t: 20 + k * 25 }));
await db`update liloword.course set started_at = now() - interval '150 seconds' where id = ${run.id}`;
r = await call(A, { op: 'course_end', id: run.id, items: [...items, null] });
ok(r.ok && r.solved === 5 && r.score > 0 && r.rank === 1, `Course : 5 parties, ${r.score} points, 1er du jour ${r.error || ''}`);
r = await call(A, { op: 'course_end', id: run.id, items }); ok(r.status === 409, 'Course : déjà comptée');
r = await get('op=top&board=course'); ok(r.rows.length === 1 && r.rows[0].score > 0, 'classement de la Course');

// ---------- Duel ----------
r = await call(A, { op: 'duel_new' }); const duel = r; ok(r.ok && /^[A-Z0-9]{6}$/.test(r.code) && r.a && r.b, `duel créé (${r.code})`);
r = await call(B, { op: 'duel', code: duel.code, start: true }); ok(r.ok && r.a === duel.a, 'l’ami ouvre le duel');
await db`update liloword.duel_results set started_at = now() - interval '40 seconds' where code = ${duel.code}`;
r = await call(B, { op: 'duel_end', code: duel.code, log: solveP({ a: duel.a, b: duel.b, k: -1, w: '' }) });
ok(r.ok && r.results.length === 1 && r.results[0].pseudo === 'Bravo' && r.results[0].secs >= 40, 'résultat du duel, temps du serveur');
r = await get('op=duel&code=' + duel.code); ok(r.ok && r.results.length === 1, 'duel visible par lien');

// ---------- ligue de la semaine ----------
r = await call(A, { op: 'league' }); ok(r.ok && r.name === 'Bronze' && r.rows.some(x => x.me && x.points > 0), `ligue Bronze, ${r.rows.find(x => x.me)?.points} points`);
const week = LW.weekNumber(new Date());
const E = await guest();
await db`insert into liloword.league (week, pid, tier, grp, points) values (${week - 1}, ${E.pid}, 2, 1, 50)`;
for (let i = 0; i < 12; i++) { const x = await guest({}, '9.9.9.' + i); await db`insert into liloword.league (week, pid, tier, grp, points) values (${week - 1}, ${x.pid}, 2, 1, ${i})`; }
r = await call(E, { op: 'league' }); ok(r.ok && r.name === 'Saphir' && r.tier === 3, '1er de son groupe la semaine passée : monte en Saphir');

// ---------- parrainage ----------
const F = await guest({ ref: A.refCode });
for (let n = 1; n <= 10; n++) r = await call(F, { op: 'submit', kind: 'niveau', n, log: solveLevel(n, F.seed) });
let g = await db`select pid, kind from liloword.gifts where kind = 'parrainage'`;
ok(g.length === 2 && g.some(x => x.pid === A.pid) && g.some(x => x.pid === F.pid), 'parrainage : l’ami atteint le niveau 10, un cadeau pour chacun');
r = await call(A, { op: 'me' }); const gift = r.gifts.find(x => x.kind === 'parrainage');
ok(gift && gift.bonbons === 100 && r.ref.invited === 1 && r.ref.rewarded === 1, 'me : cadeau en attente et filleul compté');
r = await call(A, { op: 'claim', ids: [gift.id] }); ok(r.gifts.length === 1, 'cadeau remis');
r = await call(A, { op: 'claim', ids: [gift.id] }); ok(r.gifts.length === 0, 'cadeau remis une seule fois');

// ---------- signalements, messages, statistiques, erreurs ----------
const T = await guest(); await call(T, { op: 'pseudo', pseudo: 'Pseudolouche' });
for (const x of [A, B, C]) await call(x, { op: 'report', pseudo: 'Pseudolouche', reason: 'insulte' });
let pl = await db`select count(*)::int n from liloword.players where pid = ${T.pid}`; ok(pl[0].n === 0, '3 signalements : pseudo retiré en attendant l’administration');
r = await call(null, { op: 'contact', body: 'Bonjour, je veux supprimer mes données.', kind: 'droits', email: 'a@b.cd' }); ok(r.ok, 'message de contact sans compte');
r = await call(A, { op: 'ev', items: [['open', 1, { perf: 320 }], ['lvl_win', 5, { hints: 1 }], ['inconnu', 1]] }); ok(r.ok && r.n === 2, 'statistiques : seuls les événements connus sont gardés');
r = await call(A, { op: 'err', msg: 'TypeError: x', stack: 'at y', ver: 'abc', url: 'https://x' }); ok(r.ok, 'erreur de l’appli enregistrée');

// ---------- comptes Supabase : l'invité devient le compte, et un 2e appareil se fusionne ----------
const uid = randomUUID(); await db`insert into auth.users (id) values (${uid})`;
const jwt = await es256(uid);
r = await call({ pid: D.pid, token: D.token, jwt }, { op: 'me' });
ok(r.status === 200 && r.pid === D.pid && r.guest === false && r.levels.length === 5 && userCalls === 0, 'connexion : l’invité devient le compte (progression gardée), jeton vérifié sans appel réseau');
const D2 = await guest();
await call(D2, { op: 'submit', kind: 'niveau', n: 1, log: 'VOIR SOIR SOIN' });
r = await call({ pid: D2.pid, token: D2.token, jwt }, { op: 'me' });
ok(r.status === 200 && r.pid === D.pid && r.merged === true, 'autre téléphone déjà joué : fusionné dans le compte');
let gone = await db`select count(*)::int n from liloword.accounts where pid = ${D2.pid}`; ok(gone[0].n === 0, 'l’invité fusionné disparaît');
r = await call({ jwt: jwt.slice(0, -4) + 'AAAA' }, { op: 'me' }); ok(r.status === 401, 'jeton Supabase falsifié : refusé');

// ---------- restaurer avec le code de sauvegarde ----------
r = await call(null, { op: 'restore', code: A.recovery.toLowerCase().replace(/-/g, ' ') });
ok(r.ok && r.pid === A.pid && r.token && r.token !== A.token, 'code de sauvegarde : progression retrouvée, nouveau jeton');
const A2 = { pid: A.pid, token: r.token };
r = await call(A, { op: 'me' }); ok(r.status === 200 && r.pid === A.pid, 'le premier téléphone garde son accès (un jeton par appareil)');
for (let i = 0; i < 9; i++) await call(null, { op: 'restore', code: A.recovery }, '9.9.9.' + i);
r = await call(A, { op: 'me' }); ok(r.status === 401, 'au-delà de 10 appareils, le jeton le plus ancien ne marche plus');
r = await call(A2, { op: 'me' }); ok(r.status === 200, 'les 10 jetons les plus récents marchent');
r = await call(A2, { op: 'recovery' }); ok(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(r.recovery), 'nouveau code de sauvegarde');

// ---------- notifications ----------
const ecdh = createECDH('prime256v1'); ecdh.generateKeys();
const sub = { endpoint: 'https://push.test/abc', keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') } };
const tz = 0, hourNow = new Date().getUTCHours();
r = await call(A2, { op: 'push_on', sub, hour: hourNow, tz, kinds: ['jour', 'vies'] }); ok(r.ok, 'abonnement aux rappels');
await call(C, { op: 'push_on', sub: { ...sub, endpoint: 'https://push.test/parti' }, hour: hourNow, tz, kinds: ['jour'] });
await db`insert into liloword.config (key, value) values ('cron', '{"token":"secret-minuteur"}')`;
r = await call(null, { op: 'tick' }); ok(r.status === 403, 'minuteur : refusé sans jeton');
await db`delete from liloword.daily where pid = ${A.pid}`;
r = await call(null, { op: 'tick' }, '1.2.3.4', { 'x-lilo-cron': 'secret-minuteur' });
ok(r.ok && r.sent === 1 && r.gone === 1, `minuteur : rappel du défi envoyé (${r.sent}), abonnement expiré retiré (${r.gone})`);
const msg = pushed.find(p => p.url.endsWith('/abc'));
function decrypt(body, p256dh, auth) {
  const salt = body.subarray(0, 16), idlen = body[20], key = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
  const secret = ecdh.computeSecret(key);
  const prkKey = createHmac('sha256', Buffer.from(auth, 'base64url')).update(secret).digest();
  const ikm = createHmac('sha256', prkKey).update(Buffer.concat([Buffer.from('WebPush: info\0'), Buffer.from(p256dh, 'base64url'), key, Buffer.from([1])])).digest();
  const prk = createHmac('sha256', salt).update(ikm).digest();
  const cek = createHmac('sha256', prk).update(Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).digest().subarray(0, 16);
  const nonce = createHmac('sha256', prk).update(Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).digest().subarray(0, 12);
  const d = createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
  const out = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  return JSON.parse(out.subarray(0, out.lastIndexOf(2)).toString());
}
const clear = msg && decrypt(msg.body, sub.keys.p256dh, sub.keys.auth);
ok(clear && clear.tag === 'jour' && /défi du jour/.test(clear.body) && /^vapid t=.+, k=/.test(msg.headers.Authorization), 'message chiffré (RFC 8291), signé VAPID, lisible par le téléphone');
r = await call(null, { op: 'tick' }, '1.2.3.4', { 'x-lilo-cron': 'secret-minuteur' }); ok(r.sent === 0, 'pas deux fois le même rappel');
const vap = await db`select value from liloword.config where key = 'vapid'`; ok(vap.length === 1 && vap[0].value.public.length > 80, 'clés VAPID créées et gardées par le serveur');

// ---------- définitions ----------
r = await call(null, { op: 'def', w: 'CHAT' });
ok(r.ok && r.entries.length === 1 && r.entries[0].parts[0].pos === 'nom' && /Mammifère carnivore de la famille des félidés/.test(r.entries[0].parts[0].defs[0]) && r.licence === 'CC BY-SA 4.0',
   'définition (Wiktionnaire) : ' + (r.entries && r.entries[0]?.parts[0].defs.join(' / ')));
r = await call(null, { op: 'def', w: 'ZZZZ' }); ok(r.status === 404, 'définition : mot inconnu');

// ---------- sécurité (les 20 protections) ----------
async function raw(body, headers = {}) {
  return H(new Request('https://test.local/functions/v1/liloword', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } }));
}
let x = await raw({ op: 'ping' }, { origin: 'https://evil.example' });
ok(x.headers.get('access-control-allow-origin') !== 'https://evil.example' && x.headers.get('x-content-type-options') === 'nosniff' && x.headers.get('x-frame-options') === 'DENY'
   && /max-age=/.test(x.headers.get('strict-transport-security') || ''), 'origine inconnue non autorisée ; en-têtes de sécurité (HTTPS imposé, pas de cadre, pas de devinette du type)');
x = await raw('{"op":"ping","pad":"' + 'x'.repeat(250_000) + '"}'); ok(x.status === 413, 'requête de 250 Ko : refusée sans être gardée en mémoire');
// codes de sauvegarde : HMAC avec le poivre du serveur ; un ancien code (SHA-256 simple) marche une fois, puis passe en HMAC
const E1 = await guest();
let rh = await db`select recovery_hash from liloword.accounts where pid = ${E1.pid}`;
ok(rh[0].recovery_hash.startsWith('h1:') && !rh[0].recovery_hash.includes(sha(E1.recovery.replace(/-/g, ''))), 'code de sauvegarde gardé en HMAC avec un secret du serveur, pas en empreinte simple');
const oldCode = 'ABCD1234EFGH';
await db`update liloword.accounts set recovery_hash = ${sha(oldCode)} where pid = ${E1.pid}`;
r = await call(null, { op: 'restore', code: oldCode }, '7.7.7.1'); ok(r.ok && r.pid === E1.pid, 'ancien code (avant le secret) : accepté');
rh = await db`select recovery_hash from liloword.accounts where pid = ${E1.pid}`; ok(rh[0].recovery_hash.startsWith('h1:'), '… puis gardé en HMAC');
// adresse du joueur : celle donnée par Cloudflare, pas celle qu'il écrit lui-même
await call(null, { op: 'restore', code: 'ZZZZ-ZZZZ-ZZZZ' }, '6.6.6.6', { 'cf-connecting-ip': '5.5.5.5' });
const rl = await db`select key from liloword.ratelimit where key in ('restore:5.5.5.5', 'restore:6.6.6.6')`;
ok(rl.length === 1 && rl[0].key === 'restore:5.5.5.5', 'essais comptés sur l’adresse donnée par Cloudflare : une fausse adresse ne sert à rien');
await db`insert into liloword.ratelimit (key, win, n) values ('restore:tous', ${Math.floor(Date.now() / 1000 / 3600) * 3600}, 2000) on conflict (key, win) do update set n = 2000`;
r = await call(null, { op: 'restore', code: 'ZZZZ-ZZZZ-ZZZZ' }, '8.8.8.8'); ok(r.status === 429, 'au-delà de 2 000 essais par heure en tout : refusé, quelle que soit l’adresse');
await db`delete from liloword.ratelimit where key = 'restore:tous'`;
// jetons de connexion : audience, émetteur, session anonyme, clé inconnue
const calls0 = userCalls;
r = await call({ jwt: await es256(uid, 'email', { is_anonymous: true }) }, { op: 'me' }); ok(r.status === 401, 'session anonyme Supabase : pas un vrai compte');
r = await call({ jwt: await es256(uid, 'email', { aud: 'autre' }) }, { op: 'me' }); ok(r.status === 401, 'jeton pour une autre audience : refusé');
r = await call({ jwt: await es256(uid, 'email', { iss: 'https://ailleurs.example/' }) }, { op: 'me' }); ok(r.status === 401, 'jeton d’un autre émetteur : refusé');
r = await call({ jwt: await es256(uid, 'email', {}, 'inconnue') }, { op: 'me' }); ok(r.status === 401 && userCalls === calls0, 'clé inconnue : refusé, sans appel au serveur d’authentification');
// appareils : déconnecter les autres
const nc = (await call(A2, { op: 'recovery' })).recovery;
r = await call(null, { op: 'restore', code: nc }, '7.7.7.2'); const A3 = { pid: A.pid, token: r.token };
r = await call(null, { op: 'restore', code: nc }, '7.7.7.3'); const A4 = { pid: A.pid, token: r.token };
r = await call(A3, { op: 'me' }); ok(r.status === 200 && r.devices >= 2, `appareils du compte : ${r.devices}`);
r = await call(A3, { op: 'logout_others' }); ok(r.ok && r.gone >= 1, `déconnecter mes autres appareils : ${r.gone} déconnecté(s)`);
r = await call(A4, { op: 'me' }); ok(r.status === 401, 'l’autre appareil a perdu l’accès');
r = await call(A3, { op: 'me' }); ok(r.status === 200 && r.devices === 1, 'cet appareil garde l’accès');
// sauvegarde : prix et plafonds vérifiés par le serveur
r = await call(C, { op: 'save', data: { hints: 3, plus: 1, bonbons: 80, lives: { n: 5, at: Date.now() }, owned: { ardoise: 1 }, settings: { skin: 'ardoise' } } });
ok(r.ok && !r.fixed, 'sauvegarde normale : acceptée telle quelle');
const sus0 = await db`select coalesce((select n from liloword.suspects where pid = ${C.pid}), 0)::int as n`;
r = await call(C, { op: 'save', data: { hints: 999, plus: 3, bonbons: 80, lives: { n: 40 }, owned: { ardoise: 1, or: 1, licorne: 1 }, settings: { skin: 'or' } } });
ok(r.ok && r.fixed && r.fixed.hints === 15 && r.fixed.lives.n === 5 && Object.keys(r.fixed.owned).join() === 'ardoise' && r.fixed.settings.skin === 'bonbons',
   'sauvegarde trafiquée (999 indices, 40 vies, thèmes jamais achetés) : corrigée par le serveur');
const sv = await db`select data from liloword.saves where pid = ${C.pid}`; ok(sv[0].data.hints === 15 && !sv[0].data.owned.or, 'c’est la version corrigée qui est gardée en ligne');
const fInv = await db`select count(*)::int as n from liloword.flags where pid = ${C.pid} and kind = 'inventaire'`;
const sus1 = await db`select coalesce((select n from liloword.suspects where pid = ${C.pid}), 0)::int as n`;
ok(fInv[0].n === 1 && sus1[0].n === sus0[0].n, 'alerte notée pour l’administration (sans écarter le joueur des classements)');
// rappels : seulement vers les services de notification des navigateurs
let bad = 0;
for (const e of ['https://evil.example/x', 'http://push.test/abc', 'https://push.test:8443/abc', 'https://user@push.test/abc', 'https://169.254.169.254/latest'])
  if ((await call(A3, { op: 'push_on', sub: { ...sub, endpoint: e }, hour: 9, tz: 0 })).status === 400) bad++;
ok(bad === 5, `adresses de rappel hors des services de notification : ${bad}/5 refusées (pas de requête vers une adresse choisie par le joueur)`);
r = await call(null, { op: 'tick' }, '1.2.3.4', { 'x-lilo-cron': 'secret-minuteuR' }); ok(r.status === 403, 'minuteur : un jeton presque juste est refusé');
// injections : les valeurs passent toujours en paramètres, jamais dans le texte des requêtes
r = await call(C, { op: 'pseudo', pseudo: "x'); drop table liloword.accounts; --" }); ok(r.status === 400, 'pseudo avec du SQL : refusé');
r = await call(C, { op: 'report', pseudo: "' or 1=1 --", reason: 'test' }); ok(r.status === 404, 'signalement avec du SQL : aucun joueur trouvé');
r = await get('op=duel&code=' + encodeURIComponent("' OR '1'='1")); ok(r.status === 400, 'code de duel avec du SQL : refusé');
const still = await db`select count(*)::int as n from liloword.accounts`; ok(still[0].n > 5, 'la table des comptes est intacte');

// ---------- classements réservés aux comptes ----------
await db`insert into liloword.config (key, value) values ('rank_mode', '"comptes"') on conflict (key) do update set value = excluded.value`;
await new Promise(res => setTimeout(res, 61_000 * 0));
// ---------- administration : réservée aux comptes « admin » connectés (jamais avec un simple jeton d'invité) ----------
r = await call(A3, { op: 'admin', action: 'stats' }); ok(r.status === 403, 'administration : refusée aux joueurs');
await db`update liloword.accounts set admin = true where pid = ${A.pid}`;
r = await call(A3, { op: 'admin', action: 'stats' }); ok(r.status === 403, 'administration : refusée à un compte admin resté invité (code de sauvegarde, jeton)');
await db`update liloword.accounts set admin = false where pid = ${A.pid}`;
await db`update liloword.accounts set admin = true where pid = ${D.pid}`;
const ADM = { jwt };
r = await call(ADM, { op: 'admin', action: 'stats' }); ok(r.ok && r.accounts.total >= 10 && r.misc.messages === 1, `tableau de bord (compte connecté) : ${r.accounts?.total} comptes`);
r = await call(ADM, { op: 'admin', action: 'flags' }); ok(r.ok && r.rows.some(x => x.pseudo === 'Robot'), 'alertes anti-triche');
r = await call(ADM, { op: 'admin', action: 'clear', pseudo: 'Robot' }); ok(r.ok, 'réintégrer le robot');
r = await call(R, { op: 'top', board: 'etoiles' }); ok(r.mine && !r.mine.hidden, 'réintégré : de nouveau visible');
r = await call(ADM, { op: 'admin', action: 'plus', pseudo: 'Bravo', days: 30, amount: 1000, ref: 'MP241224.1234.A56789' }); ok(r.ok && new Date(r.until) > new Date(), 'Liloword+ activé pour 30 jours');
r = await call(ADM, { op: 'admin', action: 'plus', pseudo: 'Bravo', days: 30, amount: -5 }); ok(r.status === 400, 'paiement : montant négatif refusé');
r = await call(B, { op: 'me' }); ok(r.plus === true, 'le joueur voit Liloword+');
r = await call(ADM, { op: 'admin', action: 'payments' }); ok(r.ok && r.rows.length === 1 && r.rows[0].amount === 1000 && r.rows[0].currency === 'XAF' && r.rows[0].ref === 'MP241224.1234.A56789', 'paiement noté par le serveur : 1 000 FCFA et la référence du reçu');
r = await call(ADM, { op: 'admin', action: 'log' }); ok(r.ok && ['clear', 'plus'].every(a => r.rows.some(x => x.action === a)), 'journal de l’administration : chaque action notée');
r = await call(ADM, { op: 'admin', action: 'export' });
ok(r.ok && Array.isArray(r.data.levels) && !JSON.stringify(r.data).includes(sha(A3.token)) && r.data.config.every(x => !['pepper', 'cron', 'vapid'].includes(x.key) || x.value === '(secret)')
   && r.data.push_subs.every(x => !('p256dh' in x) && !('auth' in x)), 'export de la base, sans les empreintes de jetons ni les secrets du serveur');

// ---------- suppression ----------
await call(B, { op: 'ev', items: [['open', 1]] });
await call(B, { op: 'contact', body: 'Bonjour, une question.', email: 'b@example.org' });
await db`insert into liloword.errors (pid, msg) values (${B.pid}, 'test')`;
let before = await db`select (select count(*) from liloword.events where pid = ${B.pid}) + (select count(*) from liloword.messages where pid = ${B.pid})
                      + (select count(*) from liloword.errors where pid = ${B.pid}) as n`;
r = await call(B, { op: 'delete' }); ok(r.ok, 'suppression des données');
let after = await db`select (select count(*) from liloword.events where pid = ${B.pid}) + (select count(*) from liloword.messages where pid = ${B.pid})
                     + (select count(*) from liloword.errors where pid = ${B.pid}) + (select count(*) from liloword.messages where email = 'b@example.org') as n`;
ok(Number(before[0].n) >= 2 && Number(after[0].n) === 0, `statistiques, erreurs et messages du joueur effacés aussi (${before[0].n} → ${after[0].n})`);
gone = await db`select (select count(*) from liloword.accounts where pid = ${B.pid}) + (select count(*) from liloword.daily where pid = ${B.pid})::int as n`;
ok(Number(gone[0].n) === 0, 'compte et parties effacés');
r = await call(B, { op: 'me' }); ok(r.status === 401, 'jeton d’un compte supprimé : refusé');

console.log(`\n${passes} réussis, ${fails} échoués`);
await db.end();
process.exit(fails ? 1 : 0);
