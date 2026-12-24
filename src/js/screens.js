/* Liloword · écrans : accueil (calendrier, modes), carte des mondes, classements et ligue, compte, profil et badges,
   boutique, réglages, duels ; et les fenêtres qui vont avec. */
import { app, $, $$, el, icon, star, kc, plural, duree, mmss, sound, toast, openModal, closeModal, setText, rankTxt, dateLabel, tiles, nf, isIOS, standalone, C } from './util.js';
import { state, persist, localOk, totalStars, levelsDone, gemsCount, medalsCount, applySettings, getId, setId, DEFAULT_SETTINGS, wipeLocal } from './store.js';
import { D, LW } from './data.js';
import { N, api, getJSON, sync, track, ensureGuest, loadAuth, authClient, hasSession, online, logoutOthers } from './net.js';
import * as E from './economy.js';
import { G, startLevel, startDaily, startZen, startCourse, startDuel, cachedDaily, fetchDaily, todayDay, livesLine, shareText, levelPair } from './game.js';

/* ================= accueil ================= */
const DEMOS = [['VOIR', 'SOIR', 'SOIN'], ['MAIN', 'PAIN', 'PAIX'], ['BRAS', 'GRAS', 'GRIS'], ['LOUP', 'LOUE', 'ROUE'], ['CHAT', 'CHAR', 'CHER']];
let demoI = 0, demoT = 0;
function renderDemo(anim) {
  const box = $('#demo-ladder');
  if (!box) return;
  const d = DEMOS[demoI % DEMOS.length];
  box.textContent = '';
  d.forEach((w, i) => {
    const pos = i ? LW.diff(d[i - 1], w) : -1, row = el('div', { class: 'demo-word' + (i === 2 ? ' t' : '') + (anim && i ? ' in' : '') });
    for (let k = 0; k < w.length; k++) row.append(el('span', { class: 'tile ' + kc(w[k]) + (k === pos ? ' u' : '') }, w[k]));
    box.append(row);
  });
}
export function nextLevel() {
  if (!D.levels) return 1;
  for (let n = 1; n <= D.levels.length; n++) if (!state.lv[n]) return n;
  return 0;
}
export const unlocked = n => n === 1 || !!state.lv[n] || !!state.lv[n - 1];
export function streakNow() { const s = state.streak; return s.last >= todayDay() - 1 ? s.n : 0; }
export function renderHome() {
  const cur = state.cur, n = nextLevel(), lv = D.levels && D.levels[(cur ? cur.n : n) - 1];
  setText($('#play-sub'), cur ? 'Reprendre le niveau ' + cur.n : n ? 'Niveau ' + n : 'Tous les niveaux sont finis !');
  renderLevelWidget(cur ? cur.n : n, lv);
  renderLastLevels();
  const hero = $('#home-hero');
  if (hero) hero.hidden = levelsDone() >= 3;
  const d = cachedDaily(), rec = d && state.days[d.key], sn = streakNow(), serie = sn > 0 ? ' · série de ' + plural(sn, 'jour', 'jours') : '';
  renderDailyDate(d);
  if (!d) { setText($('#daily-sub'), navigator.onLine ? 'Chargement du défi…' : 'Hors connexion : le défi arrive avec Internet'); setText($('#daily-r'), ''); }
  else if (rec && rec.m) { setText($('#daily-sub'), 'Réussi en ' + plural(rec.m, 'coup', 'coups') + ', objectif ' + d.par + serie); setText($('#daily-r'), 'fait'); }
  else { setText($('#daily-sub'), d.a + ' → ' + d.b + ', objectif ' + d.par + serie); setText($('#daily-r'), state.curDay && state.curDay.n === d.day ? 'en cours' : rec && rec.gave ? 'vu' : ''); }
  const st = $('#daily-r');
  if (st) st.className = 'badge-st' + (st.textContent === 'fait' ? ' ok' : st.textContent === 'en cours' ? ' wait' : '');
  renderCalendar(d && rec && rec.m);
  renderInv();
  const lr = $('#levels-r'); lr.textContent = ''; lr.append(star(true), ' ' + totalStars());
  setText($('#home-foot'), syncTxt());
  $('#acc-dot').hidden = !(N.session || getId());
  $('#ios-tip').hidden = !(isIOS() && !standalone() && levelsDone() >= 3 && !state.iosTip);
  const code = $('#code-tip');
  if (code) code.hidden = !(state.recovery && !state.recoveryNoted && levelsDone() >= 5 && !N.session);
  if (app.renderSeason) app.renderSeason($('#season'));
  renderDemo(false);
  clearInterval(demoT);
  demoT = setInterval(() => { if (app.current() === 'accueil' && !document.hidden) { demoI++; renderDemo(true); } }, 4200);
}
/* widget « niveau en cours » : le monde, son avancement en 5 tranches de 10 niveaux, les étoiles */
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
function renderLevelWidget(shown, lv) {
  const title = $('#w-lv-title');
  if (!title || !D.levels) return;
  const total = D.levels.length, num = shown || total, w = Math.min(WORLDS.length - 1, Math.floor((num - 1) / 50)), W = WORLDS[w];
  let doneW = 0, starsW = 0;
  for (let i = w * 50 + 1; i <= Math.min(total, w * 50 + 50); i++) { const r = state.lv[i]; if (r) { doneW++; starsW += r.s || 0; } }
  setText(title, shown ? 'Niveau ' + num : 'Tous les niveaux sont finis !');
  setText($('#w-lv-world'), W[0] + ' · monde ' + (w + 1));
  const pct = Math.round(100 * doneW / 50), m = $('#w-lv-pct');
  m.textContent = '';
  m.append(String(pct), el('small', null, '%'));
  m.setAttribute('aria-label', 'Monde ' + (w + 1) + ' : ' + pct + ' % des niveaux gagnés');
  const bar = $('#w-lv-bar');
  bar.textContent = '';
  for (let k = 0; k < 5; k++) {
    let dn = 0;
    for (let i = w * 50 + k * 10 + 1; i <= w * 50 + k * 10 + 10; i++) if (state.lv[i]) dn++;
    const b = el('b');
    b.style.setProperty('--p', (dn * 10) + '%');
    bar.append(el('i', null, b));
  }
  const line = $('#w-lv-line');
  line.textContent = '';
  line.append(el('b', null, String(doneW)), ' sur 50 niveaux · ', el('b', null, String(starsW)), ' étoiles sur 150');
  const note = $('#w-lv-note');
  note.textContent = '';
  if (lv) note.append(icon('i-sparkles'), 'Difficulté ' + lv.diff + (lv.par ? ' · objectif ' + plural(lv.par, 'coup', 'coups') : '') + (state.combo >= 2 ? ' · combo ×' + state.combo : ''));
  note.hidden = !lv;
}
/* derniers niveaux gagnés : les plus hauts (la carte en garde tout le détail) */
function renderLastLevels() {
  const box = $('#w-last'), list = $('#w-last-list');
  if (!box || !list || !D.levels) return;
  const nums = Object.keys(state.lv).map(Number).filter(x => x > 0).sort((a, b) => b - a).slice(0, 4);
  box.hidden = !nums.length;
  list.textContent = '';
  for (const k of nums) {
    const r = state.lv[k], W = WORLDS[Math.min(WORLDS.length - 1, Math.floor((k - 1) / 50))], words = String(r.c || '').split(/\s+/).filter(Boolean);
    const t = el('span', { class: 'ltile lvl', 'aria-hidden': 'true' }, String(k));
    t.style.setProperty('--wc', W[1]);
    const stars = el('span', { class: 'lend', 'aria-label': plural(r.s || 0, 'étoile', 'étoiles') });
    for (let i = 0; i < 3; i++) stars.append(star(i < (r.s || 0)));
    const sub = [plural(r.m, 'coup', 'coups'), r.t ? duree(r.t) : '', r.gem ? 'gemme' : '', r.md ? 'médaille ' + ['', 'de bronze', 'd’argent', 'd’or'][r.md] : ''].filter(Boolean).join(' · ');
    list.append(el('li', null, el('button', { type: 'button', class: 'lrow', 'data-level': String(k) }, t,
      el('span', { class: 'lmain' }, el('span', { class: 't' }, 'Niveau ' + k + (words.length > 1 ? ' · ' + words[0] + ' → ' + words[words.length - 1] : '')), el('span', { class: 's' }, sub)), stars)));
  }
}
/* tuile du défi : le jour et le mois (heure universelle, comme le défi) */
function renderDailyDate(d) {
  const dd = $('#daily-dd'), mm = $('#daily-mm');
  if (!dd || !mm) return;
  const day = d ? d.day : todayDay(), dt = new Date(Date.UTC(2026, 11, 1) + day * 864e5);
  setText(dd, String(dt.getUTCDate()));
  setText(mm, MOIS[dt.getUTCMonth()]);
}
/* calendrier des 7 cadeaux du défi du jour : ce que donne aujourd'hui, et demain */
function renderCalendar(doneToday) {
  const box = $('#cal');
  if (!box) return;
  box.textContent = '';
  const sn = streakNow(), next = doneToday ? sn : sn + 1, pos = ((next - 1) % 7);
  const dbl = app.giftDouble ? app.giftDouble() : false;
  for (let i = 0; i < 7; i++) {
    const g = E.DAILY_GIFTS[i], big = i === 6, past = doneToday ? i <= pos : i < pos, isToday = doneToday ? i === pos : i === pos;
    const cell = el('li', { class: 'cal-d' + (past ? ' done' : '') + (isToday ? ' today' : '') + (big ? ' big' : ''), title: E.giftTxt(g) },
      el('span', { class: 'n' }, 'J' + (i + 1)), icon(big ? 'i-gift' : g[0].k === 'bonbons' ? 'i-coin' : g[0].k === 'hint' ? 'i-bulb' : g[0].k === 'plus' ? 'i-plus3' : 'i-heart'));
    box.append(cell);
  }
  const tomorrow = E.DAILY_GIFTS[(doneToday ? next : next) % 7];
  setText($('#cal-note'), (doneToday ? 'Demain : ' + E.giftTxt(E.dailyGift(next + 1, dbl)) : 'Aujourd’hui : ' + E.giftTxt(E.dailyGift(next, dbl))) + (dbl ? ' (doublé ce week-end)' : '') + '.');
  void tomorrow;
}
/* vies, indices, rallonges, bonbons : seulement ce qui change */
export function renderInv() {
  const L = E.lives(), ms = E.nextLifeMs(), plus = E.plusActive();
  $$('.js-lives').forEach(e => setText(e, plus ? '∞' : String(L.n)));
  $$('.js-hints').forEach(e => setText(e, String(state.hints)));
  $$('.js-plus').forEach(e => setText(e, String(state.plus)));
  $$('.js-bonbons').forEach(e => setText(e, nf(state.bonbons)));
  $$('.js-ltimer').forEach(e => { setText(e, L.n < E.LMAX ? mmss(ms / 1000) : ''); e.hidden = L.n >= E.LMAX; });
  $$('.js-timer').forEach(e => setText(e, mmss(ms / 1000)));
}
export function syncTxt() {
  if (!localOk) return 'Ce navigateur n’enregistre rien sur le téléphone (navigation privée ?) : garde ton code de sauvegarde.';
  if (!online()) return 'Ta progression est enregistrée sur ce téléphone. Elle partira en ligne dès que tu auras Internet.';
  if (N.netFail || state.pend.length) return 'Sauvegarde en ligne : en attente du réseau, elle partira toute seule.';
  return 'Sauvegarde automatique en ligne' + (state.synced ? ' : à jour.' : '.') + (N.player ? ' Pseudo : ' + N.player.pseudo + '.' : '');
}
export function openNoLives() {
  track('lvl_quit', 0, { why: 'vies' });
  openModal(sh => {
    sh.append(el('h2', { id: 'm-title' }, 'Plus de vies'));
    sh.append(el('div', { class: 'lives-big', 'aria-hidden': 'true' }, icon('i-heart', 'ic fill'), el('b', null, '0')));
    sh.append(el('p', { class: 'line' }, 'Prochaine vie dans ', el('b', { class: 'js-timer' }, mmss(E.nextLifeMs() / 1000)), '.'));
    sh.append(el('p', null, 'Une vie revient toutes les 20 minutes, jusqu’à 5. En attendant : le défi du jour, le mode Zen et la Course ne coûtent pas de vie.'));
    const d = cachedDaily(), done = d && state.days[d.key] && (state.days[d.key].m || state.days[d.key].gave), act = el('div', { class: 'actions' });
    if (state.bonbons >= E.SHOP[2].price) act.append(el('button', { type: 'button', class: 'btn go', onclick: () => { if (E.buy(E.SHOP[2])) { closeModal(); toast('+1 vie', 'good'); renderInv(); } } }, icon('i-heart'), 'Une vie : ' + E.SHOP[2].price + ' bonbons (tu en as ' + state.bonbons + ')'));
    if (app.adReady && app.adReady()) act.append(el('button', { type: 'button', class: 'btn small', onclick: () => app.watchAd('vie', ok => { if (ok) { const L = E.settleLives(); L.n = Math.min(E.LMAX, L.n + 1); E.touchInv(); closeModal(); renderInv(); toast('+1 vie', 'good'); } }) }, icon('i-play'), 'Regarder une vidéo : une vie'));
    if (!done) act.append(el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); startDaily(); } }, icon('i-cal'), 'Jouer le défi du jour'));
    act.append(el('div', { class: 'two' },
      el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); startZen(); } }, icon('i-zen'), 'Zen'),
      el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); app.go('boutique'); } }, icon('i-shop'), 'Boutique')));
    act.append(el('p', { class: 'muted small' }, 'Avec Liloword+, les vies sont illimitées.'));
    sh.append(act);
  });
}
export function openInventory() {
  openModal(sh => {
    const L = E.lives(), plus = E.plusActive();
    sh.append(el('h2', { id: 'm-title' }, 'Vies et bonus'));
    sh.append(el('ul', { class: 'inv' },
      el('li', { class: 'k0' }, icon('i-heart', 'ic fill'), el('b', null, plus ? '∞' : L.n + '/' + E.LMAX),
        el('span', null, plus ? 'Vies illimitées (Liloword+).' : L.n < E.LMAX ? ['Vies : la prochaine revient dans ', el('b', { class: 'js-timer' }, mmss(E.nextLifeMs() / 1000)), '. '] : 'Vies : c’est plein. ',
          plus ? '' : 'Rater un niveau, le recommencer ou voir sa solution en coûte une.')),
      el('li', { class: 'k2' }, icon('i-bulb'), el('b', null, String(state.hints)), el('span', null, 'Indices : l’ampoule montre la lettre à changer, puis la nouvelle lettre. Au plus 15.')),
      el('li', { class: 'k3' }, icon('i-plus3'), el('b', null, String(state.plus)), el('span', null, 'Rallonges : 3 coups de plus (ou 30 secondes au chrono), même après un échec. Au plus 9.')),
      el('li', { class: 'k5' }, icon('i-coin'), el('b', null, nf(state.bonbons)), el('span', null, 'Bonbons : gagnés en jouant (étoiles, gemmes, mots rares, médailles, coffres). Ils s’échangent à la boutique. Les bonus au maximum deviennent des bonbons.')),
      el('li', { class: 'k1' }, icon('i-flame'), el('b', null, '×' + state.combo), el('span', null, 'Combo : niveaux d’affilée en 3 étoiles (nouveaux ou améliorés). Prochain cadeau à ×' + E.nextCombo(state.combo) + '.')),
      el('li', { class: 'k4' }, icon('i-cal'), el('b', null, String(streakNow())), el('span', null, 'Série du défi du jour : un cadeau chaque jour, un grand cadeau le 7e jour.'))));
    sh.append(el('div', { class: 'actions' }, el('div', { class: 'two' },
      el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); app.go('boutique'); } }, icon('i-shop'), 'Boutique'),
      el('button', { type: 'button', class: 'btn go small', onclick: closeModal }, 'OK'))));
  });
}
export function openRules() {
  openModal(sh => {
    sh.append(el('h2', { id: 'm-title' }, 'Comment jouer'));
    const ex = el('div', { class: 'ex', 'aria-hidden': 'true' }, el('span', { class: 'cellx' }), el('span', { class: 't' }));
    'VOIR'.split('').forEach((c, i) => ex.firstChild.append(el('span', { class: 'tile ' + kc(c) + (c === 'SOIN'[i] ? ' m' : '') }, c)));
    'SOIN'.split('').forEach(c => ex.lastChild.append(el('span', null, c)));
    sh.append(el('ol', { class: 'rules' },
      el('li', null, 'Touche la lettre à changer, tape la nouvelle lettre, puis ', el('b', null, 'Valider'), '.'),
      el('li', null, 'Chaque mot doit être un vrai mot français, un prénom ou un nom. Les accents sont ignorés.'),
      el('li', null, 'Arrive au mot en vert. ', el('b', null, 'Objectif'), ' : le chemin le plus court avec des mots courants. Avec des mots rares, on peut le battre : c’est une gemme.'),
      el('li', null, 'Une étoile sur un bonbon : la lettre est déjà à sa place.', ex),
      el('li', null, 'Objectif atteint : 3 étoiles. Jusqu’à 2 coups de plus : 2 étoiles. Au-delà : 1. Un mot annulé ne coûte pas d’étoile.'),
      el('li', null, 'À partir du niveau 5, un niveau a des ', el('b', null, 'coups permis'), ' : chaque mot validé compte, même annulé. S’ils sont tous joués, tu perds une vie (5 vies, une revient toutes les 20 minutes).'),
      el('li', null, el('b', null, 'Chaque niveau est un peu plus difficile que le précédent'), ' (la difficulté est affichée). Des règles arrivent en chemin : mot doré, case verrouillée, mot imposé, sans annulation, chrono, et un boss à la fin de chaque monde.'),
      el('li', null, 'Bonus : l’ampoule (indice), la rallonge (+3 coups), les bonbons à dépenser à la boutique. Tu les gagnes dans les coffres, les combos, le calendrier du défi du jour et en jouant bien.'),
      el('li', null, 'Chaque joueur a sa propre version de chaque niveau, choisie par le serveur : donner ses réponses n’aide pas les autres.'),
      el('li', null, 'Touche un mot de l’échelle pour voir sa définition.')));
    sh.append(el('div', { class: 'actions' }, el('button', { type: 'button', class: 'btn go', onclick: closeModal }, 'C’est parti'),
      el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); if (app.replayTuto) app.replayTuto(); } }, 'Revoir le tutoriel')));
  });
}
/* résumé des règles d'un niveau (menu de la partie) */
export function rulesSummary(g) {
  const ul = el('ul', { class: 'rule-list' });
  if (g.w) ul.append(el('li', null, icon('i-via'), 'Mot imposé : passe par ', el('b', null, g.w), ' avant d’arriver à ', el('b', null, g.b), '.'));
  if (g.k >= 0) ul.append(el('li', null, icon('i-lock'), 'Case ' + (g.k + 1) + ' verrouillée : sa lettre ne change jamais.'));
  if (g.noundo) ul.append(el('li', null, icon('i-noundo'), 'Sans annulation : chaque mot validé est définitif.'));
  if (g.chrono) ul.append(el('li', null, icon('i-timer'), 'Chrono : ' + duree(g.chrono) + ' pour arriver (une rallonge donne 30 s de plus).'));
  if (g.o) ul.append(el('li', null, icon('i-coin'), 'Mot doré (facultatif) : passe par ', el('b', null, g.o), ' pour 5 bonbons de plus.'));
  if (g.boss) ul.append(el('li', null, icon('i-crown'), 'Boss : le dernier niveau du monde, avec le grand coffre.'));
  return ul.children.length ? ul : el('p', { class: 'muted' }, 'Pas de règle spéciale dans ce niveau.');
}

