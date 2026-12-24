/* Liloword · économie du jeu : vies, indices, rallonges, bonbons (la monnaie), coffres, combos, calendrier du défi du jour,
   boutique, médailles, badges et Liloword+. Le surplus n'est jamais perdu : il devient des bonbons. */
import { app, plural, toast, sound } from './util.js';
import { state, persist, levelsDone, totalStars, gemsCount, medalsCount } from './store.js';
import { N, clock, track } from './net.js';
import { LW } from './data.js';

/* plafonds et prix : ceux du moteur partagé, que le serveur utilise aussi pour vérifier chaque sauvegarde */
export const LMAX = LW.CAPS.lives, REGEN = 20 * 60000, HMAX = LW.CAPS.hints, PMAX = LW.CAPS.plus, PLUS = 3;
export const plusActive = () => !!N.plus;   // Liloword+ : vies illimitées, pas de publicité, thèmes offerts

/* ---------- vies : calculées sans rien enregistrer ; l'heure du serveur corrige tout ---------- */
export function lives() {
  if (plusActive()) return { n: LMAX, at: 0 };
  const L = state.lives, now = clock();
  let n = Math.min(LMAX, L.n);
  if (n < LMAX && now > L.at) n = Math.min(LMAX, n + Math.floor((now - L.at) / REGEN));
  return { n, at: L.at };
}
export function nextLifeMs() {
  const L = lives();
  return L.n >= LMAX ? 0 : Math.max(0, state.lives.at + REGEN * (L.n - state.lives.n + 1) - clock());
}
export function fullLivesAt() { const L = lives(); return L.n >= LMAX ? 0 : clock() + nextLifeMs() + (LMAX - L.n - 1) * REGEN; }
export function settleLives() {
  const L = state.lives, now = clock();
  if (L.n >= LMAX) { L.n = LMAX; return L; }
  if (now > L.at) {
    const k = Math.floor((now - L.at) / REGEN);
    if (k > 0) { L.n = Math.min(LMAX, L.n + k); L.at = L.n >= LMAX ? now : L.at + k * REGEN; }
  }
  return L;
}
export function touchInv() { state.invAt = Date.now(); persist(true); }
export function loseLife() {
  state.combo = 0;
  if (plusActive()) { touchInv(); return; }
  const L = settleLives();
  if (L.n >= LMAX) L.at = clock();
  L.n = Math.max(0, L.n - 1);
  touchInv();
  if (app.livesChanged) app.livesChanged();
}

/* ---------- cadeaux : indices, rallonges, vies, bonbons ; au-delà du plafond, des bonbons ---------- */
const SURPLUS = { hint: 5, plus: 8, lives: 5 };
export function give(list) {
  const lost = [];
  for (const g of list) {
    if (g.k === 'hint') { const room = HMAX - state.hints, k = Math.min(room, g.n); state.hints += k; if (g.n > k) lost.push({ k: 'hint', n: g.n - k }); }
    else if (g.k === 'plus') { const room = PMAX - state.plus, k = Math.min(room, g.n); state.plus += k; if (g.n > k) lost.push({ k: 'plus', n: g.n - k }); }
    else if (g.k === 'lives') { if (lives().n >= LMAX) lost.push({ k: 'lives', n: 1 }); state.lives = { n: LMAX, at: clock() }; }
    else if (g.k === 'life') { const L = settleLives(); if (L.n >= LMAX) lost.push({ k: 'lives', n: 1 }); else L.n = Math.min(LMAX, L.n + g.n); }
    else if (g.k === 'bonbons') state.bonbons += g.n;
  }
  let extra = 0;
  for (const x of lost) extra += SURPLUS[x.k] * x.n;
  if (extra) state.bonbons += extra;
  state.invAt = Date.now();
  return { extra, lost };
}
export function giftTxt(list) {
  return list.map(g => g.k === 'hint' ? '+' + plural(g.n, 'indice', 'indices') : g.k === 'plus' ? '+' + plural(g.n, 'rallonge', 'rallonges')
    : g.k === 'bonbons' ? '+' + plural(g.n, 'bonbon', 'bonbons') : g.k === 'life' ? '+' + plural(g.n, 'vie', 'vies') : 'vies pleines').join(', ');
}
export function surplusTxt(r) {
  if (!r.extra) return '';
  const what = r.lost.map(x => x.k === 'hint' ? 'indices' : x.k === 'plus' ? 'rallonges' : 'vies').filter((v, i, a) => a.indexOf(v) === i).join(' et ');
  return `${what.charAt(0).toUpperCase() + what.slice(1)} au maximum : +${r.extra} bonbons à la place.`;
}

