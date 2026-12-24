/* Liloword · moteur du jeu (échelle de mots) — un seul fichier, importé par l'appli, par la fonction serveur et par les tests.
   Règle : passer du mot de départ au mot d'arrivée en changeant une seule lettre à la fois, chaque étape étant un mot du
   dictionnaire (prénoms et noms compris), sans repasser par un mot déjà écrit.
   - Chaque mot validé compte dans les coups permis, même s'il est annulé ensuite.
   - Les étoiles ne comptent que le chemin final (un mot annulé ne coûte pas d'étoile).
   Règles de certains niveaux : case verrouillée (une lettre ne change jamais), mot imposé (à traverser avant l'arrivée),
   sans annulation, chrono (temps limité), mot doré (bonus facultatif), boss (fin de monde).
   Chaque niveau existe en plusieurs versions de même difficulté : chaque joueur reçoit la sienne. */

export const MIN = 4, MAX = 6, MAX_COUPS = 60, UNDO = '<';

/* Majuscules sans accents : « Même » → « MEME ». */
export function norm(s) {
  return String(s || '').toUpperCase().replace(/Œ/g, 'OE').replace(/Æ/g, 'AE')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z]/g, '');
}

/* Un mot par ligne ; les lignes « # » sont des en-têtes. */
export function parseWords(text) {
  const set = new Set(), lines = String(text).split('\n');
  for (const l of lines) { const w = l.trim(); if (w && w[0] !== '#') set.add(w); }
  return set;
}

/* Dictionnaire compact (« codage par préfixe ») : mots triés ; chaque ligne = nombre de lettres reprises du mot précédent
   (un chiffre) puis la fin du mot. « ABAT », « ABATS » → « 0ABAT », « 4S ». */
export function encodeFC(words) {
  const sorted = [...words].sort(), out = ['#LILOWORD-MOTS-FC 1'];
  let prev = '';
  for (const w of sorted) {
    let k = 0;
    while (k < 9 && k < prev.length && k < w.length && prev[k] === w[k]) k++;
    out.push(k + w.slice(k));
    prev = w;
  }
  return out.join('\n') + '\n';
}
export function parseFC(text) {
  const set = new Set(), lines = String(text).split('\n');
  let prev = '';
  for (const l of lines) {
    if (!l || l[0] === '#') continue;
    const k = l.charCodeAt(0) - 48, w = prev.slice(0, k) + l.slice(1).trim();
    set.add(w);
    prev = w;
  }
  return set;
}

/* Règle d'un niveau : « - » ou « verrou,sans,chrono126,passage,or,boss ». */
export function parseRules(s) {
  const r = { lock: false, via: false, noundo: false, chrono: 0, gold: false, boss: false };
  for (const x of String(s || '-').split(',')) {
    if (x === 'verrou') r.lock = true;
    else if (x === 'passage') r.via = true;
    else if (x === 'sans') r.noundo = true;
    else if (x === 'or') r.gold = true;
    else if (x === 'boss') r.boss = true;
    else if (/^chrono\d+$/.test(x)) r.chrono = +x.slice(6);
  }
  return r;
}
export function rulesText(r) {
  const out = [];
  if (r.lock) out.push('verrou');
  if (r.noundo) out.push('sans');
  if (r.chrono) out.push('chrono' + r.chrono);
  if (r.via) out.push('passage');
  if (r.gold) out.push('or');
  if (r.boss) out.push('boss');
  return out.join(',') || '-';
}

/* Version : « DEPART-ARRIVEE[/kN][/vMOT][/oMOT] » (k : case verrouillée, v : mot imposé, o : mot doré). */
export function parseVersion(tok) {
  const p = String(tok).split('/'), ab = p[0].split('-'), v = { a: ab[0], b: ab[1], k: -1, w: '', o: '' };
  for (let i = 1; i < p.length; i++) {
    const c = p[i][0], x = p[i].slice(1);
    if (c === 'k') v.k = +x; else if (c === 'v') v.w = x; else if (c === 'o') v.o = x;
  }
  return v;
}