/* ================= carte des mondes ================= */
export const WORLDS = [
  ['Village Bonbon', '#c93c6d'], ['Plage Sucrée', '#ac5d00'], ['Forêt Menthe', '#127f75'], ['Lac Myrtille', '#2f6ed8'],
  ['Colline Caramel', '#a95f1c'], ['Jardin Fraise', '#c8344f'], ['Grotte Réglisse', '#6a5a80'], ['Île Citron', '#8a6d00'],
  ['Vallée Pistache', '#467e1c'], ['Montagne Glacée', '#1d79a7'], ['Désert Miel', '#ac5d13'], ['Volcan Cannelle', '#c0482a'],
  ['Prairie Guimauve', '#b44a8f'], ['Rivière Sirop', '#1f7894'], ['Château Chocolat', '#7a4a2e'], ['Marais Pomme', '#327d3f'],
  ['Ciel Nuage', '#3774b4'], ['Port Praline', '#a35540'], ['Palais Sucre d’orge', '#c22f57'], ['Royaume Étoile', '#7b3fcf']
];
const PER = 50, STEP = 112;
let worldObs = null;
const worldOf = n => Math.floor((n - 1) / PER);
const nodeX = i => 50 + 30 * Math.sin(i * 0.9);
const RULE_IC = [['lock', 'i-lock'], ['via', 'i-via'], ['noundo', 'i-noundo'], ['chrono', 'i-timer'], ['gold', 'i-coin']];
export function renderLevels() {
  const list = $('#lv-list'), sc = $('#lv-scroll'), next = nextLevel(), nw = Math.ceil(D.levels.length / PER);
  let total = 0;
  list.textContent = '';
  if (worldObs) worldObs.disconnect();
  worldObs = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) fillWorld(e.target); }), { root: sc, rootMargin: '1200px 0px' }) : null;
  for (let w = 0; w < nw; w++) {
    const from = w * PER + 1, to = Math.min(D.levels.length, from + PER - 1);
    let got = 0;
    for (let n = from; n <= to; n++) if (state.lv[n]) got += state.lv[n].s;
    total += got;
    const W = WORLDS[w % WORLDS.length], rules = D.levels.slice(from - 1, to).reduce((s, l) => { for (const [k] of RULE_IC) if (l.rules[k]) s.add(k); return s; }, new Set());
    const sec = el('section', { class: 'world', 'data-w': w, 'aria-label': 'Monde ' + (w + 1) + ' : ' + W[0] });
    sec.style.setProperty('--wc', W[1]);
    const trail = el('div', { class: 'trail' });
    trail.style.height = ((to - from + 1) * STEP + 40) + 'px';
    sec.append(el('h2', { class: 'world-head' }, el('span', { class: 'wn' }, 'Monde ' + (w + 1)), el('b', null, W[0]),
      el('span', { class: 'wr', 'aria-hidden': 'true' }, RULE_IC.filter(([k]) => rules.has(k)).map(([, i]) => icon(i))),
      el('span', { class: 'ws' }, star(true), got + '/' + (to - from + 1) * 3)), trail);
    list.append(sec);
    if (worldObs) worldObs.observe(sec); else fillWorld(sec);
  }
  const t = $('#lv-total'); t.textContent = ''; t.append(star(true), ' ' + total);
  renderInv();
  const target = next || D.levels.length, ws = list.children[worldOf(target)];
  if (ws) {
    fillWorld(ws);
    if (ws.previousElementSibling) fillWorld(ws.previousElementSibling);
    setTimeout(() => { const b = ws.querySelector('[data-level="' + target + '"]'); if (b) sc.scrollTop += b.getBoundingClientRect().top - sc.getBoundingClientRect().top - sc.clientHeight / 2; }, 0);
  }
}
function fillWorld(sec) {
  if (!sec || sec.dataset.ok) return;
  sec.dataset.ok = '1';
  const w = +sec.dataset.w, from = w * PER + 1, to = Math.min(D.levels.length, from + PER - 1), trail = sec.querySelector('.trail');
  const next = nextLevel(), h = (to - from + 1) * STEP + 40;
  let d = '';
  for (let n = from; n <= to; n++) {
    const i = n - from, x = nodeX(i), y = 46 + i * STEP, lv = D.levels[n - 1];
    d += (i ? ' L' : 'M') + x.toFixed(1) + ' ' + y;
    const rec = state.lv[n], open = unlocked(n), st = el('span', { class: 'st', 'aria-hidden': 'true' });
    if (rec) for (let k = 0; k < 3; k++) st.append(star(k < rec.s));
    else if (!open) st.append(icon('i-lock', 'ic lk'));
    const ric = RULE_IC.filter(([k]) => lv.rules[k]).map(([, ic]) => icon(ic));
    const rules = [lv.rules.boss ? 'boss' : '', lv.rules.lock ? 'case verrouillée' : '', lv.rules.via ? 'mot imposé' : '', lv.rules.noundo ? 'sans annulation' : '', lv.rules.chrono ? 'chrono' : '', lv.rules.gold ? 'mot doré' : ''].filter(Boolean);
    const b = el('button', {
      type: 'button', class: 'lv' + (rec ? ' done' : '') + (n === next ? ' next' : '') + (lv.rules.boss ? ' boss' : ''), 'data-level': n, disabled: !open,
      'aria-label': 'Niveau ' + n + (n === next ? ' (tu es ici)' : '') + ', difficulté ' + lv.diff + (rules.length ? ', ' + rules.join(', ') : '') + (rec ? ', ' + plural(rec.s, 'étoile', 'étoiles') + (rec.gem ? ', gemme' : '') : open ? '' : ', verrouillé')
    }, el('span', { class: 'n' }, String(n)), st, ric.length ? el('span', { class: 'ri', 'aria-hidden': 'true' }, ric) : null,
      rec && rec.gem ? el('span', { class: 'gm', 'aria-hidden': 'true' }, icon('i-gem')) : null,
      lv.rules.boss ? el('span', { class: 'crown', 'aria-hidden': 'true' }, icon('i-crown')) : null,
      n === next ? el('span', { class: 'pin', 'aria-hidden': 'true' }, icon('i-user')) : null);
    b.style.left = x + '%';
    b.style.top = y + 'px';
    trail.append(b);
    if (n % 10 === 0) {
      const c = el('span', { class: 'chest' + (state.chests[n] ? ' open' : '') + (n % 50 === 0 ? ' big' : ''), title: state.chests[n] ? 'Coffre ouvert' : 'Coffre : réussis le niveau ' + n }, icon('i-gift'));
      c.style.left = (x > 50 ? x - 24 : x + 24) + '%';
      c.style.top = y + 'px';
      trail.append(c);
    }
  }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'road'); svg.setAttribute('viewBox', '0 0 100 ' + h); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
  ['bed', 'dash'].forEach(cls => { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('class', cls); p.setAttribute('d', d); svg.append(p); });
  trail.prepend(svg);
}

