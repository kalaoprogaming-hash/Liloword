// Tests du moteur et des fichiers de jeu : node tools/engine.test.mjs
import { readFileSync, readdirSync } from 'node:fs';
import * as LW from '../supabase/functions/_shared/engine.js';

const ROOT = new URL('..', import.meta.url).pathname;
const read = p => readFileSync(ROOT + p, 'utf-8');
let fails = 0, count = 0;
function ok(cond, msg) { count++; if (!cond) { fails++; console.log('ÉCHEC', msg); } }

const DICT = LW.parseWords(read('src/data/mots.txt'));
const COMMON = LW.parseWords(read('src/data/courants.txt'));
const files = readdirSync(ROOT + 'src/data').filter(f => /^niveaux-\d\d\.txt$/.test(f)).sort();
const LEVELS = LW.parseLevels(files.map(f => read('src/data/' + f)));
const COURSE = LW.parsePairs(read('src/data/course.txt')), DUEL = LW.parsePairs(read('src/data/duel.txt'));

/* ---------- dictionnaire compact ---------- */
const fc = LW.encodeFC(DICT), back = LW.parseFC(fc);
ok(back.size === DICT.size && [...DICT].every(w => back.has(w)), `dictionnaire compact : ${back.size} mots relus sur ${DICT.size}`);
ok(fc.length < 0.75 * read('src/data/mots.txt').length, `dictionnaire compact plus petit (${fc.length} octets)`);

/* ---------- niveaux : 1 000, difficulté toujours croissante, objectif jamais en baisse ---------- */
ok(LEVELS.length === 1000 && LEVELS.every((l, i) => l.n === i + 1), '1 000 niveaux numérotés de 1 à 1 000');
ok(LEVELS.every((l, i) => !i || l.diff > LEVELS[i - 1].diff), 'la difficulté affichée monte à chaque niveau');
ok(LEVELS.every((l, i) => !i || l.par >= LEVELS[i - 1].par), 'l’objectif ne baisse jamais');
ok(LEVELS[0].v.length === 1 && LEVELS[0].v[0].a === 'VOIR' && LEVELS[0].v[0].b === 'SOIN', 'niveau 1 : VOIR → SOIN pour tous');
ok(LEVELS.slice(1).every(l => l.v.length === 6), 'niveaux 2 à 1 000 : 6 versions');
ok(LEVELS.slice(0, 4).every(l => !l.limit) && LEVELS.slice(4).every(l => l.limit && l.max > l.par), 'coups illimités aux niveaux 1 à 4, puis coups permis');
ok(LEVELS.every((l, i) => !i || !LEVELS[i - 1].limit || !l.limit || l.max - l.par <= LEVELS[i - 1].max - LEVELS[i - 1].par), 'la marge de coups ne grandit jamais');
ok(LEVELS.every(l => (l.n % 50 === 0) === l.rules.boss), 'un boss à la fin de chaque monde');
ok(LEVELS.filter(l => l.rules.boss && l.n > 100).every(l => l.rules.via), 'les boss ont un mot imposé à partir du monde 3');
ok(LEVELS.every(l => !l.rules.chrono || l.rules.chrono === 30 + 12 * l.par), 'chrono : 30 s + 12 s par coup d’objectif');
const first = r => LEVELS.find(l => r(l.rules)).n;
ok(first(r => r.gold) > 50 && first(r => r.lock) === 101 && first(r => r.noundo) === 301 && first(r => r.chrono) === 401, `règles introduites dans l'ordre (or ${first(r => r.gold)}, verrou ${first(r => r.lock)}, sans ${first(r => r.noundo)}, chrono ${first(r => r.chrono)})`);
ok(LEVELS.filter(l => l.rules.via && !l.rules.boss).every(l => l.n > 200), 'mot imposé hors boss : après le niveau 200');