/* Fichiers de niveaux (un par monde) : « n objectif coups_permis difficulté règle version… ». */
export function parseLevels(texts) {
  const out = [];
  for (const text of [].concat(texts)) {
    for (const line of String(text).split('\n')) {
      const l = line.trim();
      if (!l || l[0] === '#') continue;
      const p = l.split(/\s+/);
      out.push({ n: +p[0], par: +p[1], max: +p[2] || MAX_COUPS, limit: +p[2] > 0, diff: +p[3], rules: parseRules(p[4]), v: p.slice(5).map(parseVersion) });
    }
  }
  out.sort((x, y) => x.n - y.n);
  return out;
}

/* Parties « départ arrivée objectif » (Course, Duel, défis du jour). */
export function parsePairs(text) {
  const out = [];
  for (const line of String(text).split('\n')) {
    const l = line.trim();
    if (!l || l[0] === '#') continue;
    const p = l.split(/\s+/);
    out.push({ a: p[0], b: p[1], par: +p[2] });
  }
  return out;
}

/* Position de l'unique lettre qui change de a à b ; -1 sinon (longueurs différentes, 0 ou plusieurs lettres). */
export function diff(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return -1;
  let at = -1;
  for (let i = 0; i < a.length; i++) {
    if (a.charCodeAt(i) !== b.charCodeAt(i)) { if (at >= 0) return -1; at = i; }
  }
  return at;
}

/* Rejoue un journal de partie : « DEPART MOT MOT < MOT … » (« < » = annuler le dernier mot).
   opts : { lock: position verrouillée (-1 : aucune), via: mot imposé (avant l'arrivée), noundo: annulation interdite, end: arrivée attendue }.
   Chaque mot validé compte pour un coup (moves), même annulé ensuite ; path = longueur du chemin final.
   Renvoie { ok, start, end, moves, undos, path, chain } ou { ok:false, err, at }. */
export function replay(dict, log, opts) {
  const o = opts || {}, lock = Number.isInteger(o.lock) ? o.lock : -1;
  const t = Array.isArray(log) ? log : String(log || '').trim().split(/\s+/);
  if (t.length < 2 || t.length > 2 * MAX_COUPS + 2) return { ok: false, err: 'longueur', at: -1 };
  const start = t[0];
  if (typeof start !== 'string' || start.length < MIN || start.length > MAX || !/^[A-Z]+$/.test(start) || !dict.has(start)) return { ok: false, err: 'depart', at: 0 };
  const chain = [start];
  let moves = 0, undos = 0;
  for (let i = 1; i < t.length; i++) {
    const w = t[i];
    if (w === UNDO) {
      if (o.noundo) return { ok: false, err: 'annuler', at: i };
      if (chain.length < 2 || i === t.length - 1) return { ok: false, err: 'annuler', at: i };
      chain.pop(); undos++;
      continue;
    }
    if (typeof w !== 'string' || w.length !== start.length || !/^[A-Z]+$/.test(w)) return { ok: false, err: 'mot', at: i };
    if (!dict.has(w)) return { ok: false, err: 'inconnu', at: i };
    if (chain.indexOf(w) >= 0) return { ok: false, err: 'repete', at: i };
    const pos = diff(chain[chain.length - 1], w);
    if (pos < 0) return { ok: false, err: 'lettre', at: i };
    if (pos === lock) return { ok: false, err: 'verrou', at: i };
    if (o.end && w === o.end && o.via && chain.indexOf(o.via) < 0) return { ok: false, err: 'passage', at: i };
    chain.push(w);
    if (++moves > MAX_COUPS) return { ok: false, err: 'longueur', at: i };
  }
  const end = chain[chain.length - 1];
  if (t.indexOf(end) !== t.length - 1) return { ok: false, err: 'apres', at: t.indexOf(end) };   // la partie s'arrête à l'arrivée
  if (o.end && end !== o.end) return { ok: false, err: 'arrivee', at: t.length - 1 };
  if (o.via && chain.indexOf(o.via) < 0) return { ok: false, err: 'passage', at: t.length - 1 };
  return { ok: true, start, end, moves, undos, path: chain.length - 1, chain };
}