/* ================= classements et ligue ================= */
let rkTab = 'jour', rkSeq = 0;
export function setRkTab(t) { rkTab = t; }
export function renderRanks() {
  const seq = ++rkSeq, list = $('#rk-list'), msg = $('#rk-msg'), me = $('#rk-me'), d = cachedDaily();
  for (const t of ['jour', 'etoiles', 'course', 'ligue']) $('#tab-' + t).setAttribute('aria-selected', String(rkTab === t));
  setText($('#rk-sub'), rkTab === 'jour' ? (d ? 'Défi du ' + dateLabel(d.key) + ' : ' + d.a + ' → ' + d.b + '. Le chemin le plus court gagne ; à égalité, le plus rapide.' : 'Le défi du jour.')
    : rkTab === 'etoiles' ? 'Toutes les étoiles gagnées dans les niveaux (sans les solutions vues).'
    : rkTab === 'course' ? 'Course du jour : le plus de points en 3 minutes.'
    : 'Ligue de la semaine : 30 joueurs de ton niveau. Les 5 premiers montent, les 5 derniers descendent.');
  list.textContent = '';
  msg.textContent = 'Chargement…';
  me.hidden = true;
  const p = rkTab === 'ligue' ? ensureGuest().then(() => api('league')) : online() ? api('top', { board: rkTab, day: d ? d.day : undefined }) : getJSON('op=top&board=' + rkTab);
  p.then(r => {
    if (seq !== rkSeq || app.current() !== 'classement') return;
    if (r.status !== 200) { msg.textContent = 'Classement indisponible : vérifie ta connexion.'; return; }
    if (rkTab === 'ligue') return renderLeague(r);
    msg.textContent = r.rows.length ? '' : rkTab === 'jour' ? 'Personne n’a encore réussi le défi du jour. À toi !' : 'Le classement est vide pour l’instant : sois le premier !';
    r.rows.forEach((x, i) => {
      const v = rkTab === 'jour' ? el('span', { class: 'v' }, plural(x.path, 'coup', 'coups'), x.secs !== null && x.secs !== undefined ? el('small', null, ' · ' + duree(x.secs)) : null)
        : rkTab === 'course' ? el('span', { class: 'v' }, x.score + ' pts')
        : el('span', { class: 'v' }, star(true), ' ' + x.stars, el('small', null, ' · ' + plural(x.levels, 'niveau', 'niveaux')));
      list.append(rkRow(i, x, v));
    });
    me.textContent = '';
    if (r.mine && r.mine.hidden) { me.hidden = false; me.append(el('span', null, 'Ton compte est en vérification : tu n’apparais pas au classement pour l’instant.')); }
    else if (r.mine && r.mine.rank) { me.hidden = false; me.append(el('span', null, 'Ta place : ' + rankTxt(r.mine.rank)), el('span', null, rkTab === 'jour' ? plural(r.mine.path, 'coup', 'coups') : plural(r.mine.stars, 'étoile', 'étoiles'))); }
    else if (!N.player) { me.hidden = false; me.append(el('span', null, 'Choisis un pseudo pour apparaître.'), el('button', { type: 'button', class: 'btn small primary', onclick: openPseudo }, 'Pseudo')); }
  });
}
function rkRow(i, x, v) {
  return el('li', { class: 'rk' + (i < 3 ? ' top' : '') + (x.me ? ' me' : '') },
    el('span', { class: 'p' }, String(i + 1)), el('button', { type: 'button', class: 'nm', 'data-report': x.me ? '' : x.pseudo, 'aria-label': x.pseudo + (x.me ? ' (toi)' : ', toucher pour signaler') }, x.pseudo), v);
}
function renderLeague(r) {
  const list = $('#rk-list'), msg = $('#rk-msg'), me = $('#rk-me');
  msg.textContent = '';
  const days = Math.max(0, Math.ceil((r.ends - Date.now() - N.skew) / 864e5));
  $('#rk-sub').replaceChildren(el('span', { class: 'tier t' + r.tier }, icon('i-shield'), 'Ligue ' + r.name), ' · fin dans ' + plural(days, 'jour', 'jours') + '. Les ' + r.up + ' premiers montent' + (r.down ? ', les ' + r.down + ' derniers descendent' : '') + '. Points : étoiles et gemmes gagnées, défis du jour, Course.');
  r.rows.forEach((x, i) => {
    const zone = r.up && i < r.up ? ' up' : r.down && i >= r.rows.length - r.down && r.rows.length >= 10 ? ' down' : '';
    const li = rkRow(i, x, el('span', { class: 'v' }, x.points + ' pts'));
    li.className += zone;
    list.append(li);
  });
  const mine = r.rows.findIndex(x => x.me);
  me.textContent = '';
  if (mine >= 0) { me.hidden = false; me.append(el('span', null, 'Ta place : ' + rankTxt(mine + 1) + ' sur ' + r.rows.length), el('span', null, r.rows[mine].points + ' pts')); }
}
export function openReport(pseudo) {
  openModal(sh => {
    sh.append(el('h2', { id: 'm-title' }, pseudo));
    sh.append(el('p', null, 'Ce pseudo est injurieux, choquant ou se fait passer pour quelqu’un ? Signale-le : après trois signalements, il est retiré en attendant notre vérification.'));
    const err = el('p', { class: 'err' });
    sh.append(err, el('div', { class: 'actions' }, el('div', { class: 'two' },
      el('button', { type: 'button', class: 'btn small danger', onclick: function () {
        this.disabled = true;
        ensureGuest().then(() => api('report', { pseudo, reason: 'signalé dans le classement' })).then(r => {
          if (r.status === 200) { closeModal(); toast('Merci : le pseudo est signalé.', 'good'); } else { this.disabled = false; err.textContent = r.error || 'Pas de réseau.'; }
        });
      } }, 'Signaler'),
      el('button', { type: 'button', class: 'btn small', onclick: closeModal }, 'Annuler'))));
  });
}