const graphs = {};
const G = (L, full) => graphs[(full ? 'f' : 'c') + L] || (graphs[(full ? 'f' : 'c') + L] = new LW.Graph(full ? DICT : COMMON, L));
function bfs(g, a, lock, sans) {
  const d = new Map([[a, 0]]), q = [a];
  for (let h = 0; h < q.length; h++) for (const v of g.neighbors(q[h], lock)) if (!d.has(v) && v !== sans) { d.set(v, d.get(q[h]) + 1); q.push(v); }
  return d;
}
let bad = [], seen = new Set(), dup = 0;
for (const l of LEVELS) {
  for (const v of l.v) {
    const key = v.a + '-' + v.b;
    if (seen.has(key) || seen.has(v.b + '-' + v.a)) dup++;
    seen.add(key);
    const g = G(v.a.length), r = l.rules;
    if (!DICT.has(v.a) || !DICT.has(v.b) || v.a.length !== v.b.length) { bad.push(l.n + ' mots'); continue; }
    let par;
    if (r.via) {
      if (!COMMON.has(v.w) || v.w.length !== v.a.length) { bad.push(l.n + ' passage ' + v.w); continue; }
      const d1 = bfs(g, v.a, -1, v.b).get(v.w), d2 = bfs(g, v.w, -1).get(v.b), d0 = bfs(g, v.a).get(v.b);
      par = d1 + d2;
      if (!(par > d0)) bad.push(l.n + ' mot imposé sur un plus court chemin');
    } else if (r.lock) {
      if (!(v.k >= 0 && v.a[v.k] === v.b[v.k])) { bad.push(l.n + ' verrou'); continue; }
      par = bfs(g, v.a, v.k).get(v.b);
    } else par = bfs(g, v.a).get(v.b);
    if (par !== l.par) bad.push(`${l.n} ${key} objectif ${par} au lieu de ${l.par}`);
    if (r.gold) {
      const da = bfs(g, v.a), db = bfs(g, v.b);
      if (!v.o || da.get(v.o) + db.get(v.o) !== par) bad.push(l.n + ' mot doré ' + v.o);
    }
  }
}
// mot imposé : l'objectif doit être atteignable sans repasser par un mot (le chemin le plus court trouvé par le moteur)
for (const l of LEVELS.filter(l => l.rules.via)) {
  for (let vi = 0; vi < l.v.length; vi++) {
    const v = l.v[vi], g = { a: v.a, b: v.b, w: v.w, k: -1 };
    const s = LW.solve([G(v.a.length)], v.a, g, new Set([v.a]));
    if (!s || s.length - 1 !== l.par || !LW.replay(DICT, s, LW.replayOpts(l, vi)).ok) bad.push(`${l.n} ${v.a}-${v.b} via ${v.w} : ${s ? s.length - 1 : 'aucun'} au lieu de ${l.par}`);
  }
}
ok(!bad.length, `objectif exact pour les 5 995 versions (règles comprises) ${bad.slice(0, 5).join(' ; ')}`);
ok(!dup, `aucune partie en double (${dup})`);
ok(LEVELS.every(l => l.v.every(v => G(v.a.length).path(v.a, v.b) !== null)), 'chaque version a une solution en mots courants');

/* ---------- rejeu et règles ---------- */
let r = LW.replay(DICT, 'VOIR SOIR SOIN');
ok(r.ok && r.moves === 2 && r.path === 2 && r.undos === 0, 'rejeu simple');
r = LW.replay(DICT, 'VOIR VOIE < SOIR SOIN');
ok(r.ok && r.moves === 3 && r.path === 2 && r.undos === 1, 'un mot annulé compte dans les coups, pas dans le chemin');
ok(LW.stars(r.path, 2) === 3 && LW.stars(4, 2) === 2 && LW.stars(5, 2) === 1, 'étoiles sur le chemin final');
ok(LW.gem(2, 3) && !LW.gem(3, 3), 'gemme : mieux que l’objectif');
ok(LW.replay(DICT, 'VOIR VOIE < SOIR SOIN', { noundo: true }).err === 'annuler', 'sans annulation : « < » refusé');
ok(LW.replay(DICT, 'VOIR SOIR SOIN', { lock: 0 }).err === 'verrou', 'case verrouillée : changer la 1re lettre est refusé');
ok(LW.replay(DICT, 'VOIR SOIR SOIN', { lock: 1 }).ok, 'case verrouillée : les autres lettres changent');
ok(LW.replay(DICT, 'VOIR SOIR SOIN', { via: 'VOIE', end: 'SOIN' }).err === 'passage', 'mot imposé : arrivée refusée avant le passage');
ok(LW.replay(DICT, 'VOIR VOIE SOIE SOIN', { via: 'VOIE', end: 'SOIN' }).ok, 'mot imposé traversé');
ok(LW.replay(DICT, 'VOIR SOIR SOIN SOIR').err === 'repete' && LW.replay(DICT, 'VOIR SOIR VOIR').err === 'repete' && LW.replay(DICT, 'VOIR XXXX SOIN').err === 'inconnu' && LW.replay(DICT, 'VOIR SOIRS').err === 'mot', 'mots refusés');
ok(LW.replay(DICT, 'VOIR SOIR SOIN', { end: 'SOIF' }).err === 'arrivee', 'arrivée attendue');