/* Étoiles (chemin final) : objectif atteint ou battu = 3 ; jusqu'à 2 coups de plus = 2 ; au-delà = 1. Gemme : mieux que l'objectif. */
export function stars(path, par) { return path <= par ? 3 : path <= par + 2 ? 2 : 1; }
export function gem(path, par) { return path < par; }
/* Coups permis : ceux du niveau (0 dans le fichier = sans limite). */
export function maxMoves(level) { return level && level.limit ? level.max : MAX_COUPS; }

/* Médailles de temps (secondes de jeu) : or, argent, bronze ; 0 = aucune. */
export function medal(secs, par) {
  if (!(secs >= 0)) return 0;
  return secs <= 5 + 6 * par ? 3 : secs <= 10 + 10 * par ? 2 : secs <= 20 + 16 * par ? 1 : 0;
}
export function medalLimits(par) { return [5 + 6 * par, 10 + 10 * par, 20 + 16 * par]; }
/* Mots rares du chemin : ni le départ, ni l'arrivée, hors de la liste des mots courants. */
export function rareWords(chain, common) {
  let k = 0;
  for (let i = 1; i < chain.length - 1; i++) if (!common.has(chain[i])) k++;
  return k;
}

/* Version d'un niveau pour un joueur : tirée de sa graine (donnée par le serveur) et du nombre de solutions vues. */
export function mix(a, b, c) {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13) ^ (b | 0), 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 16) ^ (((c | 0) + 0x632be5ab) | 0), 0x27d4eb2f);
  h ^= h >>> 15;
  return h >>> 0;
}
export function version(level, seed, t) {   // t = solutions vues : chaque fois, la version suivante
  const k = level.v ? level.v.length : 1;
  return k > 1 ? (mix(seed, level.n, 0) + (t || 0)) % k : 0;
}
export function pick(level, seed, t) {
  const vi = version(level, seed, t), v = level.v[vi];
  return { n: level.n, a: v.a, b: v.b, par: level.par, max: maxMoves(level), limit: level.limit, diff: level.diff,
    rules: level.rules, k: level.rules.lock ? v.k : -1, w: level.rules.via ? v.w : '', o: level.rules.gold ? v.o : '', vi };
}
/* Index de la version (départ, arrivée) de ce niveau ; -1 si ce n'en est pas une. */
export function versionIndex(level, a, b) {
  for (let i = 0; i < level.v.length; i++) if (level.v[i].a === a && level.v[i].b === b) return i;
  return -1;
}
/* Versions qu'un joueur peut jouer : la sienne, puis une de plus à chaque solution vue. */
export function allowedVersions(level, seed, reveals) {
  const s = new Set(), k = level.v.length;
  for (let t = 0; t <= Math.min(reveals || 0, k - 1); t++) s.add(version(level, seed, t));
  return s;
}
/* Options de rejeu d'une version. */
export function replayOpts(level, vi) {
  const v = level.v[vi], r = level.rules;
  return { lock: r.lock ? v.k : -1, via: r.via ? v.w : '', noundo: r.noundo, end: v.b };
}

/* Jours comptés en temps universel depuis l'origine (2026-12-01). */
export const EPOCH = '2026-12-01';
export function ymd(d) { return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); }
export function dayNumber(date, epoch) {
  const e = (epoch || EPOCH).split('-').map(Number), d = date || new Date();
  return Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(e[0], e[1] - 1, e[2])) / 864e5);
}
export function dayKey(n, epoch) {
  const e = (epoch || EPOCH).split('-').map(Number);
  return ymd(new Date(Date.UTC(e[0], e[1] - 1, e[2]) + n * 864e5));
}
/* Semaine (lundi) pour les ligues : numéro de semaine depuis le lundi 30 novembre 2026. */
export function weekNumber(date) {
  const d = date || new Date();
  return Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(2026, 10, 30)) / (7 * 864e5));
}