/* ================= compte ================= */
export function renderAccount() {
  const box = $('#acc-box'), id = getId(), s = N.session, u = (s && s.user) || {};
  box.textContent = '';
  const prog = el('p', { class: 'acct-line' }, 'Progression : ', el('b', null, plural(levelsDone(), 'niveau', 'niveaux')), ', ', el('b', null, plural(totalStars(), 'étoile', 'étoiles')),
    ', ' + plural(state.bonbons, 'bonbon', 'bonbons') + '.');
  const status = el('p', { class: 'acct-sync' + (localOk ? '' : ' bad') + (online() && (N.netFail || state.pend.length) ? ' wait' : '') }, icon(online() ? 'i-cloud' : 'i-phone'), syncTxt());
  box.append(el('h1', { class: 'h-board' }, N.player ? N.player.pseudo : 'Mon compte'), status, prog);
  const st = el('div', { class: 'stack' });
  st.append(el('button', { type: 'button', class: 'btn', id: 'acc-pseudo' }, icon('i-pencil'), N.player ? 'Changer de pseudo' : 'Choisir mon pseudo'));
  box.append(st);
  // code de sauvegarde (compte invité, sans e-mail)
  if (!s) {
    const code = el('div', { class: 'code-box' },
      el('h2', null, icon('i-key'), 'Code de sauvegarde'),
      el('p', null, 'Ta progression est en ligne sans e-mail. Note ce code : sur un autre téléphone (ou si ce téléphone efface ses données), il te rend tout.'),
      state.recovery ? el('p', { class: 'code' }, state.recovery) : el('p', { class: 'muted' }, 'Le code n’est montré qu’une fois. Tu peux en créer un nouveau (l’ancien ne marchera plus).'),
      el('div', { class: 'two' },
        state.recovery ? el('button', { type: 'button', class: 'btn small', onclick: () => { state.recoveryNoted = true; persist(false); copy(state.recovery); } }, 'Copier') : null,
        el('button', { type: 'button', class: 'btn small', id: 'acc-newcode', disabled: !id, onclick: newCode }, state.recovery ? 'Nouveau code' : 'Créer un code')),
      el('button', { type: 'button', class: 'link soft', onclick: openRestore }, 'J’ai déjà un code : retrouver ma progression'));
    box.append(code);
    box.append(el('h2', { class: 'h-sub' }, 'Se connecter avec un compte'),
      el('p', { class: 'sub-board' }, 'Facultatif : pour retrouver ta progression avec ton compte Google, Facebook ou ton e-mail.'),
      el('div', { class: 'stack' },
        ['google', 'facebook'].map(p => el('button', { type: 'button', class: 'btn' + (providerOff(p) ? ' soon' : ''), 'data-signin': p }, 'Continuer avec ' + PROVIDERS[p], providerOff(p) ? el('small', null, 'bientôt') : null)),
        el('button', { type: 'button', class: 'btn', 'data-signin': 'email' }, icon('i-mail'), 'Recevoir un code par e-mail')));
    if (!authSettings) loadAuthSettings().then(x => { if (x && app.current() === 'compte') renderAccount(); });
  } else {
    const prov = (u.app_metadata && u.app_metadata.provider) || 'email', how = { google: 'Google', facebook: 'Facebook', email: 'e-mail' }[prov] || prov;
    box.append(el('p', { class: 'sub-board' }, 'Connecté avec ' + how + (u.email ? ' · ' + u.email : '') + '. Sur un autre téléphone, connecte-toi avec le même compte : tout revient.'),
      el('div', { class: 'stack' }, el('button', { type: 'button', class: 'btn', id: 'acc-out' }, icon('i-out'), 'Se déconnecter')));
  }
  // appareils : un téléphone perdu, ou un code de sauvegarde vu par quelqu'un → déconnecter les autres
  const nDev = (N.me && N.me.devices) || 0;
  if (id && (nDev > 1 || s)) box.append(el('div', { class: 'code-box' }, el('h2', null, icon('i-shield'), 'Mes appareils'),
    el('p', null, (nDev > 1 ? 'Ta progression est ouverte sur ' + plural(nDev, 'appareil', 'appareils') + '. ' : '') +
      'Un téléphone perdu, ou un code de sauvegarde vu par quelqu’un ? Déconnecte les autres appareils : seul celui-ci garde l’accès.'),
    el('button', { type: 'button', class: 'btn small', id: 'acc-others', onclick: confirmOthers }, icon('i-out'), 'Déconnecter mes autres appareils')));
  // parrainage
  if (state.refCode) {
    const link = C.site + '?parrain=' + state.refCode, inv = N.refInfo;
    box.append(el('div', { class: 'code-box ref' }, el('h2', null, icon('i-gift'), 'Inviter des amis'),
      el('p', null, 'Quand un ami invité atteint le niveau 10, vous gagnez chacun 100 bonbons et 2 indices.' + (inv ? ' Amis invités : ' + inv.invited + ', dont ' + inv.rewarded + ' au niveau 10.' : '')),
      el('button', { type: 'button', class: 'btn go small', onclick: () => { shareText('Viens jouer à Liloword avec moi : passe d’un mot à l’autre en changeant une lettre à la fois !', link); track('invite', 0); } }, icon('i-share'), 'Inviter')));
  }
  box.append(el('div', { class: 'stack' },
    el('button', { type: 'button', class: 'btn small', onclick: () => openContact('contact') }, icon('i-mail'), 'Nous écrire'),
    N.admin ? el('a', { class: 'btn small', href: 'admin.html' }, icon('i-chart'), 'Administration') : null));
  box.append(el('p', null, el('button', { type: 'button', class: 'link', id: 'acc-del' }, 'Supprimer mes données')));
  box.append(el('p', { class: 'foot-note links' }, el('a', { href: 'confidentialite.html' }, 'Confidentialité'), ' · ', el('a', { href: 'conditions.html' }, 'Conditions d’utilisation'), ' · ', el('a', { href: 'suppression.html' }, 'Supprimer mes données (aide)')));
}
function confirmOthers() {
  const guest = !N.session;
  openModal(sh => {
    sh.append(el('h2', { id: 'm-title' }, 'Déconnecter mes autres appareils ?'));
    sh.append(el('p', null, 'Les autres téléphones et ordinateurs perdent l’accès à ta progression. Celui-ci la garde.' +
      (guest ? ' Ton code de sauvegarde est aussi remplacé par un nouveau : note-le, l’ancien ne marchera plus.' : '')));
    const err = el('p', { class: 'err' });
    sh.append(err, el('div', { class: 'actions' }, el('div', { class: 'two' },
      el('button', { type: 'button', class: 'btn small danger', id: 'others-ok', onclick: function () {
        this.disabled = true;
        logoutOthers().then(n => {
          if (n === null) { this.disabled = false; err.textContent = 'Impossible pour le moment (pas de réseau ?) : réessaie.'; return; }
          closeModal();
          toast(n ? plural(n, 'appareil déconnecté', 'appareils déconnectés') + '.' : 'Aucun autre appareil n’était connecté.', 'good');
          if (N.me) N.me.devices = 1;
          if (guest) newCode(); else renderAccount();
        });
      } }, 'Déconnecter'),
      el('button', { type: 'button', class: 'btn small', onclick: closeModal }, 'Annuler'))));
  });
}
function copy(t) { if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => toast('Copié.', 'good'), () => toast(t)); else toast(t); }
function newCode() {
  api('recovery').then(r => {
    if (r.status !== 200) { toast('Pas de réseau : réessaie.', 'bad'); return; }
    state.recovery = r.recovery; state.recoveryNoted = false; persist(false);
    renderAccount();
    toast('Nouveau code : note-le bien.', 'good');
  });
}
export function openRestore() {
  openModal(sh => {
    sh.append(el('h2', { id: 'm-title' }, 'Retrouver ma progression'));
    const f = el('form', { novalidate: true },
      el('p', null, 'Tape le code de sauvegarde noté sur ton ancien téléphone (12 lettres et chiffres).'),
      el('div', { class: 'field' }, el('label', { for: 'rc-in' }, 'Code de sauvegarde'), el('input', { id: 'rc-in', class: 'code', type: 'text', autocomplete: 'off', autocapitalize: 'characters', maxlength: '20', spellcheck: 'false' })),
      el('p', { class: 'err', id: 'rc-err' }),
      el('button', { type: 'submit', class: 'btn go', id: 'rc-ok' }, 'Retrouver'));
    f.addEventListener('submit', e => {
      e.preventDefault();
      const code = $('#rc-in').value, err = $('#rc-err');
      err.textContent = '';
      $('#rc-ok').disabled = true;
      api('restore', { code }).then(r => {
        $('#rc-ok').disabled = false;
        if (r.status !== 200) { err.textContent = r.error || 'Pas de réseau : réessaie.'; return; }
        setId({ pid: r.pid, token: r.token });
        state.seed = r.seed; state.recovery = null; persist(false);
        closeModal();
        track('restore', 0);
        toast('Progression retrouvée !', 'good');
        sync(false);
      });
    });
    sh.append(f);
    setTimeout(() => $('#rc-in').focus(), 50);
  });
}
export function openPseudo() {
  openModal(sh => {
    sh.append(el('h2', { id: 'm-title' }, 'Ton pseudo'));
    const f = el('form', { novalidate: true },
      el('p', null, 'C’est le nom qui apparaîtra dans les classements et les ligues.'),
      el('div', { class: 'field' }, el('label', { for: 'ps-in' }, 'Pseudo (3 à 16 caractères)'),
        el('input', { id: 'ps-in', type: 'text', maxlength: '16', autocomplete: 'nickname', autocapitalize: 'off', spellcheck: 'false', value: N.player ? N.player.pseudo : '' })),
      el('p', { class: 'err', id: 'ps-err' }),
      el('button', { type: 'submit', class: 'btn go', id: 'ps-ok' }, 'Valider'));
    f.addEventListener('submit', e => {
      e.preventDefault();
      const pseudo = $('#ps-in').value.trim(), err = $('#ps-err');
      err.textContent = '';
      if (!/^[\p{L}\p{N}_.-]{3,16}$/u.test(pseudo)) { err.textContent = 'De 3 à 16 caractères : lettres, chiffres, point, tiret ou tiret bas.'; return; }
      $('#ps-ok').disabled = true;
      ensureGuest().then(() => api('pseudo', { pseudo })).then(r => {
        $('#ps-ok').disabled = false;
        if (r.status !== 200) { err.textContent = r.error || 'Le serveur ne répond pas : réessaie.'; return; }
        N.player = { pseudo: r.pseudo };
        closeModal();
        toast('Bienvenue, ' + r.pseudo + ' !', 'good');
        app.refresh();
      });
    });
    sh.append(f);
    setTimeout(() => $('#ps-in').focus(), 50);
  });
}
/* connexion e-mail, Google, Facebook (bibliothèque chargée à ce moment-là) */
let authSettings = null;
function loadAuthSettings() {
  if (authSettings) return Promise.resolve(authSettings);
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 6000);
  return fetch(C.supabase + '/auth/v1/settings', { headers: { apikey: C.key }, signal: ctl.signal }).then(r => r.ok ? r.json() : null)
    .then(j => { if (j && j.external) authSettings = j; return authSettings; }).catch(() => null).then(x => { clearTimeout(t); return x; });
}
const providerOff = p => !!(authSettings && authSettings.external && authSettings.external[p] === false);
const PROVIDERS = { google: 'Google', facebook: 'Facebook' };
export function signIn(provider) {
  loadAuthSettings().then(() => {
    if (providerOff(provider)) { toast('La connexion avec ' + PROVIDERS[provider] + ' n’est pas encore activée. En attendant, ton code de sauvegarde suffit.', 'bad', 6000); return; }
    return loadAuth().then(a => a.signInWithOAuth({ provider, options: { redirectTo: location.origin + location.pathname } })).then(r => {
      if (r && r.error) toast('Connexion impossible : ' + r.error.message, 'bad', 6000);
    });
  }).catch(() => toast('Connexion indisponible pour le moment.', 'bad'));
}
export function openEmail() {
  let emailTo = '';
  openModal(sh => {
    sh.append(el('h2', { id: 'm-title' }, 'Connexion par e-mail'));
    const step1 = el('form', { novalidate: true },
      el('p', null, 'On t’envoie un code. Pas de mot de passe à retenir.'),
      el('div', { class: 'field' }, el('label', { for: 'em-in' }, 'Ton adresse e-mail'), el('input', { id: 'em-in', type: 'email', autocomplete: 'email', inputmode: 'email', required: true, maxlength: '200' })),
      el('p', { class: 'err', id: 'em-err' }),
      el('button', { type: 'submit', class: 'btn go', id: 'em-send' }, 'Recevoir le code'));
    const step2 = el('form', { novalidate: true, hidden: true },
      el('p', { id: 'code-msg' }),
      el('div', { class: 'field' }, el('label', { for: 'code-in' }, 'Code reçu'), el('input', { id: 'code-in', class: 'code', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '10' })),
      el('p', { class: 'err', id: 'code-err' }),
      el('button', { type: 'submit', class: 'btn go', id: 'code-ok' }, 'Valider'),
      el('p', null, el('button', { type: 'button', class: 'link soft', onclick: () => { step2.hidden = true; step1.hidden = false; } }, 'Changer d’adresse')));
    step1.addEventListener('submit', e => {
      e.preventDefault();
      const email = $('#em-in').value.trim(), err = $('#em-err');
      err.textContent = '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = 'Adresse e-mail invalide.'; return; }
      $('#em-send').disabled = true;
      loadAuth().then(a => a.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: location.origin + location.pathname } })).then(r => {
        $('#em-send').disabled = false;
        if (r.error) { err.textContent = /rate|seconds/i.test(r.error.message) ? 'Trop de demandes : réessaie dans une minute.' : 'Envoi impossible : ' + r.error.message; return; }
        emailTo = email;
        step1.hidden = true; step2.hidden = false;
        $('#code-msg').textContent = 'E-mail envoyé à ' + email + '. Tape le code reçu, ou ouvre le lien de l’e-mail sur ce téléphone.';
        $('#code-in').value = '';
        $('#code-in').focus();
      }, () => { $('#em-send').disabled = false; err.textContent = 'Connexion indisponible pour le moment.'; });
    });
    step2.addEventListener('submit', e => {
      e.preventDefault();
      const token = $('#code-in').value.replace(/\s/g, ''), err = $('#code-err');
      err.textContent = '';
      if (!/^\d{6,10}$/.test(token)) { err.textContent = 'Le code contient 6 chiffres ou plus.'; return; }
      $('#code-ok').disabled = true;
      authClient().verifyOtp({ email: emailTo, token, type: 'email' }).then(r => {
        $('#code-ok').disabled = false;
        if (r.error) { err.textContent = 'Code incorrect ou expiré.'; return; }
        closeModal();
      });
    });
    sh.append(step1, step2);
    setTimeout(() => $('#em-in').focus(), 50);
  });
}
export function signOut() {
  const a = authClient();
  (a ? a.signOut() : Promise.resolve()).then(() => { N.session = null; N.player = null; toast('Déconnecté. Ta progression reste sur ce téléphone.'); sync(true); app.refresh(); });
}
export function confirmDelete() {
  openModal(sh => {
    sh.append(el('h2', { id: 'm-title' }, 'Supprimer mes données ?'));
    sh.append(el('p', null, 'Tout sera effacé, en ligne et sur ce téléphone : pseudo, progression, scores, bonbons, rappels et messages. Tu disparaîtras des classements, et le jeu repartira du niveau 1. C’est définitif.'));
    const err = el('p', { class: 'err' });
    sh.append(err, el('div', { class: 'actions' }, el('div', { class: 'two' },
      el('button', { type: 'button', class: 'btn small danger', id: 'del-ok', onclick: function () {
        this.disabled = true;
        const go = () => api('delete').then(r => {
          if (r.status !== 200) { this.disabled = false; err.textContent = 'Suppression impossible pour le moment (pas de réseau ?) : réessaie.'; return; }
          const a = authClient(), done = () => { wipeLocal(); location.replace(location.pathname + '?supprime=1'); };
          Promise.all([a && N.session ? a.signOut({ scope: 'local' }).catch(() => null) : null, app.dropPush ? app.dropPush() : null]).then(done, done);
        });
        // sans compte sur ce téléphone (jamais connecté au serveur) : il n'y a que les données locales
        if (!online()) { wipeLocal(); location.replace(location.pathname + '?supprime=1'); return; }
        go();
      } }, 'Tout supprimer'),
      el('button', { type: 'button', class: 'btn small', onclick: closeModal }, 'Annuler'))));
  });
}
export function openContact(kind) {
  openModal(sh => {
    sh.append(el('h2', { id: 'm-title' }, kind === 'plus' ? 'Liloword+' : kind === 'droits' ? 'Mes données' : 'Nous écrire'));
    const f = el('form', { novalidate: true },
      el('p', null, kind === 'plus' ? 'Dis-nous comment tu veux payer (MTN Mobile Money, Orange Money…) : nous te répondons avec les instructions, puis Liloword+ est activé sur ton compte.'
        : kind === 'droits' ? 'Accès, rectification, suppression ou opposition : écris-nous ta demande. Nous répondons sous un mois.' : 'Une question, une idée, un mot refusé à tort, un bug ? Écris-nous.'),
      el('div', { class: 'field' }, el('label', { for: 'ct-mail' }, 'Ton e-mail (facultatif, pour te répondre)'), el('input', { id: 'ct-mail', type: 'email', autocomplete: 'email', maxlength: '200' })),
      el('div', { class: 'field' }, el('label', { for: 'ct-body' }, 'Message'), el('textarea', { id: 'ct-body', rows: '5', maxlength: '3000' })),
      el('p', { class: 'err', id: 'ct-err' }),
      el('button', { type: 'submit', class: 'btn go', id: 'ct-ok' }, 'Envoyer'));
    f.addEventListener('submit', e => {
      e.preventDefault();
      const body = $('#ct-body').value.trim(), email = $('#ct-mail').value.trim(), err = $('#ct-err');
      err.textContent = '';
      if (body.length < 2) { err.textContent = 'Écris ton message.'; return; }
      $('#ct-ok').disabled = true;
      api('contact', { body, email: email || undefined, kind }).then(r => {
        $('#ct-ok').disabled = false;
        if (r.status !== 200) { err.textContent = r.error || 'Pas de réseau : réessaie.'; return; }
        closeModal();
        toast('Message envoyé. Merci !', 'good');
      });
    });
    sh.append(f);
  });
}
/* cadeaux venus du serveur (parrainage, équipe) */
export function receiveGifts(gifts) {
  api('claim', { ids: gifts.map(g => g.id) }).then(r => {
    if (r.status !== 200 || !r.gifts.length) return;
    const list = [];
    for (const g of r.gifts) {
      if (g.bonbons) list.push({ k: 'bonbons', n: g.bonbons });
      if (g.hints) list.push({ k: 'hint', n: g.hints });
      if (g.plus) list.push({ k: 'plus', n: g.plus });
    }
    state.claimed = (state.claimed || []).concat(r.gifts.map(g => g.id)).slice(-50);
    if (list.length) E.give(list);
    persist(true);
    openModal(sh => {
      sh.append(el('h2', { id: 'm-title' }, 'Un cadeau !'));
      r.gifts.forEach(g => sh.append(el('div', { class: 'gift' }, icon('i-gift'), el('span', null, el('b', null, g.why || 'Cadeau'),
        list.length ? ' : ' + E.giftTxt([g.bonbons ? { k: 'bonbons', n: g.bonbons } : null, g.hints ? { k: 'hint', n: g.hints } : null, g.plus ? { k: 'plus', n: g.plus } : null].filter(Boolean)) : ''))));
      sh.append(el('div', { class: 'actions' }, el('button', { type: 'button', class: 'btn go', onclick: closeModal }, 'Merci !')));
    });
    renderInv();
  });
}

