/* Liloword · moteur de jeu déterministe, partagé par l'app (navigateur), les tests (Node) et le serveur (Deno).
   Même graine + mêmes actions = même partie, au point près : c'est ce qui permet au serveur de valider les scores. */
(function (root) {
  'use strict';

  const N = 9, CELLS = N * N, MIN = 4, MAXW = 9;
  const VOYELLES = 'AEIOUY';
  // Valeur des lettres (proche du Scrabble français).
  const VAL = { A: 1, E: 1, I: 1, L: 1, N: 1, O: 1, R: 1, S: 1, T: 1, U: 1, D: 2, G: 2, M: 2, B: 3, C: 3, P: 3, F: 4, H: 4, V: 4, J: 8, Q: 8, K: 10, W: 10, X: 10, Y: 10, Z: 10 };
  // Multiplicateur (en dixièmes) selon la longueur du mot.
  const MULT = [0, 0, 0, 0, 10, 15, 20, 30, 40, 50];
  // Sac de lettres : poids relatifs, calibrés par tools/sim.mjs sur le dictionnaire.
  const SAC = { E: 160, A: 92, I: 80, S: 78, R: 74, N: 72, T: 70, O: 62, U: 50, L: 54, C: 36, M: 30, D: 30, P: 28, G: 18, B: 16, H: 12, F: 14, V: 13, J: 5, Q: 5, Y: 4, X: 3, Z: 4, K: 2, W: 1 };
  const BONUS_DIAMANT = 3;     // coups gagnés en trouvant le mot diamant
  const BONUS_COUP = 50;       // points par coup restant à la fin d'un niveau réussi
  const TUNE = { evite: 1 };    // nouvelles lettres : nombre de nouveaux tirages si elles forment un mot

  /* ---------- hasard reproductible ---------- */
  function hash(str) {
    let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
    for (let i = 0; i < str.length; i++) {
      const k = str.charCodeAt(i);
      h1 = h2 ^ Math.imul(h1 ^ k, 597399067); h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
      h3 = h4 ^ Math.imul(h3 ^ k, 951274213); h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
    }
    h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067); h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
    h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213); h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
    h1 ^= h2 ^ h3 ^ h4; h2 ^= h1; h3 ^= h1; h4 ^= h1;
    return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
  }
  function rng(seed) {
    let [a, b, c, d] = hash(String(seed));
    return () => {
      a |= 0; b |= 0; c |= 0; d |= 0;
      const t = (((a + b) | 0) + d) | 0;
      d = (d + 1) | 0; a = b ^ (b >>> 9); b = (c + (c << 3)) | 0; c = (c << 21) | (c >>> 11); c = (c + t) | 0;
      return (t >>> 0) / 4294967296;
    };
  }
  const int = (g, n) => Math.floor(g.r() * n);

  function makeBag(weights) {
    const letters = Object.keys(weights).sort(), cum = [];
    let s = 0;
    for (const l of letters) { s += weights[l]; cum.push(s); }
    return { letters, cum, total: s };
  }
  let BAG = makeBag(SAC);
  function draw(g) {
    const x = g.r() * BAG.total, { cum, letters } = BAG;
    let i = 0;
    while (cum[i] <= x) i++;
    return letters[i];
  }

  /* ---------- dictionnaire ---------- */
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/Œ/g, 'OE').replace(/Æ/g, 'AE').replace(/[^A-Z]/g, '');
  /* Texte de src/mots.txt → { has(mot), diamants, taille } */
  function parseDict(text) {
    const words = new Set();
    let diamants = [];
    for (const line of text.split('\n')) {
      if (!line) continue;
      if (line[0] === '#') { if (line.startsWith('#DIAMANTS ')) diamants = line.slice(10).trim().split(' '); continue; }
      words.add(line.trim());
    }
    return { has: w => words.has(w), diamants, size: words.size };
  }

  /* ---------- niveaux ---------- */
  const TYPES = ['mots', 'score', 'longs', 'or', 'diamant'];
  /* Niveau n (1, 2, 3…) : coups, objectif et seuils d'étoiles, sur une courbe calibrée par simulation (tools/sim.mjs).
     Les niveaux tournent sur cinq objectifs ; chaque tour de cinq niveaux est un peu plus dur. */
  const LONGS = [[2, 5], [3, 5], [4, 5], [1, 6], [2, 6], [2, 6], [2, 6], [3, 6], [3, 6], [2, 6], [3, 6], [3, 6], [1, 7], [1, 7], [1, 7]];
  const ETOILES = { mots: [0, 0], score: [0, 0], longs: [70, 110], or: [95, 140], diamant: [150, 215] };
  function level(n) {
    n = Math.max(1, Math.floor(n));
    const k = (n - 1) % 5, tier = Math.floor((n - 1) / 5), t = Math.min(tier, LONGS.length - 1);
    const type = TYPES[k], extra = type === 'mots' || type === 'score' ? 0 : 1 + (t >= 8 ? 1 : 0);
    const moves = Math.max(6, 15 - t) + extra;
    const L = { n, moves, type, target: 0, len: 0, dmin: 5, dmax: 6, stars: [0, 0] };
    switch (L.type) {
      case 'mots': L.target = Math.round(moves * (1.25 + 0.05 * t)); break;
      case 'score': L.target = Math.round(moves * (165 + 9 * t) / 10) * 10; break;
      case 'longs': [L.target, L.len] = LONGS[t]; break;
      case 'or': L.target = Math.min(7, 4 + Math.floor(t / 3)); break;
      case 'diamant': [L.dmin, L.dmax] = t < 3 ? [5, 6] : t < 6 ? [6, 7] : [7, 8]; break;
    }
    if (n === 1) L.target = 10;                                          // premier niveau : prise en main
    if (n === 2) L.target = Math.round(L.target * 0.8 / 10) * 10;
    if (L.type !== 'diamant') L.dmax = Math.min(8, 6 + (t >> 2));
    const e = ETOILES[L.type];
    L.stars = L.type === 'score' ? [Math.round(L.target * 1.12 / 10) * 10, Math.round(L.target * 1.35 / 10) * 10]
      : L.type === 'mots' ? [Math.round(L.target * 115 / 10) * 10, Math.round(L.target * 150 / 10) * 10]
      : [Math.round(moves * e[0] / 10) * 10, Math.round(moves * e[1] / 10) * 10];
    return L;
  }

  /* ---------- grille ---------- */
  const tile = (g, ch) => ({ id: g.nextId++, ch, sp: 0, gold: false });
  const rowOf = i => (i / N) | 0, colOf = i => i % N;
  const adjacent = (a, b) => a >= 0 && b >= 0 && a < CELLS && b < CELLS && Math.abs(rowOf(a) - rowOf(b)) + Math.abs(colOf(a) - colOf(b)) === 1;

  /* Mots d'une ligne de 9 cases : les plus longs d'abord, sans chevauchement. */
  function lineWords(dict, chars) {
    const out = [], used = new Array(N).fill(false);
    for (let len = MAXW; len >= MIN; len--) {
      for (let s = 0; s + len <= N; s++) {
        let w = '', ok = true;
        for (let j = s; j < s + len; j++) { if (!chars[j]) { ok = false; break; } w += chars[j]; }
        if (!ok || !dict.has(w)) continue;
        let free = true;
        for (let j = s; j < s + len; j++) if (used[j]) { free = false; break; }
        if (!free) continue;
        for (let j = s; j < s + len; j++) used[j] = true;
        out.push({ s, len, w });
      }
    }
    return out;
  }
  function rowChars(grid, r) { const a = []; for (let c = 0; c < N; c++) { const t = grid[r * N + c]; a.push(t ? t.ch : ''); } return a; }
  function colChars(grid, c) { const a = []; for (let r = 0; r < N; r++) { const t = grid[r * N + c]; a.push(t ? t.ch : ''); } return a; }

  /* Tous les mots présents (lignes de haut en bas, puis colonnes de gauche à droite). */
  function findWords(grid, dict) {
    const res = [];
    for (let r = 0; r < N; r++) for (const w of lineWords(dict, rowChars(grid, r))) {
      const cells = []; for (let j = 0; j < w.len; j++) cells.push(r * N + w.s + j);
      res.push({ text: w.w, cells, dir: 'h' });
    }
    for (let c = 0; c < N; c++) for (const w of lineWords(dict, colChars(grid, c))) {
      const cells = []; for (let j = 0; j < w.len; j++) cells.push((w.s + j) * N + c);
      res.push({ text: w.w, cells, dir: 'v' });
    }
    return res;
  }

  /* Un mot finissant en case i, vers la gauche ou vers le haut (sert à remplir sans mot déjà formé). */
  function wordEndingAt(grid, dict, i) {
    const r = rowOf(i), c = colOf(i);
    let w = '';
    for (let j = c; j >= 0 && grid[r * N + j]; j--) { w = grid[r * N + j].ch + w; if (w.length >= MIN && dict.has(w)) return true; }
    w = '';
    for (let j = r; j >= 0 && grid[j * N + c]; j--) { w = grid[j * N + c].ch + w; if (w.length >= MIN && dict.has(w)) return true; }
    return false;
  }

  /* Le coup a ↔ b forme-t-il un mot ? (au repos, la grille n'en contient aucun) */
  function swapMakesWord(grid, dict, a, b) {
    const ta = grid[a], tb = grid[b];
    if (!ta || !tb) return false;
    grid[a] = tb; grid[b] = ta;
    let found = false;
    const rows = new Set([rowOf(a), rowOf(b)]), cols = new Set([colOf(a), colOf(b)]);
    for (const r of rows) if (lineWords(dict, rowChars(grid, r)).length) { found = true; break; }
    if (!found) for (const c of cols) if (lineWords(dict, colChars(grid, c)).length) { found = true; break; }
    grid[a] = ta; grid[b] = tb;
    return found;
  }
  /* Coups possibles (au plus « limit »). */
  function validMoves(grid, dict, limit = Infinity) {
    const out = [];
    for (let i = 0; i < CELLS && out.length < limit; i++) {
      if (colOf(i) < N - 1 && swapMakesWord(grid, dict, i, i + 1)) out.push([i, i + 1]);
      if (out.length < limit && rowOf(i) < N - 1 && swapMakesWord(grid, dict, i, i + N)) out.push([i, i + N]);
    }
    return out;
  }

  function fillSafe(g, dict, keep) {
    for (let i = 0; i < CELLS; i++) {
      if (keep && keep(g.grid[i])) continue;
      g.grid[i] = null;
      let t = tile(g, draw(g));
      g.grid[i] = t;
      for (let k = 0; k < 30 && wordEndingAt(g.grid, dict, i); k++) t.ch = draw(g);
    }
  }
  /* Grille de départ : aucun mot déjà formé et au moins quelques coups possibles. */
  function fillBoard(g, dict) {
    for (let k = 0; k < 40; k++) {
      fillSafe(g, dict);
      if (!findWords(g.grid, dict).length && validMoves(g.grid, dict, 4).length >= 4) return;
    }
  }
  /* Plus aucun coup : on mélange les lettres (lettres spéciales et lettres d'or gardent leur état). */
  function shuffle(g, dict) {
    for (let k = 0; k < 60; k++) {
      const tiles = g.grid.slice();
      for (let i = tiles.length - 1; i > 0; i--) { const j = int(g, i + 1); [tiles[i], tiles[j]] = [tiles[j], tiles[i]]; }
      g.grid = tiles;
      if (!findWords(g.grid, dict).length && validMoves(g.grid, dict, 1).length) return;
    }
    for (let k = 0; k < 40; k++) {
      fillSafe(g, dict, t => t && (t.sp || t.gold));
      if (!findWords(g.grid, dict).length && validMoves(g.grid, dict, 1).length) return;
    }
  }

  /* ---------- partie ---------- */
  function newGame(dict, n, seed) {
    const L = level(n);
    const g = {
      v: 1, lvl: L, seed: String(seed), r: rng(String(seed) + '|' + L.n), grid: new Array(CELLS).fill(null), nextId: 1,
      moves: L.moves, used: 0, score: 0, words: [], nLong: 0, goldTotal: 0, gold: 0, chainMax: 0,
      diamond: '', shown: [], found: false, wrong: 0, over: false, won: false, bonus: 0, stars: 0, log: []
    };
    const pool = dict.diamants.filter(w => w.length >= L.dmin && w.length <= L.dmax);
    g.diamond = pool.length ? pool[int(g, pool.length)] : 'LILOWORD';
    g.shown = g.diamond.split('').map((_, i) => i === 0);
    fillBoard(g, dict);
    if (L.type === 'or') {
      const cells = [];
      while (cells.length < L.target) { const i = int(g, CELLS); if (!cells.includes(i)) cells.push(i); }
      for (const i of cells) g.grid[i].gold = true;
      g.goldTotal = cells.length;
    }
    return g;
  }

  const snapshot = g => g.grid.map(t => (t ? { id: t.id, ch: t.ch, sp: t.sp, gold: t.gold } : null));
  /* Une lettre posée en i forme-t-elle un mot qui la contient (ligne ou colonne) ? */
  function wordThrough(grid, dict, i) {
    const r = rowOf(i), c = colOf(i);
    for (const w of lineWords(dict, rowChars(grid, r))) if (c >= w.s && c < w.s + w.len) return true;
    for (const w of lineWords(dict, colChars(grid, c))) if (r >= w.s && r < w.s + w.len) return true;
    return false;
  }
  /* Chute des lettres puis arrivée de nouvelles lettres par le haut. Une nouvelle lettre qui formerait un mot
     est retirée jusqu'à EVITE fois : les cascades restent possibles sans que la grille joue toute seule. */
  function gravity(g, dict) {
    for (let c = 0; c < N; c++) {
      let w = N - 1;
      for (let r = N - 1; r >= 0; r--) {
        const t = g.grid[r * N + c];
        if (!t) continue;
        if (w !== r) { g.grid[w * N + c] = t; g.grid[r * N + c] = null; }
        w--;
      }
      for (let r = w; r >= 0; r--) {
        const t = tile(g, draw(g));
        g.grid[r * N + c] = t;
        for (let k = 0; k < TUNE.evite && wordThrough(g.grid, dict, r * N + c); k++) t.ch = draw(g);
      }
    }
  }

  function goalDone(g) {
    const L = g.lvl;
    switch (L.type) {
      case 'mots': return g.words.length >= L.target;
      case 'score': return g.score >= L.target;
      case 'longs': return g.nLong >= L.target;
      case 'or': return g.gold >= g.goldTotal;
      case 'diamant': return g.found;
    }
    return false;
  }
  function progress(g) {
    const L = g.lvl;
    switch (L.type) {
      case 'mots': return [Math.min(g.words.length, L.target), L.target];
      case 'score': return [Math.min(g.score, L.target), L.target];
      case 'longs': return [Math.min(g.nLong, L.target), L.target];
      case 'or': return [g.gold, g.goldTotal];
      case 'diamant': return [g.found ? 1 : 0, 1];
    }
    return [0, 1];
  }
  function checkEnd(g) {
    if (g.over) return;
    if (goalDone(g)) {
      g.over = true; g.won = true;
      g.bonus = g.moves * BONUS_COUP; g.score += g.bonus;
      g.stars = g.score >= g.lvl.stars[1] ? 3 : g.score >= g.lvl.stars[0] ? 2 : 1;
    } else if (g.moves <= 0) { g.over = true; g.won = false; g.stars = 0; }
  }

  /* Résout les mots formés, en cascade ; renvoie les étapes pour l'animation. */
  function resolve(g, dict, words, swapped) {
    const steps = [];
    let chain = 1;
    while (words.length && chain <= 60) {
      const st = { chain, words: [], cleared: [], made: [], blasts: [], reveal: -1, pts: 0, cross: 0 };
      const clear = new Set(), count = new Map(), made = new Map();
      for (const w of words) for (const i of w.cells) count.set(i, (count.get(i) || 0) + 1);
      for (const w of words) {
        let base = 0;
        for (const ch of w.text) base += VAL[ch] || 1;
        const pts = Math.floor(base * MULT[w.text.length] * (chain + 1) / 2);
        st.words.push({ text: w.text, cells: w.cells, pts });
        st.pts += pts;
        g.words.push(w.text);
        if (g.lvl.type === 'longs' && w.text.length >= g.lvl.len) g.nLong++;
        for (const i of w.cells) clear.add(i);
        if (w.text.length >= 6) {
          const sw = chain === 1 ? swapped.find(i => w.cells.includes(i)) : undefined;
          const at = sw ?? w.cells[w.cells.length >> 1];
          made.set(at, Math.max(made.get(at) || 0, w.text.length >= 7 ? 2 : 1));
        }
      }
      for (const v of count.values()) if (v > 1) st.cross++;
      if (st.cross) st.pts += 50 * st.cross * chain;
      /* lettres spéciales prises dans un mot : éclair (ligne et colonne) ou bombe (3 × 3) */
      const queue = [...clear].filter(i => g.grid[i] && g.grid[i].sp && !made.has(i));
      const seen = new Set(queue);
      while (queue.length) {
        const i = queue.shift(), t = g.grid[i], r = rowOf(i), c = colOf(i), area = [];
        if (t.sp === 1) { for (let j = 0; j < N; j++) { area.push(r * N + j); area.push(j * N + c); } }
        else for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { const rr = r + dr, cc = c + dc; if (rr >= 0 && rr < N && cc >= 0 && cc < N) area.push(rr * N + cc); }
        st.blasts.push({ i, sp: t.sp });
        for (const j of area) {
          if (clear.has(j) || made.has(j) || !g.grid[j]) continue;
          clear.add(j);
          st.pts += 10 * (VAL[g.grid[j].ch] || 1);
          if (g.grid[j].sp && !seen.has(j)) { seen.add(j); queue.push(j); }
        }
      }
      for (const i of made.keys()) clear.delete(i);
      for (const i of clear) if (g.grid[i] && g.grid[i].gold) g.gold++;
      for (const [i, sp] of made) { g.grid[i].sp = Math.max(g.grid[i].sp, sp); st.made.push({ i, sp }); }
      for (const i of clear) g.grid[i] = null;
      st.cleared = [...clear].sort((a, b) => a - b);
      g.score += st.pts;
      if (chain >= 2 && !g.found) {
        const hid = [];
        g.shown.forEach((s, i) => { if (!s) hid.push(i); });
        if (hid.length > 1) { const k = hid[int(g, hid.length)]; g.shown[k] = true; st.reveal = k; }
      }
      gravity(g, dict);
      st.grid = snapshot(g);
      steps.push(st);
      g.chainMax = Math.max(g.chainMax, chain);
      chain++;
      words = findWords(g.grid, dict);
    }
    if (!validMoves(g.grid, dict, 1).length) { shuffle(g, dict); steps.push({ shuffle: true, grid: snapshot(g) }); }
    return steps;
  }

  /* Coup du joueur : échange les lettres des cases a et b. Sans mot formé, rien ne change. */
  function play(g, dict, a, b) {
    if (g.over || !adjacent(a, b) || !g.grid[a] || !g.grid[b]) return { ok: false };
    [g.grid[a], g.grid[b]] = [g.grid[b], g.grid[a]];
    const words = findWords(g.grid, dict);
    if (!words.length) { [g.grid[a], g.grid[b]] = [g.grid[b], g.grid[a]]; return { ok: false }; }
    g.moves--; g.used++;
    g.log.push([a, b]);
    const steps = resolve(g, dict, words, [b, a]);
    checkEnd(g);
    return { ok: true, steps };
  }

  /* Proposition pour le mot diamant : la bonne réponse rapporte des points et 3 coups, une erreur coûte 1 coup. */
  function guess(g, text) {
    const w = norm(text);
    if (g.over || g.found || !w) return { ok: false };
    g.log.push(['g', w]);
    if (w === g.diamond) {
      const hidden = g.shown.filter(s => !s).length, pts = 100 * Math.max(1, hidden);
      g.found = true; g.shown = g.shown.map(() => true); g.score += pts; g.moves += BONUS_DIAMANT;
      checkEnd(g);
      return { ok: true, correct: true, pts, bonus: BONUS_DIAMANT };
    }
    g.wrong++; g.moves = Math.max(0, g.moves - 1);
    checkEnd(g);
    return { ok: true, correct: false };
  }

  /* Rejoue une partie à partir de la graine et des actions : null si une action est impossible. */
  function replay(dict, n, seed, log) {
    const g = newGame(dict, n, seed);
    if (!Array.isArray(log) || log.length > 400) return null;
    for (const a of log) {
      if (g.over || !Array.isArray(a)) return null;
      if (a[0] === 'g') { if (typeof a[1] !== 'string' || a[1].length > 20 || !guess(g, a[1]).ok) return null; }
      else if (!Number.isInteger(a[0]) || !Number.isInteger(a[1]) || !play(g, dict, a[0], a[1]).ok) return null;
    }
    return g;
  }

  /* Meilleur coup selon les points immédiats (indice et robot de calibrage). */
  function bestMove(g, dict) {
    let best = null, bestPts = -1;
    for (const [a, b] of validMoves(g.grid, dict)) {
      [g.grid[a], g.grid[b]] = [g.grid[b], g.grid[a]];
      let pts = 0;
      for (const w of findWords(g.grid, dict)) { let base = 0; for (const ch of w.text) base += VAL[ch] || 1; pts += base * MULT[w.text.length]; }
      [g.grid[a], g.grid[b]] = [g.grid[b], g.grid[a]];
      if (pts > bestPts) { bestPts = pts; best = [a, b]; }
    }
    return best;
  }

  const api = {
    N, CELLS, MIN, VOYELLES, VAL, SAC, BONUS_DIAMANT, BONUS_COUP, TYPES,
    rng, norm, parseDict, level, adjacent, findWords, validMoves, newGame, play, guess, replay, bestMove,
    snapshot, progress, goalDone, TUNE, setBag: w => { BAG = makeBag(w); }
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.LW = api;
})(typeof self !== 'undefined' ? self : globalThis);
