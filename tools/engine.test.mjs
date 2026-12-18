// Tests du moteur : node tools/engine.test.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const LW = require('../src/engine.js');
const text = fs.readFileSync(new URL('../src/mots.txt', import.meta.url), 'utf8');
const dict = LW.parseDict(text);

// Dictionnaire : mots courants, prénoms, noms, pays ; rien sous 4 lettres ni au-delà de 9
for (const w of ['MAISON', 'MANGEONS', 'ECOLE', 'COEUR', 'JEAN', 'MARIE', 'MARTIN', 'NICOLAS', 'ATANGANA', 'YAOUNDE', 'CAMEROUN', 'AFRIQUE', 'DOUALA']) assert.ok(dict.has(w), w);
for (const w of ['OUI', 'ALLAH', 'XQZW', 'ANTICONSTITUTIONNEL']) assert.ok(!dict.has(w), w);
assert.ok(dict.diamants.length > 200 && dict.diamants.every(w => dict.has(w) && w.length >= 5 && w.length <= 8));
assert.equal(LW.norm('Éléphant'), 'ELEPHANT'); assert.equal(LW.norm('cœur'), 'COEUR'); assert.equal(LW.norm(' Jean-Pierre '), 'JEANPIERRE');

// Niveaux : 5 objectifs qui tournent, jamais moins de 6 coups, seuils d'étoiles croissants
for (let n = 1; n <= 200; n++) {
  const L = LW.level(n);
  assert.ok(L.moves >= 6 && L.stars[0] < L.stars[1], 'niveau ' + n);
  assert.equal(L.type, LW.TYPES[(n - 1) % 5]);
}

// Grille de départ : aucun mot déjà formé, des coups possibles, partie identique pour une même graine
const a = LW.newGame(dict, 7, 'graine'), b = LW.newGame(dict, 7, 'graine'), c = LW.newGame(dict, 7, 'autre');
assert.deepEqual(LW.snapshot(a), LW.snapshot(b));
assert.notDeepEqual(LW.snapshot(a).map(t => t.ch), LW.snapshot(c).map(t => t.ch));
assert.equal(LW.findWords(a.grid, dict).length, 0);
assert.ok(LW.validMoves(a.grid, dict).length >= 4);

// Un échange sans mot ne coûte rien ; cases non voisines refusées
const g = LW.newGame(dict, 2, 'test-coups');
const movesBefore = g.moves, firstCh = g.grid.map(t => t.ch).join('');
let bad = null;
outer: for (let i = 0; i < 81; i++) for (const j of [i + 1, i + 9]) {
  if (!LW.adjacent(i, j)) continue;
  if (!LW.validMoves(g.grid, dict).some(([x, y]) => x === i && y === j)) { bad = [i, j]; break outer; }
}
assert.equal(LW.play(g, dict, bad[0], bad[1]).ok, false);
assert.equal(LW.play(g, dict, 0, 2).ok, false);
assert.equal(g.moves, movesBefore); assert.equal(g.grid.map(t => t.ch).join(''), firstCh);

// Un vrai coup : mots comptés, coup décompté, grille pleine et sans mot au repos
const [x, y] = LW.validMoves(g.grid, dict)[0];
const r = LW.play(g, dict, x, y);
assert.ok(r.ok && r.steps.length >= 1 && r.steps[0].words.length >= 1);
assert.equal(g.moves, movesBefore - 1);
assert.ok(g.grid.every(Boolean));
assert.equal(LW.findWords(g.grid, dict).length, 0);
assert.ok(g.score > 0 && g.words.length >= 1);