/* ================= profil, statistiques et badges ================= */
export function renderProfile() {
  const box = $('#pf-box'), s = state.stats;
  box.textContent = '';
  box.append(el('h1', { class: 'h-board' }, N.player ? N.player.pseudo : 'Mon profil'));
  const stat = (v, l) => el('li', null, el('b', null, typeof v === 'number' ? nf(v) : v), el('span', null, l));
  box.append(el('ul', { class: 'stats' },
    stat(levelsDone(), 'niveaux'), stat(totalStars(), 'étoiles'), stat(gemsCount(), 'gemmes'), stat(medalsCount(3), 'médailles d’or'),
    stat(state.bestCombo, 'meilleur combo'), stat(state.bestStreak, 'plus longue série'), stat(s.dailies, 'défis du jour'), stat(s.courseBest, 'record de Course'),
    stat(s.words, 'mots joués'), stat(s.rare, 'mots rares'), stat(s.golds, 'mots dorés'), stat(s.hints, 'indices utilisés'),
    stat(duree(s.secs) || '0 s', 'temps de jeu'), stat(s.zen, 'parties zen'), stat(s.duelsWon + '/' + s.duels, 'duels gagnés'), stat(state.bonbons, 'bonbons')));
  const best = Object.keys(state.lv).filter(k => state.lv[k].t).sort((a, b) => state.lv[a].t - state.lv[b].t)[0];
  if (best) box.append(el('p', { class: 'sub-board' }, 'Meilleur temps : niveau ' + best + ' en ' + duree(state.lv[best].t) + '.'));
  box.append(el('h2', { class: 'h-sub' }, 'Badges'));
  box.append(el('ul', { class: 'badges' }, E.BADGES.map(b => el('li', { class: state.badges[b.id] ? 'on' : '' }, icon('i-badge'), el('span', null, b.label)))));
}

