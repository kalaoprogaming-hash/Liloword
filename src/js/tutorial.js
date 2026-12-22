/* Liloword · prise en main : tutoriel guidé (un doigt montre la case, la lettre, puis Valider) et mécaniques présentées
   une par une, chacune avec une petite carte, au moment où elles arrivent. */
import { app, $, el, icon, openModal, closeModal, tiles, plural, duree } from './util.js';
import { state, persist } from './store.js';
import { track } from './net.js';
import { G, renderGame } from './game.js';

/* ---------- tutoriel du niveau 1 : VOIR → SOIR → SOIN ---------- */
const STEPS = [
  { at: () => '#g-current [data-pos="0"]', text: 'Touche le V : c’est la lettre à changer.', wait: ['cell', 0] },
  { at: () => '#g-kbd [data-k="S"]', text: 'Tape la nouvelle lettre : S.', wait: ['key', 'S'] },
  { at: () => '#key-ok', text: 'Valide : SOIR est un vrai mot.', wait: ['ok', 'SOIR'] },
  { at: () => '#g-current [data-pos="3"]', text: 'Bravo ! À toi : change une lettre pour arriver à SOIN (en vert).', wait: ['ok', 'SOIN'], free: true }
];
let step = -1, finger = null, bubble = null;
function clear() { if (finger) finger.remove(); if (bubble) bubble.remove(); finger = bubble = null; }
function place() {
  clear();
  if (step < 0 || step >= STEPS.length || !G || G.mode !== 'niveau' || G.n !== 1) return;
  const s = STEPS[step], t = $(s.at());
  if (!t) return;
  const r = t.getBoundingClientRect();
  finger = el('div', { class: 'finger', 'aria-hidden': 'true' }, icon('i-finger'));
  finger.style.left = (r.left + r.width / 2) + 'px';
  finger.style.top = (r.top + r.height * 0.6) + 'px';
  bubble = el('div', { class: 'tuto-bubble', role: 'status' }, el('p', null, s.text), el('button', { type: 'button', class: 'link soft', id: 'tuto-skip' }, 'Passer le tutoriel'));
  const above = r.top > window.innerHeight / 2;
  bubble.style.top = (above ? Math.max(70, r.top - 120) : r.bottom + 30) + 'px';
  document.body.append(finger, bubble);
  $('#tuto-skip').addEventListener('click', () => { step = -1; clear(); state.seen.tuto = 2; persist(false); track('tuto', 0, { step: 'passé' }); });
}
export function startTuto() {
  if (state.seen.tuto >= 2 || !G || G.n !== 1 || G.moves) return;
  step = 0;
  track('tuto', 0, { step: 'début' });
  setTimeout(place, 400);
}
/* appelé par la partie : case touchée, lettre tapée, mot validé */
app.tuto = (what, v) => {
  if (step < 0) return;
  const s = STEPS[step];
  if (s.wait[0] === what && s.wait[1] === v) {
    step++;
    if (step >= STEPS.length) { step = -1; clear(); state.seen.tuto = 2; persist(false); track('tuto', 1, { step: 'fini' }); return; }
    setTimeout(place, what === 'ok' ? 500 : 80);
  } else if (what === 'ok' && !s.free) { setTimeout(place, 400); }
};
app.replayTuto = () => { state.seen.tuto = 0; state.seen.cards = {}; persist(false); closeModal(); app.startLevel && app.startLevel(1, true); };
addEventListener('resize', () => { if (step >= 0) place(); });