/* coffre tous les 10 niveaux ; grand coffre (boss) à la fin de chaque monde */
export function chestGift(n) {
  if (n % 50 === 0) return [{ k: 'hint', n: 2 }, { k: 'plus', n: 1 }, { k: 'lives' }, { k: 'bonbons', n: 40 + 2 * Math.floor(n / 50) }];
  return (n / 10) % 2 ? [{ k: 'hint', n: 1 }, { k: 'bonbons', n: 10 }] : [{ k: 'plus', n: 1 }, { k: 'bonbons', n: 10 }];
}
/* combo : niveaux gagnés d'affilée en 3 étoiles (nouveaux, ou anciens améliorés jusqu'à 3 étoiles) */
export function comboGift(c) {
  if (c === 3) return [{ k: 'hint', n: 1 }];
  if (c === 5) return [{ k: 'plus', n: 1 }];
  if (c === 10) return [{ k: 'hint', n: 1 }, { k: 'lives' }];
  if (c > 10 && c % 5 === 0) return [{ k: 'hint', n: 1 }, { k: 'bonbons', n: 15 }];
  return null;
}
export function nextCombo(c) { let k = c + 1; while (!comboGift(k)) k++; return k; }
/* calendrier du défi du jour : 7 cases, la 7e est la plus grosse ; il recommence ensuite */
export const DAILY_GIFTS = [[{ k: 'bonbons', n: 10 }], [{ k: 'hint', n: 1 }], [{ k: 'bonbons', n: 20 }], [{ k: 'plus', n: 1 }],
  [{ k: 'hint', n: 1 }, { k: 'bonbons', n: 20 }], [{ k: 'life', n: 2 }, { k: 'bonbons', n: 30 }], [{ k: 'hint', n: 2 }, { k: 'plus', n: 1 }, { k: 'lives' }, { k: 'bonbons', n: 50 }]];
export function dailyGift(n, double) {
  const g = DAILY_GIFTS[(Math.max(1, n) - 1) % 7].map(x => Object.assign({}, x));
  if (double) g.forEach(x => { if (x.n) x.n *= 2; });
  return g;
}

/* ---------- bonbons gagnés en jouant ---------- */
export function levelReward(o) {   // o : { fresh, stars, gem, rare, gold, medal, oldMedal }
  const parts = [];
  if (o.fresh) parts.push(['étoiles', o.stars]);
  if (o.gem && o.newGem) parts.push(['gemme', 5]);
  if (o.rare) parts.push([o.rare > 1 ? 'mots rares' : 'mot rare', Math.min(2, o.rare)]);
  if (o.gold) parts.push(['mot doré', 5]);
  if (o.medal > (o.oldMedal || 0)) parts.push([['', 'bronze', 'argent', 'or'][o.medal], o.medal]);
  return parts;
}