/* ================= boutique ================= */
export function renderShop() {
  const box = $('#sh-box');
  box.textContent = '';
  box.append(el('h1', { class: 'h-board' }, 'Boutique'),
    el('p', { class: 'wallet' }, icon('i-coin'), el('b', { class: 'js-bonbons' }, nf(state.bonbons)), ' bonbons'),
    el('p', { class: 'sub-board' }, 'Les bonbons se gagnent en jouant : étoiles, gemmes, mots rares et dorés, médailles, coffres, défis du jour. Les bonus au maximum deviennent des bonbons.'));
  const items = el('ul', { class: 'shop' });
  for (const it of E.SHOP) {
    items.append(el('li', null, icon(it.icon), el('span', null, it.label),
      el('button', { type: 'button', class: 'btn small go', 'data-buy': it.id, disabled: state.bonbons < it.price || !it.can() }, icon('i-coin'), String(it.price))));
  }
  box.append(items);
  if (app.adReady && app.adReady() && !E.plusActive()) box.append(el('button', { type: 'button', class: 'btn small', onclick: () => app.watchAd('bonbons', ok => { if (ok) { state.bonbons += 15; E.touchInv(); renderShop(); toast('+15 bonbons', 'good'); } }) }, icon('i-play'), 'Regarder une vidéo : 15 bonbons'));
  box.append(el('h2', { class: 'h-sub' }, 'Thèmes'));
  const skins = el('ul', { class: 'skins' });
  for (const sk of E.SKINS) {
    const own = E.owns(sk.id), on = state.settings.skin === sk.id;
    skins.append(el('li', { class: 'skin-' + sk.id + (on ? ' on' : '') }, el('span', { class: 'sw', 'aria-hidden': 'true' }, tiles('LILO')),
      el('span', null, el('b', null, sk.name), el('small', null, sk.desc)),
      on ? el('span', { class: 'tag' }, 'Choisi') : own ? el('button', { type: 'button', class: 'btn small', 'data-skin': sk.id }, 'Choisir')
        : sk.plus ? el('span', { class: 'tag' }, 'Liloword+') : el('button', { type: 'button', class: 'btn small go', 'data-buyskin': sk.id, disabled: state.bonbons < sk.price }, icon('i-coin'), String(sk.price))));
  }
  box.append(skins);
  box.append(el('div', { class: 'code-box plus' }, el('h2', null, icon('i-crown'), 'Liloword+'),
    el('ul', null, el('li', null, 'Vies illimitées'), el('li', null, 'Aucune publicité'), el('li', null, 'Tous les thèmes, et le thème Or'), el('li', null, 'Tu soutiens le jeu')),
    E.plusActive() ? el('p', { class: 'ok' }, 'Liloword+ est actif sur ton compte. Merci !')
      : el('button', { type: 'button', class: 'btn go', onclick: () => { ensureGuest(); openContact('plus'); } }, 'Demander Liloword+ (Mobile Money)')));
}
export function shopClick(t) {
  if (t.dataset.buy) { const it = E.SHOP.find(x => x.id === t.dataset.buy); if (it && E.buy(it)) { toast(it.label + ' : acheté !', 'good'); renderShop(); renderInv(); } return true; }
  if (t.dataset.buyskin) { const sk = E.SKINS.find(x => x.id === t.dataset.buyskin); if (sk && E.buy(sk)) { state.settings.skin = sk.id; persist(true); applySettings(); renderShop(); } return true; }
  if (t.dataset.skin) { state.settings.skin = t.dataset.skin; persist(true); applySettings(); renderShop(); return true; }
  return false;
}
export function openShopFor(what) {
  openModal(sh => {
    sh.append(el('h2', { id: 'm-title' }, 'Plus d’indice'));
    sh.append(el('p', null, 'Les coffres, les combos et le calendrier du défi du jour en donnent. Ou échange des bonbons : ' + E.SHOP[0].price + ' pour un indice (tu en as ' + state.bonbons + ').'));
    sh.append(el('div', { class: 'actions' },
      el('button', { type: 'button', class: 'btn go', disabled: state.bonbons < E.SHOP[0].price, onclick: () => { if (E.buy(E.SHOP[0])) { closeModal(); renderInv(); app.renderGame && app.renderGame(); } } }, icon('i-bulb'), 'Un indice : ' + E.SHOP[0].price + ' bonbons'),
      el('button', { type: 'button', class: 'btn small', onclick: closeModal }, 'Plus tard')));
  });
  void what;
}

