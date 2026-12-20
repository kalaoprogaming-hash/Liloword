// Tests du moteur et des fichiers de parties.  node tools/engine.test.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require('../src/engine.js');
const LW = globalThis.LW;

let fails = 0, passes = 0;
const ok = (cond, msg) => { if (cond) passes++; else { fails++; console.log('ÉCHEC', msg); } };

const dict = LW.parseWords(readFileSync(new URL('../src/mots.txt', import.meta.url), 'utf8'));
const common = LW.parseWords(readFileSync(new URL('../src/courants.txt', import.meta.url), 'utf8'));
const data = LW.parseLevels(readFileSync(new URL('../src/niveaux.txt', import.meta.url), 'utf8'));

ok(dict.size > 20000, 'dictionnaire chargé ' + dict.size);
ok([...common].every(w => dict.has(w)), 'mots courants tous dans le dictionnaire');
ok(data.levels.length === 1000 && data.levels.every((l, i) => l.n === i + 1), "1 000 niveaux numérotés");
ok(data.days.length >= 365, 'au moins un an de défis du jour');
ok(LW.norm('Même') === 'MEME' && LW.norm('cœur') === 'COEUR' && LW.norm('  é-t-é ') === 'ETE', 'normalisation');

// règles d'un coup
ok(LW.diff('VOIR', 'SOIR') === 0 && LW.diff('SOIR', 'SOIN') === 3, 'une lettre de différence');
ok(LW.diff('VOIR', 'VOIR') === -1 && LW.diff('VOIR', 'SOIN') === -1 && LW.diff('VOIR', 'VOIRE') === -1, 'zéro, deux lettres ou longueur différente refusés');

// vérification d'une échelle
const l1 = data.levels[0];
ok(l1.a === 'VOIR' && l1.b === 'SOIN' && l1.par === 2, 'niveau 1 = VOIR → SOIN, objectif 2 (comme sur la photo)');
let r = LW.check(dict, 'VOIR', 'SOIN', ['VOIR', 'SOIR', 'SOIN']);
ok(r.ok && r.moves === 2, 'échelle valide');
ok(!LW.check(dict, 'VOIR', 'SOIN', ['SOIR', 'SOIN']).ok, 'mauvais départ');
ok(!LW.check(dict, 'VOIR', 'SOIN', ['VOIR', 'SOIR']).ok, 'arrivée manquante');
ok(LW.check(dict, 'VOIR', 'SOIN', ['VOIR', 'VOIN', 'SOIN']).err === 'inconnu', 'mot inconnu');
ok(LW.check(dict, 'VOIR', 'SOIN', ['VOIR', 'SOIN']).err === 'lettre', 'deux lettres d’un coup');
ok(LW.check(dict, 'VOIR', 'SOIN', ['VOIR', 'SOIR', 'VOIR', 'SOIR', 'SOIN']).err === 'repete', 'mot répété');
ok(!LW.check(dict, 'VOIR', 'SOIN', 'VOIR SOIR SOIN').ok, 'pas un tableau');
ok(!LW.check(dict, 'VOIR', 'SOIN', ['VOIR', 'soir', 'SOIN']).ok, 'minuscules refusées');
ok(!LW.check(dict, 'VOIR', 'SOIN', ['VOIR', 12, 'SOIN']).ok, 'pas un mot');
ok(LW.check(dict, 'VOIR', 'SOIN', ['VOIR', 'SOIR', 'SOIT', 'SOIN']).moves === 3, 'détour accepté');
ok(LW.stars(2, 2) === 3 && LW.stars(1, 2) === 3 && LW.stars(4, 2) === 2 && LW.stars(5, 2) === 1, 'étoiles');

// prénoms et noms acceptés
ok(dict.has('MARIE') && dict.has('PAUL'), 'prénoms dans le dictionnaire');

// jours
ok(LW.dayNumber(data, new Date('2026-12-01T00:00:00Z')) === 0 && LW.dayNumber(data, new Date('2026-12-20T23:59:59Z')) === 19, 'numéro du jour');
ok(LW.dayKey(data, 19) === '2026-12-20' && LW.dayKey(data, 31) === '2027-01-01', 'date du jour');
ok(LW.daily(data, 19).a === data.days[19].a && LW.daily(data, data.days.length + 2).a === data.days[2].a, 'défi du jour en boucle');

// chaque partie : mots courants, objectif = plus court chemin par les mots courants, jouable avec le dictionnaire
const graphs = {}, full = {};
for (let L = LW.MIN; L <= LW.MAX; L++) { graphs[L] = new LW.Graph(common, L); full[L] = new LW.Graph(dict, L); }
const all = data.levels.map(l => ['niveau ' + l.n, l]).concat(data.days.map((d, i) => ['jour ' + i, d]));
let bad = 0, beaten = 0;
for (const [name, p] of all) {
  const L = p.a.length;
  if (p.b.length !== L || !common.has(p.a) || !common.has(p.b)) { bad++; console.log('mots', name, p); continue; }
  const path = graphs[L].path(p.a, p.b);
  if (!path || path.length - 1 !== p.par) { bad++; console.log('objectif', name, p, path && path.length - 1); continue; }
  const r2 = LW.check(dict, p.a, p.b, path);
  if (!r2.ok) { bad++; console.log('chemin refusé', name, r2); continue; }
  const f = full[L].path(p.a, p.b);
  if (f.length - 1 < p.par) beaten++;
}
ok(bad === 0, 'toutes les parties ont le bon objectif (' + all.length + ')');
console.log(`objectif battable avec des mots rares dans ${beaten} parties sur ${all.length}`);

// chemin qui évite des mots déjà écrits
const g4 = graphs[4];
const p1 = g4.path('VOIR', 'SOIN');
ok(p1 && p1.length === 3, 'indice : chemin VOIR → SOIN');
const p2 = g4.path('VOIR', 'SOIN', new Set(['SOIR']));
ok(p2 && !p2.includes('SOIR') && p2.length >= 3, 'indice en évitant SOIR : ' + (p2 || []).join(' '));
ok(g4.path('ZZZZ', 'SOIN') === null, 'mot isolé : pas de chemin');

console.log(`${passes} réussis, ${fails} échecs`);
process.exit(fails ? 1 : 0);