/* Tirage pseudo-aléatoire reproductible (Course : la même suite pour une même graine, sur le téléphone et sur le serveur). */
export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/* Suite de parties d'une Course : 8 d'objectif 2, 12 d'objectif 3, puis des objectifs 4 ; mélangées par la graine. */
export function courseSet(pool, seed, count) {
  const r = rng(seed), by = { 2: [], 3: [], 4: [] };
  pool.forEach((p, i) => { if (by[p.par]) by[p.par].push(i); });
  for (const k of Object.keys(by)) {
    const a = by[k];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const x = a[i]; a[i] = a[j]; a[j] = x; }
  }
  const out = [], plan = [[2, 8], [3, 12], [4, 1000]];
  for (const [par, n] of plan) for (let i = 0; i < n && out.length < (count || 60) && i < by[par].length; i++) out.push(by[par][i]);
  return out;
}

/* Graphe des mots d'une longueur : deux mots sont voisins s'ils ne diffèrent que d'une lettre. */
export class Graph {
  constructor(words, L) {
    this.L = L;
    this.buckets = new Map();
    for (const w of words) {
      if (w.length !== L) continue;
      for (let i = 0; i < L; i++) {
        const k = w.slice(0, i) + '_' + w.slice(i + 1), b = this.buckets.get(k);
        if (b) b.push(w); else this.buckets.set(k, [w]);
      }
    }
  }
  neighbors(w, lock) {
    const out = [];
    for (let i = 0; i < w.length; i++) {
      if (i === lock) continue;
      const b = this.buckets.get(w.slice(0, i) + '_' + w.slice(i + 1));
      if (b) for (const x of b) if (x !== w) out.push(x);
    }
    return out;
  }
  /* Plus court chemin de a à b (a peut être hors du graphe) en évitant les mots de « avoid » ; lock = case verrouillée. */
  path(a, b, avoid, lock) {
    if (a === b) return [a];
    const prev = new Map([[a, null]]), q = [a];
    for (let h = 0; h < q.length; h++) {
      const w = q[h];
      for (const v of this.neighbors(w, lock === undefined ? -1 : lock)) {
        if (prev.has(v) || (avoid && avoid.has(v) && v !== b)) continue;
        prev.set(v, w);
        if (v === b) {
          const out = [v];
          let c = w;
          while (c !== null) { out.unshift(c); c = prev.get(c); }
          return out;
        }
        q.push(v);
      }
    }
    return null;
  }
}

/* Chemin le plus court from → W → b sans repasser par un mot : deux chemins disjoints depuis W (l'un vers from,
   l'autre vers b), de longueur totale minimale (flot de coût minimal à 2 unités, sommets dédoublés). */
