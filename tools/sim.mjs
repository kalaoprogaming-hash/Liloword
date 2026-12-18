// Calibrage : mesure la grille (coups possibles, cascades) et la difficulté des niveaux avec deux robots.
//   node tools/sim.mjs [parties par niveau] [niveaux] [evite]
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const LW = require('../src/engine.js');
const dict = LW.parseDict(fs.readFileSync(new URL('../src/mots.txt', import.meta.url), 'utf8'));
const RUNS = +(process.argv[2] || 30), LEVELS = +(process.argv[3] || 25);
if (process.argv[4] !== undefined) LW.TUNE.evite = +process.argv[4];

// 1) grilles de départ et cascades (coups au hasard sur 300 coups)
let moves = 0, t0 = Date.now();
for (let i = 0; i < 100; i++) { const g = LW.newGame(dict, 1, 'b' + i); moves += LW.validMoves(g.grid, dict).length; }
let direct = 0, casc = 0, played = 0, longest = 0;
const R0 = LW.rng('cascades');
for (let i = 0; played < 300; i++) {
  const g = LW.newGame(dict, 2, 'c' + i);
  for (let k = 0; k < 15 && !g.over; k++) {
    const all = LW.validMoves(g.grid, dict); const m = all[Math.floor(R0() * all.length)];
    const r = LW.play(g, dict, m[0], m[1]); played++;
    for (const s of r.steps) if (s.words) { if (s.chain === 1) direct += s.words.length; else casc += s.words.length; longest = Math.max(longest, s.chain); }
  }
}
console.log(`dico ${dict.size} | évite ${LW.TUNE.evite} | coups possibles au départ ${(moves / 100).toFixed(1)} | par coup : ${(direct / played).toFixed(2)} mot(s) direct(s), ${(casc / played).toFixed(2)} en cascade | chaîne max ${longest}`);
if (!LEVELS) process.exit(0);

// 2) robots : « fort » vise l'objectif du niveau ; « moyen » joue un coup au hasard parmi les possibles
function value(g, a, b) {
  [g.grid[a], g.grid[b]] = [g.grid[b], g.grid[a]];
  let v = 0;
  for (const w of LW.findWords(g.grid, dict)) {
    let base = 0; for (const ch of w.text) base += LW.VAL[ch] || 1;
    v += base * [0, 0, 0, 0, 10, 15, 20, 30, 40, 50][w.text.length];
    if (g.lvl.type === 'or') v += 1000 * w.cells.filter(i => g.grid[i].gold).length;
    if (g.lvl.type === 'longs' && w.text.length >= g.lvl.len) v += 1000;
    v += w.text.length >= 6 ? 150 : 0;
  }
  [g.grid[a], g.grid[b]] = [g.grid[b], g.grid[a]];
  return v;
}
function bot(g, kind, R) {
  while (!g.over) {
    if (!g.found && g.shown.filter(Boolean).length >= g.diamond.length - 1) LW.guess(g, g.diamond);
    if (g.over) break;
    const all = LW.validMoves(g.grid, dict);
    if (!all.length) break;
    let m;
    if (kind === 'fort') { let bv = -1; for (const x of all) { const v = value(g, x[0], x[1]); if (v > bv) { bv = v; m = x; } } }
    else m = all[Math.floor(R() * all.length)];
    LW.play(g, dict, m[0], m[1]);
  }
  return g;
}
const R = LW.rng('robot');
console.log('niv type     obj  coups | fort : gagne méd.gagnée étoiles mots | moyen : gagne méd.gagnée étoiles mots | seuils');
for (let n = 1; n <= LEVELS; n++) {
  const L = LW.level(n), res = { fort: [], moyen: [] };
  for (const kind of ['fort', 'moyen']) for (let i = 0; i < RUNS; i++) res[kind].push(bot(LW.newGame(dict, n, `${kind}-${n}-${i}`), kind, R));
  const f = res.fort, m = res.moyen, avg = (a, k) => a.reduce((s, g) => s + k(g), 0) / a.length;
  const obj = L.type === 'longs' ? `${L.target}×${L.len}` : L.type === 'diamant' ? `${L.dmin}-${L.dmax}` : L.target;
  const med = a => { const w = a.filter(g => g.won).map(g => g.score).sort((x, y) => x - y); return w.length ? w[w.length >> 1] : 0; };
  const row = a => `${(avg(a, g => g.won) * 100).toFixed(0).padStart(4)}% ${String(med(a)).padStart(5)} ${avg(a, g => g.stars).toFixed(1).padStart(4)} ${avg(a, g => g.words.length).toFixed(1).padStart(5)}`;
  console.log(`${String(n).padStart(3)} ${L.type.padEnd(8)} ${String(obj).padStart(5)} ${String(L.moves).padStart(5)} | ${row(f)} | ${row(m)} | ${L.stars.join(' / ')}`);
}