/* ---------- versions ---------- */
const L5 = LEVELS[4];
const seen5 = new Set([0, 1, 2, 3, 4, 5].map(t => LW.version(L5, 12345, t)));
ok(seen5.size === 6, 'chaque solution vue mène à une autre version (6 de suite, toutes différentes)');
ok(LW.allowedVersions(L5, 12345, 0).size === 1 && LW.allowedVersions(L5, 12345, 2).size === 3, 'versions permises : la sienne, puis une de plus par solution vue');
const p = LW.pick(LEVELS[150], 777, 0);
ok(p.a && p.b && p.par === LEVELS[150].par && LW.versionIndex(LEVELS[150], p.a, p.b) === p.vi, 'pick et versionIndex');
const via = LEVELS.find(l => l.rules.via), vp = LW.pick(via, 99, 0);
const sol = LW.solve([G(vp.a.length), G(vp.a.length, true)], vp.a, vp, new Set([vp.a]));
ok(sol && sol.includes(vp.w) && sol[sol.length - 1] === vp.b && sol.length - 1 === vp.par, `solution d'un niveau à mot imposé (${sol && sol.join(' ')})`);
ok(LW.replay(DICT, sol, LW.replayOpts(via, vp.vi)).ok, 'la solution passe le rejeu');
const lk = LEVELS.find(l => l.rules.lock), kp = LW.pick(lk, 5, 0);
const ksol = LW.solve([G(kp.a.length)], kp.a, kp, new Set([kp.a]));
ok(ksol && ksol.every(w => w[kp.k] === kp.a[kp.k]) && ksol.length - 1 === kp.par, 'solution d’un niveau à case verrouillée');

/* ---------- Course, Duel, médailles, pseudos ---------- */
ok(COURSE.length > 900 && COURSE.every(c => c.par >= 2 && c.par <= 4 && DICT.has(c.a) && DICT.has(c.b)), `Course : ${COURSE.length} parties courtes`);
ok(DUEL.length === 600 && DUEL.every(c => c.par >= 3 && c.par <= 6), 'Duel : 600 parties');
const s1 = LW.courseSet(COURSE, 42, 40), s2 = LW.courseSet(COURSE, 42, 40), s3 = LW.courseSet(COURSE, 43, 40);
ok(JSON.stringify(s1) === JSON.stringify(s2) && JSON.stringify(s1) !== JSON.stringify(s3), 'Course : même graine, même suite');
ok(s1.slice(0, 8).every(i => COURSE[i].par === 2) && COURSE[s1[8]].par === 3, 'Course : de plus en plus dur');
ok(LW.medal(20, 3) === 3 && LW.medal(35, 3) === 2 && LW.medal(60, 3) === 1 && LW.medal(100, 3) === 0, 'médailles de temps');
ok(LW.foldPseudo('N1qu3r') === 'niquer' && LW.foldPseudo('Pûûtaaain') === 'putain' && LW.foldPseudo('Kalw0rd') === 'kalword', 'pseudos : chiffres et répétitions');
ok(LW.dayNumber(new Date('2026-12-22T10:00:00Z')) === 21 && LW.dayKey(21) === '2026-12-22', 'jours depuis le 1er décembre 2026');
ok(LW.weekNumber(new Date('2026-12-21T00:00:00Z')) === 3 && LW.weekNumber(new Date('2026-12-27T23:00:00Z')) === 3, 'semaines (lundi)');
ok(LW.rareWords(['VOIR', 'VOIE', 'SOIE', 'SOIN'], COMMON) === [1, 2].filter(i => !COMMON.has(['VOIR', 'VOIE', 'SOIE', 'SOIN'][i])).length, 'mots rares');

console.log(`${count - fails}/${count} tests du moteur réussis`);
if (fails) process.exit(1);