export function viaPath(G, from, W, b, avoid, lock) {
  const lk = lock === undefined ? -1 : lock, id = new Map(), words = [];
  const add = w => { if (!id.has(w)) { id.set(w, words.length); words.push(w); } };
  add(W); add(from); add(b);
  for (let h = 0; h < words.length; h++) {   // mots atteignables depuis W, hors mots déjà écrits
    for (const v of G.neighbors(words[h], lk)) if (!id.has(v) && !(avoid && avoid.has(v))) add(v);
  }
  const n = 2 * words.length + 1, T = n - 1, to = [], cap = [], cost = [], head = new Int32Array(n).fill(-1), next = [];
  const arc = (u, v, c, w) => {
    to.push(v); cap.push(c); cost.push(w); next.push(head[u]); head[u] = to.length - 1;
    to.push(u); cap.push(0); cost.push(-w); next.push(head[v]); head[v] = to.length - 1;
  };
  for (let i = 0; i < words.length; i++) arc(2 * i, 2 * i + 1, i === 0 ? 2 : 1, 0);
  for (let i = 0; i < words.length; i++) {
    for (const v of G.neighbors(words[i], lk)) { const j = id.get(v); if (j !== undefined) arc(2 * i + 1, 2 * j, 1, 1); }
  }
  arc(2 * id.get(from) + 1, T, 1, 0);
  arc(2 * id.get(b) + 1, T, 1, 0);
  const S = 0;
  for (let f = 0; f < 2; f++) {
    const dist = new Float64Array(n).fill(Infinity), pe = new Int32Array(n).fill(-1), inq = new Uint8Array(n), q = [S];
    dist[S] = 0;
    for (let h = 0; h < q.length; h++) {
      const u = q[h]; inq[u] = 0;
      for (let e = head[u]; e >= 0; e = next[e]) {
        if (cap[e] > 0 && dist[u] + cost[e] < dist[to[e]]) {
          dist[to[e]] = dist[u] + cost[e]; pe[to[e]] = e;
          if (!inq[to[e]]) { inq[to[e]] = 1; q.push(to[e]); }
        }
      }
    }
    if (dist[T] === Infinity) return null;
    for (let v = T; v !== S;) { const e = pe[v]; cap[e]--; cap[e ^ 1]++; v = to[e ^ 1]; }
  }
  // deux chemins depuis W : on suit les arcs utilisés
  const walk = () => {
    const out = [W];
    let u = 1;   // W (sortie)
    for (;;) {
      let moved = false;
      for (let e = head[u]; e >= 0; e = next[e]) {
        if (!(e & 1) && cap[e] === 0 && cost[e] === 1) {   // arc mot → mot utilisé par le flot
          cap[e] = 1;   // marqué comme suivi
          const vin = to[e], wi = vin >> 1;
          out.push(words[wi]);
          if (words[wi] === from || words[wi] === b) return out;
          u = vin + 1;
          moved = true;
          break;
        }
      }
      if (!moved) return null;
    }
  };
  const p1 = walk(), p2 = walk();
  if (!p1 || !p2) return null;
  const toFrom = p1[p1.length - 1] === from ? p1 : p2, toB = toFrom === p1 ? p2 : p1;
  return toFrom.slice().reverse().concat(toB.slice(1));
}

/* Plus court chemin qui respecte les règles d'une partie : case verrouillée, mot imposé (traversé avant l'arrivée). */
export function solve(graphs, from, g, avoid) {
  const lock = g.k >= 0 ? g.k : -1, used = new Set(avoid || []);
  used.delete(from);
  for (const G of graphs) {
    if (g.w && !used.has(g.w) && from !== g.w) {
      const p = viaPath(G, from, g.w, g.b, used, lock);
      if (p) return p;
      continue;
    }
    const p = G.path(from, g.b, used, lock);
    if (p) return p;
  }
  return null;
}

/* Pseudo : normalisé pour comparer aux mots interdits (accents, chiffres lus comme des lettres, lettres répétées). */
export function foldPseudo(s) {
  const map = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', '$': 's', '€': 'e' };
  let x = String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  x = x.replace(/[0134578@$€]/g, c => map[c] || c).replace(/[^a-z]/g, '');
  return x.replace(/(.)\1+/g, '$1');
}

/* ---------- boutique et plafonds : les mêmes chiffres pour l'appli et pour le serveur, qui vérifie chaque sauvegarde ---------- */
export const CAPS = { hints: 15, plus: 9, lives: 5, bonbons: 10000000 };
export const PRICES = { hint: 25, plus: 35, life: 20, lives: 60 };
export const SKINS = { bonbons: 0, ardoise: 300, jardin: 300, nuit: 400, or: -1 };   // -1 : thème réservé à Liloword+
const STAT_KEYS = ['words', 'hints', 'boosts', 'secs', 'wins', 'fails', 'dailies', 'gems', 'golds', 'rare', 'medals', 'courseBest', 'courses', 'duels',
  'duelsWon', 'zen', 'reveals', 'chests', 'combos', 'bought'];
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const intOr = (x, lo, hi, d) => Number.isInteger(x) && x >= lo && x <= hi ? x : d;
/* Sauvegarde envoyée par l'appli (bonus, bonbons, thèmes, réglages) : on garde ce qui est possible, on corrige le reste.
   « bad » liste les valeurs impossibles sans modifier l'appli (plus d'indices que le plafond, thème jamais acheté…). */