// Parties complètes jouées au hasard : rejouées à l'identique (même score, mêmes mots), comme sur le serveur
const R = LW.rng('tests');
let wins = 0, total = 0;
for (let n = 1; n <= 20; n++) {
  const p = LW.newGame(dict, n, 'partie-' + n);
  while (!p.over) {
    if (!p.found && p.shown.filter(Boolean).length >= p.diamond.length - 2 && R() < 0.5) LW.guess(p, R() < 0.7 ? p.diamond : 'FAUX');
    if (p.over) break;
    const all = LW.validMoves(p.grid, dict);
    const m = all[Math.floor(R() * all.length)];
    assert.ok(LW.play(p, dict, m[0], m[1]).ok);
    assert.equal(LW.findWords(p.grid, dict).length, 0, 'aucun mot au repos');
    assert.ok(LW.validMoves(p.grid, dict, 1).length || p.over, 'toujours un coup possible');
  }
  const q = LW.replay(dict, n, 'partie-' + n, JSON.parse(JSON.stringify(p.log)));
  assert.ok(q, 'rejeu ' + n);
  assert.deepEqual([q.score, q.won, q.stars, q.words.join(), q.moves], [p.score, p.won, p.stars, p.words.join(), p.moves]);
  total++; if (p.won) wins++;
}
console.log(`20 parties au hasard rejouées à l'identique (${wins} gagnées)`);

// Rejeu : actions impossibles refusées
assert.equal(LW.replay(dict, 3, 's', [[0, 2]]), null);
assert.equal(LW.replay(dict, 3, 's', [['g', 'x'.repeat(30)]]), null);
assert.equal(LW.replay(dict, 3, 's', 'pas une liste'), null);
const done = LW.newGame(dict, 5, 'diamant');
LW.guess(done, done.diamond);
assert.ok(done.over && done.won, 'niveau diamant gagné en trouvant le mot');
assert.equal(LW.replay(dict, 5, 'diamant', [['g', done.diamond], ['g', done.diamond]]), null, 'action après la fin refusée');

// Mot diamant : erreur = -1 coup ; bonne réponse = points + 3 coups ; insensible aux accents
const d = LW.newGame(dict, 2, 'diam');
const m0 = d.moves;
assert.equal(LW.guess(d, 'ZZZZZ').correct, false); assert.equal(d.moves, m0 - 1);
const ok = LW.guess(d, d.diamond.toLowerCase());
assert.ok(ok.correct && ok.pts >= 100); assert.equal(d.moves, m0 - 1 + LW.BONUS_DIAMANT);

// Lettres spéciales, sur une grille préparée sans aucun mot (motif de Q, X, Z, W, K)
function prepared(rows) {
  const p = LW.newGame(dict, 2, 'special');
  for (let i = 0; i < 81; i++) { p.grid[i].ch = 'QXZWK'[((i / 9 | 0) * 3 + i % 9) % 5]; p.grid[i].sp = 0; p.grid[i].gold = false; }
  for (const [r, txt] of rows) for (let c = 0; c < txt.length; c++) p.grid[r * 9 + c].ch = txt[c];
  assert.equal(LW.findWords(p.grid, dict).length, 0, 'grille préparée sans mot');
  return p;
}
// JARIDN + échange I/D → JARDIN (6 lettres) : un éclair apparaît là où la lettre a été posée
let p6 = prepared([[4, 'JARIDN']]);
let r6 = LW.play(p6, dict, 39, 40);
assert.ok(r6.ok); assert.equal(r6.steps[0].words[0].text, 'JARDIN');
assert.deepEqual(r6.steps[0].made, [{ i: 40, sp: 1 }]);
// JARIDNS → JARDINS (7 lettres) : une bombe
let p7 = prepared([[4, 'JARIDNS']]);
let r7 = LW.play(p7, dict, 39, 40);
assert.ok(r7.ok); assert.equal(r7.steps[0].words[0].text, 'JARDINS'); assert.equal(r7.steps[0].made[0].sp, 2);
// Une bombe prise dans un mot vide le carré 3 × 3 autour d'elle
let pb = prepared([[4, 'JARIDN']]);
pb.grid[38].sp = 2;  // le R de JARDIN (ligne 4, colonne 2)
const before = pb.score;
let rb = LW.play(pb, dict, 39, 40);
assert.ok(rb.ok);
const first = rb.steps[0];
assert.deepEqual(first.blasts, [{ i: 38, sp: 2 }]);
for (const i of [28, 29, 30, 46, 47, 48]) assert.ok(first.cleared.includes(i), 'case ' + i + ' vidée par la bombe');
assert.ok(pb.score > before);
// Lettres d'or : comptées quand elles sont prises dans un mot
let pg = prepared([[4, 'JARIDN']]);
pg.grid[36].gold = true; pg.goldTotal = 1;
LW.play(pg, dict, 39, 40);
assert.equal(pg.gold, 1);
console.log('OK');