/* ---------- boutique ---------- */
export const SHOP = [
  { id: 'hint', label: 'Un indice', price: LW.PRICES.hint, icon: 'i-bulb', can: () => state.hints < HMAX, buy: () => { state.hints++; } },
  { id: 'plus', label: 'Une rallonge (+3 coups)', price: LW.PRICES.plus, icon: 'i-plus3', can: () => state.plus < PMAX, buy: () => { state.plus++; } },
  { id: 'life', label: 'Une vie', price: LW.PRICES.life, icon: 'i-heart', can: () => lives().n < LMAX, buy: () => { const L = settleLives(); L.n = Math.min(LMAX, L.n + 1); } },
  { id: 'lives', label: 'Toutes les vies', price: LW.PRICES.lives, icon: 'i-heart', can: () => lives().n < LMAX - 1, buy: () => { state.lives = { n: LMAX, at: clock() }; } }
];
export const SKINS = [
  { id: 'bonbons', name: 'Bonbons', price: 0, desc: 'Le ciel bleu et les bonbons de toujours.' },
  { id: 'ardoise', name: 'Ardoise', price: LW.SKINS.ardoise, desc: 'Un tableau noir et des lettres à la craie de couleur.' },
  { id: 'jardin', name: 'Jardin', price: LW.SKINS.jardin, desc: 'Une prairie verte, des lettres comme des fleurs.' },
  { id: 'nuit', name: 'Nuit étoilée', price: LW.SKINS.nuit, desc: 'Un ciel de nuit, des bonbons qui brillent.' },
  { id: 'or', name: 'Or', price: 0, plus: true, desc: 'Réservé à Liloword+ : des bonbons dorés.' }
];
export function owns(id) { return id === 'bonbons' || !!state.owned[id] || (plusActive() && SKINS.find(s => s.id === id)); }
export function buy(item) {
  if (state.bonbons < item.price) { toast('Pas assez de bonbons : joue encore un peu !', 'bad'); return false; }
  if (item.can && !item.can()) { toast('Tu en as déjà le maximum.', 'bad'); return false; }
  state.bonbons -= item.price;
  if (item.buy) item.buy(); else state.owned[item.id] = 1;
  state.stats.bought++;
  touchInv();
  sound('coin');
  track('shop', item.price, { id: item.id });
  return true;
}

/* ---------- badges ---------- */
export const BADGES = [
  { id: 'n10', label: '10 niveaux', test: () => levelsDone() >= 10 },
  { id: 'n100', label: '100 niveaux', test: () => levelsDone() >= 100 },
  { id: 'n250', label: '250 niveaux', test: () => levelsDone() >= 250 },
  { id: 'n500', label: '500 niveaux', test: () => levelsDone() >= 500 },
  { id: 'n1000', label: '1 000 niveaux', test: () => levelsDone() >= 1000 },
  { id: 's300', label: '300 étoiles', test: () => totalStars() >= 300 },
  { id: 's1500', label: '1 500 étoiles', test: () => totalStars() >= 1500 },
  { id: 'gem1', label: 'Première gemme', test: () => gemsCount() >= 1 },
  { id: 'gem25', label: '25 gemmes', test: () => gemsCount() >= 25 },
  { id: 'or10', label: '10 médailles d’or', test: () => medalsCount(3) >= 10 },
  { id: 'or100', label: '100 médailles d’or', test: () => medalsCount(3) >= 100 },
  { id: 'c10', label: 'Combo ×10', test: () => state.bestCombo >= 10 },
  { id: 'c25', label: 'Combo ×25', test: () => state.bestCombo >= 25 },
  { id: 'cb50', label: '50 cadeaux de combo', test: () => state.stats.combos >= 50 },
  { id: 'j7', label: '7 jours de série', test: () => state.bestStreak >= 7 },
  { id: 'j30', label: '30 jours de série', test: () => state.bestStreak >= 30 },
  { id: 'jd50', label: '50 défis du jour', test: () => state.stats.dailies >= 50 },
  { id: 'rare', label: '25 mots rares', test: () => state.stats.rare >= 25 },
  { id: 'dore', label: '10 mots dorés', test: () => state.stats.golds >= 10 },
  { id: 'boss', label: 'Premier boss', test: () => !!state.lv[50] },
  { id: 'course', label: 'Course : 300 points', test: () => state.stats.courseBest >= 300 },
  { id: 'duel', label: 'Premier duel gagné', test: () => state.stats.duelsWon >= 1 },
  { id: 'zen', label: '50 parties zen', test: () => state.stats.zen >= 50 },
  { id: 'rapide', label: 'Meilleur temps sous 10 s', test: () => Object.keys(state.lv).some(k => state.lv[k].t && state.lv[k].t < 10) }
];
/* nouveaux badges gagnés (à afficher) */
export function checkBadges() {
  const got = [];
  for (const b of BADGES) if (!state.badges[b.id] && b.test()) { state.badges[b.id] = Date.now(); got.push(b); }
  return got;
}