export function cleanSave(d, plus, now) {
  const out = {}, bad = [];
  if (!isObj(d)) return { save: out, bad: ['format'] };
  const num = (k, hi) => {
    if (d[k] === undefined) return;
    const v = typeof d[k] === 'number' && Number.isFinite(d[k]) ? Math.round(d[k]) : NaN;
    if (!(v >= 0 && v <= hi)) bad.push(k);
    out[k] = v >= 0 ? Math.min(hi, v) : 0;
  };
  num('hints', CAPS.hints); num('plus', CAPS.plus); num('bonbons', CAPS.bonbons);
  num('combo', 100000); num('bestCombo', 100000); num('bestStreak', 100000);
  if (typeof d.invAt === 'number' && d.invAt > 0) out.invAt = Math.min(Math.round(d.invAt), now + 864e5);
  if (d.lives !== undefined) {
    const n = isObj(d.lives) ? d.lives.n : NaN;
    if (!(typeof n === 'number' && n >= 0 && n <= CAPS.lives)) bad.push('lives');
    out.lives = { n: Math.min(CAPS.lives, Math.max(0, Math.floor(Number(n)) || 0)), at: isObj(d.lives) && Number.isFinite(d.lives.at) ? Math.min(d.lives.at, now + 864e5) : 0 };
  }
  if (isObj(d.streak)) out.streak = { n: intOr(d.streak.n, 0, 100000, 0), last: intOr(d.streak.last, -100000, 100000, 0) };
  if (isObj(d.chests)) { out.chests = {}; for (const k of Object.keys(d.chests).slice(0, 200)) if (/^\d{2,4}$/.test(k) && +k % 10 === 0 && +k <= 1000) out.chests[k] = 1; }
  if (isObj(d.days)) {
    out.days = {};
    for (const k of Object.keys(d.days).sort().slice(-120)) {
      const x = d.days[k];
      if (!/^\d{4}-\d\d-\d\d$/.test(k) || !isObj(x)) continue;
      const y = {};
      if (x.m !== undefined) { const m = intOr(x.m, 1, MAX_COUPS, 0); if (!m) continue; y.m = m; }
      if (x.s !== undefined) y.s = intOr(x.s, 0, 3, 0);
      if (typeof x.p === 'number' && x.p >= 0) y.p = Math.min(Math.round(x.p), 7 * 86400);
      if (typeof x.c === 'string') y.c = x.c.slice(0, 1200);
      if (x.gave === true) y.gave = true;
      out.days[k] = y;
    }
  }
  if (isObj(d.stats)) { out.stats = {}; for (const k of STAT_KEYS) if (typeof d.stats[k] === 'number' && d.stats[k] >= 0) out.stats[k] = Math.min(1e9, Math.round(d.stats[k])); }
  if (isObj(d.badges)) { out.badges = {}; for (const k of Object.keys(d.badges).slice(0, 100)) if (/^[a-z0-9]{1,12}$/.test(k) && Number.isFinite(d.badges[k])) out.badges[k] = d.badges[k]; }
  if (isObj(d.owned)) {
    out.owned = {};
    for (const k of Object.keys(d.owned)) { if (SKINS[k] > 0) out.owned[k] = 1; else bad.push('owned:' + k.slice(0, 16)); }
  }
  if (isObj(d.seen) && JSON.stringify(d.seen).length <= 4000) out.seen = d.seen;
  if (isObj(d.settings)) {
    const s = d.settings.skin;
    const ok = s === 'bonbons' || (SKINS[s] === -1 && plus) || (SKINS[s] > 0 && out.owned && out.owned[s]);
    if (SKINS[s] > 0 && !ok) bad.push('skin');
    out.settings = { skin: ok ? s : 'bonbons' };
  }
  if (isObj(d.md)) {
    out.md = {};
    for (const k of Object.keys(d.md).slice(0, 1000)) {
      const m = d.md[k];
      if (/^\d{1,4}$/.test(k) && +k >= 1 && +k <= 1000 && Array.isArray(m)) out.md[k] = [intOr(m[0], 0, 3, 0), m[1] ? 1 : 0];
    }
  }
  return { save: out, bad };
}