/* ================= réglages ================= */
export function renderSettings() {
  const box = $('#st-box'), s = state.settings;
  box.textContent = '';
  box.append(el('h1', { class: 'h-board' }, 'Réglages'));
  const sw = (id, label, on, help) => el('div', { class: 'set' }, el('span', null, el('b', null, label), help ? el('small', null, help) : null),
    el('button', { type: 'button', class: 'switch', role: 'switch', id, 'aria-checked': String(!!on), 'aria-label': label }, el('span')));
  const choice = (name, label, opts, cur) => el('fieldset', { class: 'set choice' }, el('legend', null, label),
    el('div', { class: 'seg' }, opts.map(([v, t]) => el('button', { type: 'button', 'data-set': name, 'data-v': v, 'aria-pressed': String(String(cur) === String(v)) }, t))));
  box.append(sw('set-sound', 'Son', s.sound), sw('set-vib', 'Vibrations', s.vib),
    choice('text', 'Taille du texte', [[0, 'Normale'], [1, 'Grande'], [2, 'Très grande']], s.text),
    choice('theme', 'Couleurs', [['auto', 'Auto'], ['clair', 'Clair'], ['sombre', 'Sombre']], s.theme),
    choice('motion', 'Animations', [['auto', 'Normales'], ['reduit', 'Réduites']], s.motion));
  const n = s.notif;
  box.append(el('h2', { class: 'h-sub' }, 'Rappels'));
  box.append(sw('set-notif', 'Notifications', n.on, app.pushSupport && app.pushSupport() ? 'Défi du jour, série en danger, vies pleines.' : 'Pas disponibles ici' + (isIOS() ? ' : sur iPhone, ajoute d’abord Liloword à l’écran d’accueil.' : '.')));
  if (n.on) {
    const sel = el('select', { id: 'set-hour', 'aria-label': 'Heure du rappel' });
    for (let h = 7; h <= 22; h++) sel.append(el('option', { value: h, selected: h === n.hour }, h + ' h'));
    box.append(el('div', { class: 'set' }, el('span', null, el('b', null, 'Heure du rappel du défi')), sel));
    for (const [k, t] of [['jour', 'Défi du jour'], ['serie', 'Série en danger'], ['vies', 'Vies pleines']]) box.append(sw('set-k-' + k, t, n.kinds.includes(k)));
  }
  box.append(el('h2', { class: 'h-sub' }, 'Données'));
  box.append(sw('set-stats', 'Statistiques d’usage', s.stats, 'Niveaux réussis ou ratés, temps de chargement : pour régler la difficulté. Rattachées à ton compte de jeu, sans nom, sans cookie ni publicité.'));
  if (app.canInstall && app.canInstall()) box.append(el('button', { type: 'button', class: 'btn', id: 'set-install' }, icon('i-down'), 'Installer l’appli'));
  box.append(el('button', { type: 'button', class: 'btn small', onclick: () => app.replayTuto && app.replayTuto() }, 'Revoir le tutoriel'));
  box.append(el('p', { class: 'foot-note' }, 'Liloword · version ' + (C.version || '') + '. Définitions : Wiktionnaire (CC BY-SA 4.0).'));
}
export function settingsClick(t) {
  const s = state.settings;
  if (t.dataset.set) { s[t.dataset.set] = t.dataset.set === 'text' ? +t.dataset.v : t.dataset.v; persist(true); applySettings(); renderSettings(); track('settings', 0, { [t.dataset.set]: t.dataset.v }); return true; }
  switch (t.id) {
    case 'set-sound': s.sound = !s.sound; if (s.sound) sound('ok'); break;
    case 'set-vib': s.vib = !s.vib; break;
    case 'set-stats': s.stats = !s.stats; break;
    case 'set-notif': if (app.toggleNotif) app.toggleNotif(!s.notif.on); return true;
    case 'set-install': if (app.install) app.install(); return true;
    default:
      if (/^set-k-/.test(t.id)) { const k = t.id.slice(6), a = s.notif.kinds; s.notif.kinds = a.includes(k) ? a.filter(x => x !== k) : a.concat(k); persist(true); if (app.updateNotif) app.updateNotif(); renderSettings(); return true; }
      return false;
  }
  persist(true);
  renderSettings();
  return true;
}