/* ---------- cartes : une mécanique à la fois ---------- */
const CARDS = {
  indice: { title: 'L’ampoule', icon: 'i-bulb', body: 'Bloqué ? L’ampoule montre la lettre à changer ; touche-la encore pour voir la nouvelle lettre. Tu as quelques indices pour commencer.' },
  annuler: { title: 'Annuler', icon: 'i-undo', body: 'La flèche reprend le dernier mot. Un mot annulé ne coûte pas d’étoile.' },
  coups: { title: 'Coups permis et vies', icon: 'i-heart', body: 'À partir de maintenant, chaque niveau a des coups permis (affichés en bas). Chaque mot validé compte, même annulé. S’ils sont tous joués, tu perds une vie : tu en as 5, et une revient toutes les 20 minutes.' },
  chrono: { title: 'Le chrono et les médailles', icon: 'i-clock', body: 'Le temps de résolution s’affiche. Rapide ? Médaille de bronze, d’argent ou d’or, et des bonbons en plus.' },
  rallonge: { title: 'Rallonges et coffres', icon: 'i-plus3', body: 'Plus de coups ? Une rallonge en donne 3 de plus et te rend ta vie. Un coffre t’attend tous les 10 niveaux.' },
  bonbons: { title: 'Les bonbons', icon: 'i-coin', body: 'Étoiles, gemmes (mieux que l’objectif), mots rares, médailles : tout rapporte des bonbons, à dépenser à la boutique.' },
  difficulte: { title: 'Chaque niveau, un peu plus dur', icon: 'i-chart', body: 'La difficulté de chaque niveau est affichée : elle monte à chaque niveau, sans jamais redescendre.' },
  or: { title: 'Le mot doré', icon: 'i-coin', body: 'Facultatif : passe par le mot doré pour gagner 5 bonbons de plus. Il est sur un des chemins les plus courts.' },
  boss: { title: 'Le boss du monde', icon: 'i-crown', body: 'Le dernier niveau du monde est un boss : le plus dur du monde, avec le grand coffre à la clé.' },
  verrou: { title: 'La case verrouillée', icon: 'i-lock', body: 'Un cadenas bloque une case : sa lettre ne change jamais. Trouve un chemin sans elle.' },
  passage: { title: 'Le mot imposé', icon: 'i-via', body: 'Il faut traverser le mot imposé avant d’arriver. L’arrivée est refusée tant que tu n’y es pas passé.' },
  sans: { title: 'Sans annulation', icon: 'i-noundo', body: 'Dans ces niveaux, la flèche d’annulation disparaît : chaque mot validé est définitif. Réfléchis avant de valider.' },
  chronoRegle: { title: 'Le niveau chronométré', icon: 'i-timer', body: 'Un compte à rebours : arrive avant la fin, sinon tu perds une vie. Une rallonge donne 30 secondes de plus.' },
  combo: { title: 'Combo !', icon: 'i-flame', body: 'Deux niveaux d’affilée en 3 étoiles : c’est un combo. À ×3, ×5 et ×10, un cadeau. Améliorer un ancien niveau jusqu’à 3 étoiles compte aussi.' },
  jour: { title: 'Le défi du jour', icon: 'i-cal', body: 'La même échelle pour tout le monde, donnée par le serveur le jour même. Ni vie ni limite de coups. Un cadeau chaque jour, le plus gros le 7e : regarde le calendrier sur l’accueil.' },
  zen: { title: 'Mode Zen', icon: 'i-zen', body: 'Ni vies, ni coups permis, ni chrono qui presse : des échelles à la suite, juste pour le plaisir. Les indices y sont gratuits.' },
  course: { title: 'La Course', icon: 'i-bolt', body: '3 minutes pour réussir le plus d’échelles possible, de plus en plus longues. « Passer » saute une échelle. Ton meilleur score du jour va au classement.' }
};
export function card(id, then) {
  const c = CARDS[id];
  state.seen.cards = state.seen.cards || {};
  if (!c || state.seen.cards[id]) { if (then) then(); return false; }
  state.seen.cards[id] = 1;
  persist(false);
  openModal(sh => {
    sh.append(el('div', { class: 'card-ic', 'aria-hidden': 'true' }, icon(c.icon)));
    sh.append(el('h2', { id: 'm-title' }, 'Nouveau : ' + c.title.charAt(0).toLowerCase() + c.title.slice(1)));
    sh.append(el('p', null, c.body));
    sh.append(el('div', { class: 'actions' }, el('button', { type: 'button', class: 'btn go', autofocus: true, onclick: () => { closeModal(); if (then) then(); } }, 'Compris')));
  }, { cls: 'intro', onClose: null });
  return true;
}
/* au début d'une partie : la carte de la mécanique qui arrive (une seule à la fois) */
app.intro = g => {
  if (g.mode !== 'niveau') return;
  const n = g.n, queue = [];
  if (n === 1) { startTuto(); return; }
  if (n === 2) queue.push('indice');
  if (n === 3) queue.push('annuler');
  if (n === 4) queue.push('difficulte');
  if (n >= 5) queue.push('coups');
  if (n >= 6) queue.push('chrono');
  if (n >= 8) queue.push('bonbons');
  if (n >= 10) queue.push('rallonge');
  if (g.o) queue.push('or');
  if (g.boss) queue.push('boss');
  if (g.k >= 0) queue.push('verrou');
  if (g.w) queue.push('passage');
  if (g.noundo) queue.push('sans');
  if (g.chrono) queue.push('chronoRegle');
  for (const id of queue) if (!(state.seen.cards || {})[id]) { setTimeout(() => { if (G === g) { if (G.run) { G.act += Date.now() - G.run; G.run = 0; } card(id, () => { if (app.clockRun) app.clockRun(); }); } }, 300); break; }
};
app.introMode = mode => { setTimeout(() => card(mode, () => app.clockRun && app.clockRun()), 300); };
app.introCombo = () => card('combo');
/* aperçu des règles d'un niveau avant de jouer (depuis la carte) */
export function levelInfo(lv, p) {
  const r = lv.rules, ul = el('ul', { class: 'rule-list' });
  ul.append(el('li', null, icon('i-chart'), 'Difficulté ' + lv.diff + ' · objectif ' + plural(lv.par, 'coup', 'coups') + (lv.limit ? ' · ' + lv.max + ' coups permis' : ' · coups illimités')));
  if (r.boss) ul.append(el('li', null, icon('i-crown'), 'Boss du monde'));
  if (r.lock) ul.append(el('li', null, icon('i-lock'), 'Case verrouillée'));
  if (r.via) ul.append(el('li', null, icon('i-via'), 'Mot imposé : ', tiles(p.w, 'small')));
  if (r.noundo) ul.append(el('li', null, icon('i-noundo'), 'Sans annulation'));
  if (r.chrono) ul.append(el('li', null, icon('i-timer'), 'Chrono : ' + duree(r.chrono)));
  if (r.gold) ul.append(el('li', null, icon('i-coin'), 'Mot doré à trouver (bonus)'));
  return ul;
}
void renderGame;