/* ================= duels ================= */
export function renderDuel() {
  const box = $('#du-box');
  box.textContent = '';
  box.append(el('h1', { class: 'h-board' }, 'Duels'),
    el('p', { class: 'sub-board' }, 'Lance une échelle à un ami : vous jouez la même, le chemin le plus court gagne, puis le plus rapide. Le temps est mesuré par le serveur.'),
    el('button', { type: 'button', class: 'btn go', id: 'du-new' }, icon('i-swords'), 'Défier un ami'));
  const f = el('form', { class: 'join', novalidate: true }, el('div', { class: 'field' }, el('label', { for: 'du-code' }, 'Tu as reçu un code ?'),
    el('input', { id: 'du-code', class: 'code', maxlength: '6', autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false' })), el('button', { type: 'submit', class: 'btn small' }, 'Jouer ce duel'));
  f.addEventListener('submit', e => { e.preventDefault(); const c = $('#du-code').value.trim().toUpperCase(); if (/^[A-Z0-9]{6}$/.test(c)) openDuel(c); else toast('Le code a 6 lettres ou chiffres.', 'bad'); });
  box.append(f);
  if (state.duels.length) {
    box.append(el('h2', { class: 'h-sub' }, 'Mes duels'));
    const ul = el('ul', { class: 'duels' });
    for (const d of state.duels.slice().reverse().slice(0, 20)) ul.append(el('li', null, el('button', { type: 'button', 'data-duel': d.code }, el('b', null, d.a + ' → ' + d.b), el('small', null, 'Code ' + d.code + (d.res ? ' · ' + d.res : '')))));
    box.append(ul);
  }
}
export function newDuel() {
  if (!navigator.onLine) { toast('Il faut Internet pour lancer un duel.', 'bad'); return; }
  ensureGuest().then(() => api('duel_new')).then(r => {
    if (r.status !== 200) { toast(r.error || 'Pas de réseau : réessaie.', 'bad'); return; }
    state.duels.push({ code: r.code, a: r.a, b: r.b, par: r.par, at: Date.now() });
    state.duels = state.duels.slice(-30);
    state.stats.duels++;
    persist(true);
    track('duel_new', 0);
    shareText('Liloword · je te défie : passe de ' + r.a + ' à ' + r.b + ' en changeant une lettre à la fois. Le plus court gagne !', C.site + '?duel=' + r.code);
    openDuel(r.code);
  });
}
export function openDuel(code) {
  ensureGuest().then(() => api('duel', { code })).then(r => {
    if (r.status !== 200) { toast(r.error || 'Duel introuvable.', 'bad'); return; }
    if (!state.duels.some(d => d.code === code)) { state.duels.push({ code, a: r.a, b: r.b, par: r.par, at: Date.now() }); state.stats.duels++; persist(true); }
    const mine = r.results.find(x => x.me);
    openModal(sh => {
      sh.append(el('h2', { id: 'm-title' }, 'Duel ' + code));
      sh.append(el('p', { class: 'line' }, 'Passe de ', el('b', null, r.a), ' à ', el('b', null, r.b), ' (objectif ' + r.par + ')' + (r.creator ? ' · lancé par ' + r.creator : '') + '.'));
      const res = el('div', { class: 'duel-res' });
      duelResults(res, r);
      sh.append(res);
      sh.append(el('div', { class: 'actions' },
        el('button', { type: 'button', class: 'btn go', onclick: () => { closeModal(); api('duel', { code, start: true }); startDuel(code, { a: r.a, b: r.b, par: r.par }); } }, icon('i-swords'), mine ? 'Rejouer (le meilleur compte)' : 'Jouer'),
        el('button', { type: 'button', class: 'btn small', onclick: () => shareText('Liloword · duel : passe de ' + r.a + ' à ' + r.b + ' !', C.site + '?duel=' + code) }, icon('i-share'), 'Partager le lien')));
    });
  });
}
export function duelResults(box, r) {
  if (!box) return;
  box.textContent = '';
  if (!r.results || !r.results.length) { box.append(el('p', { class: 'muted' }, 'Personne n’a encore joué ce duel.')); return; }
  const ol = el('ol', { class: 'ranks' });
  r.results.forEach((x, i) => ol.append(el('li', { class: 'rk' + (x.me ? ' me' : '') + (i < 3 ? ' top' : '') }, el('span', { class: 'p' }, String(i + 1)), el('span', { class: 'nm' }, x.pseudo),
    el('span', { class: 'v' }, plural(x.path, 'coup', 'coups'), x.secs !== null ? el('small', null, ' · ' + duree(x.secs)) : null))));
  box.append(ol);
  const me = r.results.findIndex(x => x.me);
  if (me === 0 && r.results.length > 1) {
    const d = state.duels.find(x => x.code === r.code);
    if (d && !d.won) { d.won = true; state.stats.duelsWon++; persist(true); }
  }
  const d = state.duels.find(x => x.code === r.code);
  if (d && me >= 0) { d.res = rankTxt(me + 1) + ' sur ' + r.results.length; persist(false); }
}
export { levelPair, G };
