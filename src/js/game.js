/* Liloword · la partie : niveaux (avec leurs règles), défi du jour, mode Zen, Course, Duel.
   Règles : case verrouillée, mot imposé, sans annulation, chrono, mot doré, boss. */
import { app, $, $$, el, icon, star, kc, plural, duree, mmss, sound, buzz, toast, openModal, closeModal, confetti, setText, tiles, rankTxt, dateLabel, C } from './util.js';
import { state, persist, keepForever, trimDays } from './store.js';
import { D, LW, solution, isWord, loadDict, loadPools } from './data.js';
import { N, api, send, track, online, ensureGuest, getJSON } from './net.js';
import * as E from './economy.js';

export let G = null;
export const game = () => G;
const MAX = LW.MAX_COUPS;

/* ---------- nouvelle partie ---------- */
function rulesOf(p) {
  const r = p.rules || {};
  return { lock: r.lock ? p.k : -1, via: r.via ? p.w : '', noundo: !!r.noundo, chrono: r.chrono || 0, gold: r.gold ? p.o : '', boss: !!r.boss };
}
export function levelPair(n, cur) {
  const lv = D.levels[n - 1];
  if (cur && cur.a) { const vi = LW.versionIndex(lv, cur.a, cur.b); if (vi >= 0) return Object.assign(LW.pick(lv, state.seed, 0), pickVi(lv, vi)); }
  return LW.pick(lv, state.seed, state.reveal[n] || 0);
}
function pickVi(lv, vi) { const v = lv.v[vi]; return { a: v.a, b: v.b, vi, k: lv.rules.lock ? v.k : -1, w: lv.rules.via ? v.w : '', o: lv.rules.gold ? v.o : '' }; }

export function newGame(mode, n, p, cur) {
  const r = mode === 'niveau' ? rulesOf(p) : { lock: -1, via: '', noundo: false, chrono: 0, gold: '', boss: false };
  G = {
    mode, n, key: p.key || null, code: p.code || null, a: p.a, b: p.b, par: p.par, L: p.a.length, diff: p.diff || 0, vi: p.vi || 0,
    limit: mode === 'niveau' ? !!p.limit : false, max: mode === 'niveau' && p.limit ? p.max : MAX, extra: 0, moves: 0,
    k: r.lock, w: r.via, o: r.gold, noundo: r.noundo, chrono: r.chrono, boss: r.boss,
    log: [p.a], chain: [p.a], changed: [-1], draft: p.a.split(''), sel: -1, hint: null, hints: 0,
    done: false, won: false, failed: false, gaveUp: false, timeUp: false,
    t0: (cur && cur.t0) || Date.now(), act: (cur && cur.act) || 0, run: 0, plusTime: (cur && cur.plusTime) || 0
  };
  const log = cur && (cur.log || cur.chain);
  if (Array.isArray(log)) {
    for (let i = 1; i < log.length; i++) {
      const w = log[i];
      if (w === LW.UNDO) { if (G.chain.length > 1 && !G.noundo) { G.chain.pop(); G.changed.pop(); G.log.push(w); } continue; }
      const pos = LW.diff(G.chain[G.chain.length - 1], w);
      if (pos < 0 || pos === G.k || !isWord(w) || G.chain.indexOf(w) >= 0 || w === G.b) break;
      G.chain.push(w); G.changed.push(pos); G.log.push(w); G.moves++;
    }
    G.draft = G.chain[G.chain.length - 1].split('');
  }
  if (cur && cur.extra > 0) { G.extra = cur.extra; G.max += cur.extra; }
  if (G.moves >= G.max) G.max = G.moves + 1;
  saveCur();
  return G;
}
/* la partie en cours est enregistrée à chaque coup : un niveau et un défi du jour peuvent attendre */
export function saveCur() {
  if (!G || G.mode === 'course' || G.mode === 'zen') return;
  const c = G.done ? null : { mode: G.mode, n: G.n, a: G.a, b: G.b, log: G.log.slice(), t0: G.t0, act: Math.round(elapsed()), extra: G.extra, plusTime: G.plusTime, code: G.code, key: G.key, par: G.par };
  if (G.mode === 'niveau') state.cur = c; else if (G.mode === 'jour') state.curDay = c; else if (G.mode === 'duel') state.curDuel = c;
  persist(false);
}
const hasMoves = c => !!c && ((c.log && c.log.length > 1) || (c.chain && c.chain.length > 1));
/* chrono de la partie : il ne tourne que quand la partie est à l'écran */
export function elapsed() { return G ? G.act + (G.run ? Date.now() - G.run : 0) : 0; }
export function clockRun() { if (G && !G.done && !G.run && app.current() === 'jeu' && !document.hidden) G.run = Date.now(); }
export function clockStop() { if (G && G.run) { G.act += Date.now() - G.run; G.run = 0; } }
export const timeLeft = () => G && G.chrono ? Math.max(0, G.chrono + G.plusTime - elapsed() / 1000) : 0;

/* ---------- lancer une partie ---------- */
function needDict(then) {
  if (D.dict) { then(); return; }
  toast('Chargement des mots…', '', 1500);
  loadDict().then(then, () => toast('Impossible de charger les mots : vérifie ta connexion.', 'bad'));
}
export function startLevel(n, force) {
  if (!D.levels || !D.levels[n - 1]) return;
  needDict(() => {
    const open = state.cur, c = open && open.n === n ? open : null;
    if (!c && !force && hasMoves(open) && D.levels[open.n - 1]) { confirmSwitch(open.n, n); return; }
    if (!c && !force && E.lives().n <= 0) { app.openNoLives(); return; }
    const p = Object.assign(levelPair(n, c), { limit: D.levels[n - 1].limit });
    newGame('niveau', n, p, c);
    if (online() && !c) api('start', { kind: 'niveau', n });
    track('lvl_start', n);
    app.go('jeu');
    if (app.intro) app.intro(G);
  });
}
function confirmSwitch(from, to) {
  openModal(sh => {
    sh.append(el('h2', { id: 'm-title' }, 'Niveau ' + from + ' en cours'));
    sh.append(el('p', null, 'Tu as commencé le niveau ' + from + '. Le laisser pour le niveau ' + to + ' compte comme un abandon : tu perds une vie.'));
    sh.append(el('div', { class: 'actions' },
      el('button', { type: 'button', class: 'btn go', onclick: () => { closeModal(); startLevel(from); } }, 'Reprendre le niveau ' + from),
      el('button', { type: 'button', class: 'btn small', id: 'switch-ok', onclick: () => { closeModal(); E.loseLife(); state.cur = null; persist(true); startLevel(to, true); } },
        'Jouer le niveau ' + to + ' (−1 vie)')));
  });
}
/* défi du jour : donné par le serveur le jour même ; gardé sur le téléphone pour la journée */
export function todayDay() { return LW.dayNumber(new Date(Date.now() + N.skew)); }
export function cachedDaily() { const d = state.daily; return d && d.day === todayDay() ? d : null; }
export function fetchDaily() {
  const t = todayDay();
  if (cachedDaily()) return Promise.resolve(cachedDaily());
  return getJSON('op=day&day=' + t).then(r => {
    if (r.status !== 200 || !r.a) return null;
    state.daily = { day: r.day, key: r.key, a: r.a, b: r.b, par: r.par };
    persist(false);
    if (app.current() === 'accueil' && app.renderHome) app.renderHome();
    return state.daily;
  });
}
export function startDaily() {
  needDict(() => fetchDaily().then(d => {
    if (!d) { toast('Le défi du jour vient du serveur : connecte-toi à Internet pour le recevoir.', 'bad', 5000); return; }
    const c = state.curDay && state.curDay.n === d.day ? state.curDay : null;
    newGame('jour', d.day, d, c);
    if (!c) ensureGuest().then(ok => { if (ok) api('start', { day: d.day }); });
    app.go('jeu');
    if (app.introMode) app.introMode('jour');
  }));
}
/* mode Zen : ni vies, ni coups permis ; des échelles au hasard, à la suite */
export function startZen() {
  needDict(() => loadPools().then(() => {
    const pool = D.duel.concat(D.course.filter(p => p.par >= 3)), i = Math.floor(Math.random() * pool.length), p = pool[i];
    newGame('zen', i, p, null);
    app.go('jeu');
    if (app.introMode) app.introMode('zen');
  }, () => toast('Impossible de charger les parties : vérifie ta connexion.', 'bad')));
}
/* Duel : la même échelle que l'ami qui a envoyé le lien */
export function startDuel(code, p) {
  needDict(() => {
    const c = state.curDuel && state.curDuel.code === code ? state.curDuel : null;
    newGame('duel', code, Object.assign({}, p, { code }), c);
    app.go('jeu');
  });
}

/* ---------- Course : le plus de parties en 3 minutes ---------- */
export let R = null;   // la course en cours
export function startCourse() {
  needDict(() => loadPools().then(() => {
    const go = srv => {
      const seed = srv && srv.seed ? srv.seed : Math.floor(Math.random() * 2147483646) + 1;
      R = { id: srv && srv.id, seed, set: LW.courseSet(D.course, seed, 80), i: 0, items: [], score: 0, solved: 0, secs: 180, t: 0, run: 0, done: false, ranked: !!(srv && srv.id) };
      nextCourse();
      app.go('jeu');
    };
    if (!navigator.onLine) { go(null); toast('Hors connexion : cette course ne comptera pas au classement.', '', 4000); return; }
    ensureGuest().then(() => api('course')).then(r => go(r.status === 200 ? r : null));
  }, () => toast('Impossible de charger les parties : vérifie ta connexion.', 'bad')));
}
export const courseLeft = () => R ? Math.max(0, R.secs - (R.t + (R.run ? Date.now() - R.run : 0)) / 1000) : 0;
function courseRun() { if (R && !R.done && !R.run) R.run = Date.now(); }
function courseStop() { if (R && R.run) { R.t += Date.now() - R.run; R.run = 0; } }
function nextCourse() {
  const p = D.course[R.set[R.i]];
  newGame('course', R.i, p, null);
  courseRun();
}
export function courseSkip() {
  if (!R || R.done) return;
  R.items.push(null);
  R.i++;
  if (R.i >= R.set.length) { endCourse(); return; }
  nextCourse();
  renderGame();
}
function endCourse() {
  if (!R || R.done) return;
  courseStop();
  R.done = true;
  if (G) { G.done = true; clockStop(); }
  const best = Math.max(state.stats.courseBest, R.score);
  state.stats.courseBest = best; state.stats.courses++;
  persist(true);
  track('course_end', R.score, { solved: R.solved });
  const sent = R.ranked ? api('course_end', { id: R.id, items: R.items }) : Promise.resolve(null);
  openModal(sh => {
    sh.append(el('h2', { id: 'm-title' }, 'Fin de la course !'));
    sh.append(el('div', { class: 'big-score' }, el('b', null, String(R.score)), el('span', null, 'points')));
    sh.append(el('p', { class: 'line' }, plural(R.solved, 'échelle réussie', 'échelles réussies') + ' en 3 minutes. Ton record : ' + best + ' points.'));
    const rk = el('p', { class: 'rank', id: 'course-rank' }, R.ranked ? 'Envoi du score…' : 'Course hors connexion : pas classée.');
    sh.append(rk);
    sh.append(el('div', { class: 'actions' },
      el('button', { type: 'button', class: 'btn go', onclick: () => { closeModal(); startCourse(); } }, icon('i-bolt'), 'Rejouer'),
      el('div', { class: 'two' },
        el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); app.rkTab('course'); app.go('classement'); } }, 'Classement'),
        el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); app.back('accueil'); } }, 'Accueil'))));
  }, { lock: true });
  sent.then(r => {
    const box = $('#course-rank');
    if (!box || !r) return;
    if (r.status !== 200) { box.textContent = r.error ? 'Score refusé : ' + r.error : 'Le serveur n’a pas pu enregistrer ce score.'; return; }
    box.textContent = r.hidden ? 'Score enregistré (compte en vérification).' : rankTxt(r.rank) + ' aujourd’hui, avec ' + r.best + ' points.';
  });
}

/* ---------- affichage ---------- */
const last = () => G.chain[G.chain.length - 1];
function changedPos() { const b = last(); for (let i = 0; i < G.L; i++) if (G.draft[i] !== b[i]) return i; return -1; }
const showMoves = () => G.mode !== 'niveau' || G.n >= 5;
const showTime = () => G.mode !== 'niveau' || G.n >= 6;
export function renderGame(o) {
  o = o || {};
  if (!G) return;
  const s = $('#s-game');
  s.style.setProperty('--L', String(G.L));
  s.classList.toggle('boss', G.boss);
  s.classList.toggle('zen', G.mode === 'zen');
  const title = G.mode === 'niveau' ? (G.boss ? 'Boss · niveau ' + G.n : 'Niveau ' + G.n) : G.mode === 'jour' ? 'Défi du jour' : G.mode === 'zen' ? 'Zen'
    : G.mode === 'course' ? 'Course' : 'Duel';
  setText($('#g-title'), title);
  const ch = $('#g-challenge');
  ch.textContent = '';
  ch.append('Passe de ', el('b', null, G.a), ' à ', el('b', null, G.b));
  renderChips();
  renderLadder(o.newRow);
  renderCurrent(o.animPos);
  renderTarget();
  renderFoot();
  $('#btn-undo').hidden = G.noundo;
  $('#btn-undo').disabled = G.done || G.chain.length < 2;
  $('#btn-hint').disabled = G.done;
  $('#btn-hint').hidden = G.mode === 'course';
  $('#btn-skip').hidden = G.mode !== 'course';
  setText($('#hint-count'), G.mode === 'zen' ? '∞' : String(state.hints));
  renderKeys();
  const sc = $('#g-scroll');
  requestAnimationFrame(() => { sc.scrollTop = sc.scrollHeight; });
}
function renderChips() {
  const box = $('#g-chips');
  box.textContent = '';
  if (G.mode === 'niveau') {
    const d = D.levels[G.n - 1];
    box.append(el('span', { class: 'chip diff', title: 'Difficulté : elle monte à chaque niveau' }, icon('i-chart'), 'Difficulté ' + d.diff));
  }
  if (G.boss) box.append(el('span', { class: 'chip boss' }, icon('i-crown'), 'Boss'));
  if (G.w) {
    const done = G.chain.indexOf(G.w) >= 0;
    box.append(el('button', { type: 'button', class: 'chip via' + (done ? ' done' : ''), 'data-rule': 'passage', 'aria-label': 'Mot imposé : ' + G.w + (done ? ', traversé' : '') },
      icon('i-via'), 'Passe par ', el('b', null, G.w)));
  }
  if (G.k >= 0) box.append(el('button', { type: 'button', class: 'chip lock', 'data-rule': 'verrou' }, icon('i-lock'), 'Case ' + (G.k + 1) + ' verrouillée'));
  if (G.noundo) box.append(el('button', { type: 'button', class: 'chip noundo', 'data-rule': 'sans' }, icon('i-noundo'), 'Sans annulation'));
  if (G.chrono) box.append(el('button', { type: 'button', class: 'chip chrono', 'data-rule': 'chrono' }, icon('i-timer'), 'Chrono'));
  if (G.o) {
    const done = G.chain.indexOf(G.o) >= 0;
    box.append(el('button', { type: 'button', class: 'chip gold' + (done ? ' done' : ''), 'data-rule': 'or', 'aria-label': 'Mot doré (bonus) : ' + G.o + (done ? ', trouvé' : '') },
      icon('i-coin'), 'Mot doré ', el('b', null, G.o)));
  }
  box.hidden = !box.children.length;
}
function renderFoot() {
  const left = G.max - G.moves, mv = $('#g-moves');
  mv.hidden = !showMoves();
  setText(mv, G.limit ? G.moves + '/' + G.max + ' coups' : plural(G.moves, 'coup', 'coups'));
  mv.className = G.limit && !G.won ? (left <= 1 ? 'last' : left <= 2 ? 'warn' : '') : '';
  mv.setAttribute('aria-label', G.limit ? G.moves + ' coups joués sur ' + G.max + ' permis' : plural(G.moves, 'coup joué', 'coups joués'));
  const tm = $('#g-time');
  tm.hidden = !showTime() && !G.chrono;
  tickGame();
  setText($('#g-goal'), 'objectif ' + G.par);
}
/* chaque seconde : seulement ce qui change (temps, chrono, course) */
export function tickGame() {
  if (!G) return;
  const tm = $('#g-time');
  if (R && G.mode === 'course') {
    const s = courseLeft();
    setText(tm, mmss(s));
    tm.className = s <= 15 ? 'last' : '';
    setText($('#g-title'), 'Course · ' + R.score + ' pts');
    if (s <= 0 && !R.done) endCourse();
    return;
  }
  if (G.chrono) {
    const s = timeLeft();
    setText(tm, mmss(Math.ceil(s)));
    tm.className = s <= 10 ? 'last' : s <= 30 ? 'warn' : '';
    tm.setAttribute('aria-label', 'Temps restant');
    if (s <= 0 && !G.done) timeUp();
    return;
  }
  setText(tm, mmss(elapsed() / 1000));
}
function rowEl(i, isNew) {
  const w = G.chain[i];
  const r = el('li', { class: 'row' + (i === 0 ? ' first' : '') + (isNew ? ' new' : '') + (w === G.w ? ' via' : '') + (w === G.o ? ' gold' : '') });
  const btn = el('button', { type: 'button', class: 'word', 'data-def': w, 'aria-label': (i ? 'Coup ' + i + ' : ' : 'Départ : ') + w + '. Toucher pour la définition.' });
  if (i > 0) r.append(el('span', { class: 'n', 'aria-hidden': 'true' }, String(i)));
  for (let k = 0; k < w.length; k++) btn.append(el('span', { class: 'c ' + kc(w[k]) + (k === G.changed[i] ? ' u' : '') + (k === G.k ? ' lk' : ''), 'aria-hidden': 'true' }, w[k]));
  r.append(btn);
  return r;
}
function renderLadder(newRow) {
  const lad = $('#g-ladder'), upto = G.chain.length - 1;
  lad.textContent = '';
  for (let i = 0; i < upto; i++) lad.append(rowEl(i, newRow && i === upto - 1));
}
export function renderCurrent(animPos) {
  const cur = $('#g-current');
  cur.textContent = '';
  cur.hidden = G.won;
  $('#g-gap').hidden = G.won;
  if (G.won) return;
  const b = last();
  for (let i = 0; i < G.L; i++) {
    const letter = G.draft[i], hinted = G.hint && G.hint.pos === i, locked = i === G.k;
    const cls = 'cell ' + kc(letter) + (i === G.sel ? ' sel' : '') + (letter !== b[i] ? ' changed' : '') + (letter === G.b[i] ? ' match' : '') + (hinted ? ' hint' : '') + (locked ? ' locked' : '');
    const lab = 'Lettre ' + (i + 1) + ' : ' + letter + (locked ? ', verrouillée' : '') + (letter === G.b[i] ? ', bien placée' : '') + (i === G.sel ? ', sélectionnée' : '') + (hinted ? ', à changer' : '');
    const c = el('button', { type: 'button', class: cls, 'data-pos': i, 'aria-label': lab, 'aria-pressed': String(i === G.sel), disabled: G.done });
    c.append(el('span', { class: 'l' + (i === animPos ? ' write' : '') }, letter));
    if (locked) c.append(icon('i-lock', 'ic lkc'));
    cur.append(c);
  }
}
function renderTarget() {
  const t = $('#g-target');
  t.textContent = '';
  t.classList.toggle('won', G.won);
  t.append(el('span', { class: 'sr' }, 'Mot à atteindre : ' + G.b + (G.won ? ', atteint' : '')));
  const btn = el('button', { type: 'button', class: 'word target', 'data-def': G.b, 'aria-label': 'Définition de ' + G.b });
  for (let i = 0; i < G.L; i++) btn.append(el('span', { class: 'c', 'aria-hidden': 'true' }, G.b[i]));
  t.append(btn);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  svg.setAttribute('class', 'circle'); svg.setAttribute('viewBox', '0 0 200 60'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', 'M26 37 C 9 20, 58 5, 104 6 C 150 7, 195 15, 192 32 C 189 50, 128 57, 86 55 C 44 53, 7 45, 12 29 C 15 19, 31 12, 48 9');
  p.setAttribute('pathLength', '100');
  svg.append(p);
  t.append(svg);
}
export function buildKeyboard() {
  const k = $('#g-kbd');
  k.textContent = '';
  ['AZERTYUIOP', 'QSDFGHJKLM'].forEach(row => {
    const r = el('div', { class: 'kbd-row' });
    row.split('').forEach(c => r.append(el('button', { type: 'button', class: 'key', 'data-k': c }, c)));
    k.append(r);
  });
  const r3 = el('div', { class: 'kbd-row' });
  r3.append(el('button', { type: 'button', class: 'key wide', id: 'key-del', 'aria-label': 'Effacer' }, icon('i-bksp')));
  'WXCVBN'.split('').forEach(c => r3.append(el('button', { type: 'button', class: 'key', 'data-k': c }, c)));
  r3.append(el('button', { type: 'button', class: 'key ok', id: 'key-ok' }, 'Valider'));
  k.append(r3);
}
function renderKeys() {
  const off = !G || G.done;
  $('#key-ok').disabled = off || changedPos() < 0;
  $$('#g-kbd .key').forEach(b => { if (b.id !== 'key-ok') b.disabled = off; });
}
let noteT = 0;
export function note(msg, good) {
  const n = $('#g-note'), board = $('#g-board'), cur = $('#g-current');
  n.textContent = msg;
  n.classList.toggle('good', !!good);
  const br = board.getBoundingClientRect();
  let top = 12;
  if (!cur.hidden) {
    const cr = cur.getBoundingClientRect();
    top = cr.top - br.top - n.offsetHeight - 6;
    if (top < 8) top = Math.min(cr.bottom - br.top + 6, br.height - n.offsetHeight - 44);
  }
  n.style.top = Math.max(8, top) + 'px';
  n.style.bottom = 'auto';
  n.classList.add('on');
  clearTimeout(noteT);
  noteT = setTimeout(() => n.classList.remove('on'), 2800);
}
export function hideNote() { clearTimeout(noteT); $('#g-note').classList.remove('on'); }
function shake() { const c = $('#g-current'); c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake'); }

/* ---------- jouer ---------- */
export function selectCell(i) {
  if (!G || G.done) return;
  if (i === G.k) { note('Cette case est verrouillée : sa lettre ne change jamais.'); shake(); buzz(); return; }
  G.sel = G.sel === i ? -1 : i;
  hideNote();
  renderCurrent();
  if (app.tuto) app.tuto('cell', i);
}
export function typeKey(k) {
  if (!G || G.done) return;
  if (G.sel < 0) {
    const ch = changedPos();
    if (ch < 0) { note('Touche d’abord la lettre à changer.'); return; }
    G.sel = ch;
  }
  const b = last();
  for (let i = 0; i < G.L; i++) if (i !== G.sel) G.draft[i] = b[i];
  if (G.draft[G.sel] === k) { renderCurrent(); renderKeys(); return; }
  G.draft[G.sel] = k;
  hideNote();
  sound('write');
  renderCurrent(G.sel);
  renderKeys();
  if (app.tuto) app.tuto('key', k);
}
export function erase() {
  if (!G || G.done) return;
  const b = last(), pos = G.sel >= 0 && G.draft[G.sel] !== b[G.sel] ? G.sel : changedPos();
  if (pos < 0) return;
  const cell = $('#g-current [data-pos="' + pos + '"]');
  if (cell) {
    const sp = el('span', { class: 'sponge', 'aria-hidden': 'true' });
    sp.style.left = cell.offsetLeft + 'px';
    sp.style.top = (cell.offsetTop + cell.offsetHeight * 0.28) + 'px';
    $('#g-current').append(sp);
    setTimeout(() => sp.remove(), 380);
  }
  sound('erase');
  G.draft[pos] = b[pos];
  G.sel = pos;
  setTimeout(() => { if (G && !G.done) { renderCurrent(); renderKeys(); } }, 150);
}
export function validate() {
  if (!G || G.done) return;
  const b = last(), w = G.draft.join(''), pos = LW.diff(b, w);
  if (pos < 0) { note('Change une lettre, puis valide.'); return; }
  if (pos === G.k) { note('Cette case est verrouillée.'); shake(); return; }
  if (!isWord(w)) { note('« ' + w + ' » n’est pas dans le dictionnaire.'); shake(); sound('bad'); buzz(); return; }
  if (G.chain.indexOf(w) >= 0) { note('« ' + w + ' » est déjà écrit plus haut.'); shake(); sound('bad'); buzz(); return; }
  if (w === G.b && G.w && G.chain.indexOf(G.w) < 0) { note('Passe d’abord par « ' + G.w + ' », puis arrive à ' + G.b + '.'); shake(); sound('bad'); buzz(); return; }
  G.chain.push(w); G.changed.push(pos); G.log.push(w); G.moves++;
  G.sel = -1; G.hint = null;
  hideNote();
  if (app.tuto) app.tuto('ok', w);
  if (w === G.b) { win(); return; }
  if (G.moves >= G.max) { fail('coups'); return; }
  saveCur();
  sound(w === G.o ? 'coin' : 'ok');
  renderGame({ newRow: true, animPos: -1 });
  const left = G.max - G.moves;
  if (w === G.w) note('Mot imposé traversé : maintenant, vers ' + G.b + ' !', true);
  else if (w === G.o) note('Mot doré trouvé : +5 bonbons à l’arrivée !', true);
  else if (G.limit && left <= 2) note(left === 1 ? 'Dernier coup !' : 'Plus que 2 coups !');
}
export function undo() {
  if (!G || G.done || G.chain.length < 2) return;
  if (G.noundo) { note('Niveau sans annulation : chaque mot est définitif.'); return; }
  G.chain.pop(); G.changed.pop();
  G.log.push(LW.UNDO);
  G.draft = last().split('');
  G.sel = -1; G.hint = null;
  saveCur();
  sound('erase');
  renderGame();
  if (!state.seen.undo) { state.seen.undo = 1; persist(false); note('Mot annulé : il reste compté dans les coups permis, pas dans les étoiles.'); }
}
export function useHint() {
  if (!G || G.done) return;
  const b = last(), path = solution(b, G, new Set(G.chain));
  if (!path) { note(G.noundo ? 'Ce mot ne mène plus au but : recommence le niveau.' : 'Ce mot ne mène plus au but : annule le dernier coup.'); return; }
  const next = path[1], pos = LW.diff(b, next);
  if (G.hint && G.hint.word === next && G.hint.stage === 1) {
    G.hint.stage = 2;
    G.draft = b.split('');
    G.draft[pos] = next[pos];
    G.sel = pos;
    sound('hint');
    renderCurrent(pos); renderKeys();
    note('Valide pour écrire « ' + next + ' ».', true);
    return;
  }
  if (G.mode !== 'zen') {
    if (state.hints <= 0) { app.openShopFor ? app.openShopFor('hint') : note('Plus d’indice.'); return; }
    state.hints--;
    state.stats.hints++;
    persist(true);
  }
  G.hints++;
  track('hint', G.mode === 'niveau' ? G.n : null);
  G.hint = { word: next, pos, stage: 1 };
  G.draft = b.split('');
  G.sel = pos;
  sound('hint');
  renderGame();
  note('Change cette lettre. Touche encore l’ampoule pour la voir.', true);
}

/* ---------- victoire ---------- */
function win() {
  const g = G, path = g.chain.length - 1, st = LW.stars(path, g.par), gem = LW.gem(path, g.par);
  clockStop();
  g.done = true; g.won = true;
  const secs = Math.max(1, Math.round(elapsed() / 1000)), gifts = [], earned = [];
  let record = false, combo = 0, comboLost = false, unranked = false, surplus = null, medal = 0, newBadges = [];
  const rare = D.common ? LW.rareWords(g.chain, D.common) : 0, gold = !!g.o && g.chain.indexOf(g.o) >= 0;
  state.stats.words += g.moves; state.stats.wins++; state.stats.secs += secs;
  if (g.mode === 'course') {
    const pts = 10 * st + 5 * g.par;
    R.score += pts; R.solved++;
    R.items.push({ log: g.log.join(' '), t: Math.round((R.t + (R.run ? Date.now() - R.run : 0)) / 1000) });
    R.i++;
    sound('win');
    persist(false);
    if (R.i >= R.set.length) { endCourse(); return; }
    toast('+' + pts + ' points', 'good', 900);
    setTimeout(() => { if (R && !R.done && G === g) { nextCourse(); renderGame(); } }, 450);
    renderGame();
    return;
  }
  if (g.mode === 'niveau') {
    const old = state.lv[g.n], better = !old || path < old.m;
    medal = LW.medal(secs, g.par);
    if (g.n % 10 === 0 && !state.chests[g.n]) {
      state.chests[g.n] = 1; state.stats.chests++;
      gifts.push({ why: g.n % 50 === 0 ? 'Grand coffre du boss' : 'Coffre du niveau ' + g.n, list: E.chestGift(g.n) });
      track('chest', g.n);
    }
    // combo : nouveau niveau en 3 étoiles, ou ancien niveau amélioré jusqu'à 3 étoiles
    if (st === 3 && (!old || old.s < 3)) {
      combo = ++state.combo;
      state.bestCombo = Math.max(state.bestCombo, combo);
      const cg = E.comboGift(combo);
      if (cg) { gifts.push({ why: 'Combo ×' + combo, list: cg }); state.stats.combos++; track('combo', combo); }
    } else if (!old) { comboLost = state.combo >= 2; state.combo = 0; }
    record = !!(old && old.t && secs < old.t);
    const reward = E.levelReward({ fresh: !old, stars: st, gem, newGem: gem && !(old && old.gem), rare, gold, medal, oldMedal: old ? old.md : 0 });
    let bon = 0;
    for (const [, n] of reward) bon += n;
    if (bon) { gifts.push({ why: 'Bonbons gagnés', list: [{ k: 'bonbons', n: bon }], detail: reward.map(x => x[0] + ' +' + x[1]).join(', ') }); }
    if (gem && !(old && old.gem)) state.stats.gems++;
    if (gold) state.stats.golds++;
    state.stats.rare += rare;
    if (medal > (old && old.md || 0)) state.stats.medals++;
    state.lv[g.n] = {
      m: better ? path : old.m, s: Math.max(st, old ? old.s : 0), c: better ? g.chain.join(' ') : old.c, g: better ? g.log.join(' ') : (old.g || old.c),
      t: old && old.t ? Math.min(old.t, secs) : secs, gem: gem || !!(old && old.gem), md: Math.max(medal, old && old.md || 0)
    };
    unranked = (state.reveal[g.n] || 0) > 0;
    if (state.cur && state.cur.n === g.n) state.cur = null;
  } else if (g.mode === 'jour') {
    const od = state.days[g.key];
    unranked = !!(od && od.gave);
    if (!od || (!od.m && !od.gave)) {   // premier défi réussi aujourd'hui : la série continue, et le cadeau du calendrier
      const s = state.streak;
      s.n = s.last === g.n - 1 ? s.n + 1 : s.last === g.n ? s.n : 1;
      s.last = g.n;
      state.bestStreak = Math.max(state.bestStreak, s.n);
      state.stats.dailies++;
      const dbl = app.giftDouble ? app.giftDouble() : false;
      gifts.push({ why: 'Cadeau du jour ' + (((s.n - 1) % 7) + 1) + '/7 (série de ' + plural(s.n, 'jour', 'jours') + ')' + (dbl ? ' · doublé !' : ''), list: E.dailyGift(s.n, dbl) });
    }
    record = !!(od && od.p && secs < od.p);
    if (!od || !od.m || path < od.m) state.days[g.key] = { m: path, s: st, p: od && od.p ? Math.min(od.p, secs) : secs, c: g.chain.join(' '), gave: unranked || undefined };
    else if (secs < (od.p || 1e9)) od.p = secs;
    state.curDay = null;
    trimDays();
    track('daily_win', g.n, { path, secs });
  } else if (g.mode === 'zen') {
    state.stats.zen++;
    const today = todayDay();
    state.zenDay = state.zenDay && state.zenDay.d === today ? state.zenDay : { d: today, n: 0 };
    if (state.zenDay.n < 20) { state.zenDay.n++; gifts.push({ why: 'Partie zen', list: [{ k: 'bonbons', n: 1 }] }); }
    track('zen_win', g.par);
  } else if (g.mode === 'duel') {
    state.curDuel = null;
    track('duel_end', path);
  }
  const all = [];
  for (const x of gifts) all.push(...x.list);
  if (all.length) surplus = E.give(all);
  newBadges = E.checkBadges();
  state.invAt = Date.now();
  saveCur();
  persist(true);
  keepForever();
  sound('win');
  renderGame();
  const res = { g, path, stars: st, gem, secs, gifts, record, combo, comboLost, unranked, surplus, medal, rare, gold, badges: newBadges };
  confetti();
  if (g.mode === 'niveau') track('lvl_win', g.n, { path, moves: g.moves, secs, hints: g.hints, extra: g.extra, st });
  let sent = null;
  if (g.mode === 'niveau' || g.mode === 'jour') {
    const item = { op: 'submit', kind: g.mode, log: g.log.join(' '), secs };
    if (g.mode === 'niveau') item.n = g.n; else { item.day = g.n; item.gave = unranked || undefined; }
    sent = ensureGuest().then(() => send(item));
  } else if (g.mode === 'duel') sent = ensureGuest().then(() => api('duel_end', { code: g.code, log: g.log.join(' ') }));
  setTimeout(() => { if (G === g) openEnd(res, sent); }, 950);
}
/* ---------- échec : plus de coups, ou temps écoulé ---------- */
function fail(why) {
  const g = G;
  clockStop();
  g.done = true; g.failed = true; g.timeUp = why === 'temps';
  g.comboWas = state.combo;
  if (g.mode === 'niveau') { E.loseLife(); state.stats.fails++; track('lvl_fail', g.n, { why, moves: g.moves, secs: Math.round(elapsed() / 1000) }); }
  saveCur();
  sound('bad'); buzz(60);
  renderGame();
  setTimeout(() => { if (G === g) openFail(g); }, 450);
}
function timeUp() { if (G && !G.done) { note('Temps écoulé !'); fail('temps'); } }
function openFail(g) {
  openModal(sh => {
    sh.append(el('h2', { id: 'm-title' }, g.timeUp ? 'Temps écoulé !' : 'Plus de coups !'));
    if (g.mode !== 'niveau') {
      sh.append(el('p', null, 'Tu as joué les ' + g.max + ' coups permis. Recommence : seul ton meilleur résultat compte.'));
      sh.append(el('div', { class: 'actions' }, el('div', { class: 'two' },
        el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); restartGame(true); } }, 'Recommencer'),
        el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); leaveGame(); } }, 'Accueil'))));
      return;
    }
    sh.append(el('p', null, (g.timeUp ? 'Le temps du niveau ' + g.n + ' est écoulé' : 'Les ' + g.max + ' coups du niveau ' + g.n + ' sont joués') + (E.plusActive() ? '.' : ' : tu perds une vie.')));
    if (state.plus > 0) {
      sh.append(el('button', { type: 'button', class: 'btn go boost', id: 'fail-plus', onclick: () => { closeModal(); useBoost(); } },
        icon('i-plus3'), el('span', null, g.timeUp ? 'Rallonge : +30 secondes' : 'Rallonge : +3 coups', el('small', null, 'Tu en as ' + state.plus + '. Ta vie est rendue.'))));
    } else {
      sh.append(el('button', { type: 'button', class: 'btn boost', onclick: () => { closeModal(); app.go('boutique'); } }, icon('i-shop'),
        el('span', null, 'Acheter une rallonge', el('small', null, E.SHOP[1].price + ' bonbons · tu en as ' + state.bonbons))));
    }
    if (app.adReady && app.adReady() && !E.plusActive()) sh.append(el('button', { type: 'button', class: 'btn small', onclick: () => app.watchAd('rallonge', ok => { if (ok) { state.plus++; closeModal(); useBoost(); } }) }, icon('i-play'), 'Regarder une vidéo : une rallonge'));
    sh.append(livesLine());
    sh.append(el('div', { class: 'actions' }, el('div', { class: 'two' },
      el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); startLevel(g.n); } }, 'Réessayer'),
      el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); leaveGame(); } }, 'Niveaux'))));
  }, { lock: true });
}
export function livesLine() {
  const L = E.lives(), p = el('p', { class: 'lives-line' }, icon('i-heart', 'ic fill'));
  if (E.plusActive()) p.append(el('span', null, 'Liloword+ : vies illimitées.'));
  else if (L.n) p.append(el('span', null, 'Il te reste ' + plural(L.n, 'vie', 'vies') + '.'));
  else p.append(el('span', null, 'Plus de vies : la prochaine revient dans ', el('b', { class: 'js-timer' }, mmss(E.nextLifeMs() / 1000)), '.'));
  return p;
}
/* rallonge : +3 coups (ou +30 s au chrono) ; après un échec, la vie perdue est rendue et la partie continue */
export function useBoost() {
  const g = G;
  if (!g || g.mode !== 'niveau' || g.won || g.gaveUp || state.plus <= 0) return;
  state.plus--;
  state.stats.boosts++;
  if (g.chrono && (g.timeUp || timeLeft() < 30)) g.plusTime += 30; else { g.extra += E.PLUS; g.max += E.PLUS; }
  if (g.failed) {
    g.failed = false; g.done = false; g.timeUp = false;
    if (!E.plusActive()) { const L = E.settleLives(); L.n = Math.min(E.LMAX, L.n + 1); }
    state.combo = g.comboWas || 0;
  }
  E.touchInv();
  saveCur();
  renderGame();
  clockRun();
  sound('hint');
  track('boost', g.n);
  note(g.plusTime && g.chrono ? 'Rallonge : +30 secondes !' : 'Rallonge : +3 coups !', true);
}
/* recommencer : gratuit hors niveaux ; pour un niveau commencé, une vie (déjà payée si la partie est perdue) */
export function restartGame(free) {
  const g = G;
  if (!g) return;
  if (g.mode === 'niveau') {
    if (!free && g.moves > 0 && !g.done) E.loseLife();
    state.cur = null;
    persist(true);
    if (E.lives().n <= 0) { app.openNoLives(); return; }   // même après une partie finie : il faut une vie pour rejouer
    startLevel(g.n, true);
  } else if (g.mode === 'zen') startZen();
  else if (g.mode === 'course') startCourse();
  else {
    newGame(g.mode, g.n, { a: g.a, b: g.b, par: g.par, key: g.key, code: g.code }, { t0: g.t0, act: elapsed() });
    renderGame();
    clockRun();
  }
}
/* une case par mot joué : vert = une lettre de plus à sa place, jaune = détour, blanc = mot annulé */
function fit(w, b) { let k = 0; for (let i = 0; i < w.length; i++) if (w[i] === b[i]) k++; return k; }
export function shareGrid(g) {
  const marks = [], stack = [{ w: g.a, i: -1 }];
  g.log.slice(1).forEach(w => {
    if (w === LW.UNDO) { const top = stack.pop(); if (top && top.i >= 0) marks[top.i] = '⬜'; return; }
    marks.push(fit(w, g.b) > fit(stack[stack.length - 1].w, g.b) ? '🟩' : '🟨');
    stack.push({ w, i: marks.length - 1 });
  });
  return marks.join('');
}
export let lastShare = '';
export function shareText(text, url) {
  lastShare = text;
  if (navigator.share) { navigator.share({ title: 'Liloword', text, url }).catch(() => { /* partage annulé */ }); track('share', 0); return; }
  if (navigator.clipboard) navigator.clipboard.writeText(text + '\n' + url).then(() => toast('Copié : colle-le où tu veux.', 'good'), () => toast(text));
  else toast(text);
}
function shareDaily(g, res) {
  let stars = '';
  for (let k = 0; k < 3; k++) stars += k < res.stars ? '★' : '☆';
  const s = state.streak.n;
  shareText('Liloword · défi du ' + dateLabel(g.key) + '\n' + shareGrid(g) + '\n' + plural(res.path, 'coup', 'coups') + ' (objectif ' + g.par + ') ' + stars + ' · ' + mmss(res.secs)
    + (s > 1 ? '\nSérie : ' + s + ' jours' : ''), C.site + '?go=defi' + (state.refCode ? '&parrain=' + state.refCode : ''));
}
export function pathEl(chain, opts) {
  const p = el('div', { class: 'path' });
  chain.forEach((w, i) => {
    if (i) p.append(el('span', { class: 'arrow', 'aria-hidden': 'true' }, '→'));
    p.append(el('button', { type: 'button', class: (i === 0 ? 's' : i === chain.length - 1 && (!opts || !opts.open) ? 't' : 'p0') + (opts && w === opts.w ? ' via' : ''), 'data-def': w }, w));
  });
  return p;
}
function medalEl(m) {
  return el('span', { class: 'medal m' + m }, icon('i-medal'), ['', 'Bronze', 'Argent', 'Or'][m]);
}
function openEnd(res, sent) {
  const g = res.g;
  openModal(sh => {
    const title = res.gem ? 'Mieux que l’objectif !' : res.path === g.par ? 'Parfait !' : 'Bravo !';
    sh.append(el('h2', { id: 'm-title' }, title));
    const bs = el('div', { class: 'big-stars', role: 'img', 'aria-label': plural(res.stars, 'étoile', 'étoiles') });
    for (let k = 0; k < 3; k++) { const s = star(k < res.stars); if (k < res.stars) s.classList.add('pop'); bs.append(s); }
    sh.append(bs);
    const extras = el('div', { class: 'end-badges' });
    if (res.gem) extras.append(el('span', { class: 'gem' }, icon('i-gem'), 'Gemme'));
    if (res.medal) extras.append(medalEl(res.medal));
    if (res.gold) extras.append(el('span', { class: 'goldw' }, icon('i-coin'), 'Mot doré'));
    if (res.rare) extras.append(el('span', { class: 'rare' }, icon('i-book'), plural(res.rare, 'mot rare', 'mots rares')));
    if (extras.children.length) sh.append(extras);
    sh.append(el('p', { class: 'line' }, 'En ', el('b', null, plural(res.path, 'coup', 'coups')), ', objectif ' + g.par + ', en ' + duree(res.secs) + '.'));
    if (g.mode === 'niveau' && g.moves > res.path) sh.append(el('p', { class: 'muted center' }, plural(g.moves - res.path, 'mot annulé', 'mots annulés') + ' : comptés dans les coups permis, pas dans les étoiles.'));
    if (res.record) sh.append(el('p', { class: 'record' }, icon('i-clock'), 'Nouveau record de temps !'));
    if (g.mode === 'niveau') { const lim = LW.medalLimits(g.par); sh.append(el('p', { class: 'muted center' }, 'Médailles : or ≤ ' + lim[0] + ' s, argent ≤ ' + lim[1] + ' s, bronze ≤ ' + lim[2] + ' s.')); }
    sh.append(pathEl(g.chain, { w: g.w }));
    if ((g.mode === 'niveau' || g.mode === 'jour') && res.path > g.par) {
      const best = solution(g.a, g, new Set([g.a]));
      if (best) { sh.append(el('p', { class: 'muted' }, 'Le chemin le plus court :')); sh.append(pathEl(best, { w: g.w })); }
    }
    sh.append(el('p', { class: 'muted small' }, 'Touche un mot pour voir sa définition.'));
    res.gifts.forEach(x => sh.append(el('div', { class: 'gift' }, icon(x.list.length === 1 && x.list[0].k === 'bonbons' ? 'i-coin' : 'i-gift'),
      el('span', null, el('b', null, x.why), ' : ' + E.giftTxt(x.list) + (x.detail ? ' (' + x.detail + ')' : '')))));
    if (res.surplus && res.surplus.extra) sh.append(el('p', { class: 'combo-line' }, icon('i-coin'), E.surplusTxt(res.surplus)));
    if (res.combo && !E.comboGift(res.combo)) sh.append(el('p', { class: 'combo-line' }, icon('i-flame'), 'Combo ×' + res.combo + ' : prochain cadeau à ×' + E.nextCombo(res.combo) + '.'));
    if (res.comboLost) sh.append(el('p', { class: 'combo-line off' }, icon('i-flame'), 'Combo perdu : il faut 3 étoiles pour le garder.'));
    res.badges.forEach(b => sh.append(el('div', { class: 'gift badge' }, icon('i-badge'), el('span', null, el('b', null, 'Badge : ' + b.label)))));
    const rank = el('p', { class: 'rank', id: 'end-rank' }, res.unranked ? (g.mode === 'jour' ? 'Pas classé : tu as vu la solution de ce défi.' : 'Hors classement : tu as vu la solution de ce niveau.') : sent ? 'Envoi du score…' : '');
    sh.append(rank);
    const act = el('div', { class: 'actions' });
    if (g.mode === 'niveau') {
      const nx = g.n + 1;
      if (nx <= D.levels.length) act.append(el('button', { type: 'button', class: 'btn go', id: 'end-next', autofocus: true, onclick: () => { closeModal(); startLevel(nx); } }, 'Niveau suivant'));
      act.append(el('div', { class: 'two' },
        el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); startLevel(g.n); } }, 'Rejouer'),
        el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); leaveGame(); } }, 'Niveaux')));
    } else if (g.mode === 'jour') {
      act.append(el('button', { type: 'button', class: 'btn go', onclick: () => shareDaily(g, res) }, icon('i-share'), 'Partager'));
      act.append(el('div', { class: 'two' },
        el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); app.rkTab('jour'); app.go('classement'); } }, 'Classement'),
        el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); leaveGame(); } }, 'Accueil')));
    } else if (g.mode === 'zen') {
      act.append(el('button', { type: 'button', class: 'btn go', autofocus: true, onclick: () => { closeModal(); startZen(); } }, icon('i-zen'), 'Partie suivante'));
      act.append(el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); leaveGame(); } }, 'Accueil'));
    } else if (g.mode === 'duel') {
      act.append(el('div', { class: 'duel-res', id: 'duel-res' }, 'Résultats du duel…'));
      act.append(el('button', { type: 'button', class: 'btn go', onclick: () => shareText('Liloword · duel : ' + g.a + ' → ' + g.b + '. J’ai réussi en ' + plural(res.path, 'coup', 'coups') + ' et ' + duree(res.secs) + '. À toi !', C.site + '?duel=' + g.code) }, icon('i-share'), 'Défier encore'));
      act.append(el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); app.go('duel'); } }, 'Mes duels'));
    }
    sh.append(act);
  });
  if (sent) sent.then(r => {
    const box = $('#end-rank');
    if (!box) return;
    if (!r) { box.textContent = 'Pas de réseau : le score partira tout seul plus tard.'; return; }
    if (r.status !== 200) { box.textContent = r.error ? 'Score refusé : ' + r.error : 'Le serveur n’a pas pu enregistrer ce score.'; return; }
    if (g.mode === 'duel') { app.duelResults && app.duelResults($('#duel-res'), r, g); return; }
    if (r.hidden) box.textContent = 'Score enregistré. Ton compte est en vérification : tu n’apparais pas au classement pour l’instant.';
    else if (g.mode === 'jour') box.textContent = r.ranked === false ? 'Réussi (hors classement).' : rankTxt(r.rank) + ' sur ' + r.count + ' aujourd’hui.';
    else if (r.ranked === false) box.textContent = 'Enregistré (hors classement : solution vue).';
    else box.textContent = 'Classement des étoiles : ' + rankTxt(r.rank) + ' avec ' + r.stars + ' étoiles.' + (r.points ? ' +' + r.points + ' points de ligue.' : '');
  });
}
/* voir une solution : une vie, et la prochaine fois une autre version du niveau */
export function giveUp() {
  const g = G;
  if (!g || g.done) return;
  clockStop();
  g.done = true; g.gaveUp = true;
  if (g.mode === 'jour' && !(state.days[g.key] && state.days[g.key].m)) state.days[g.key] = { gave: true };
  if (g.mode === 'niveau') {
    state.reveal[g.n] = (state.reveal[g.n] || 0) + 1;
    state.stats.reveals++;
    E.loseLife();
    send({ op: 'reveal', n: g.n });
    track('lvl_reveal', g.n);
    state.cur = null;
  }
  saveCur();
  persist(true);
  renderGame();
  const sol = solution(g.a, g, new Set([g.a]));
  openModal(sh => {
    sh.append(el('h2', { id: 'm-title' }, 'Une solution'));
    if (sol) { sh.append(el('p', { class: 'line' }, 'En ', el('b', null, plural(sol.length - 1, 'coup', 'coups')), ' :')); sh.append(pathEl(sol, { w: g.w })); }
    sh.append(el('p', { class: 'muted' }, g.mode === 'jour' ? 'Ce défi ne compte plus pour toi au classement du jour.'
      : g.mode === 'niveau' ? 'Le niveau n’est pas validé. La prochaine fois, ce sera une autre version du niveau, hors classement : cette solution ne marchera plus.' : ''));
    if (g.mode === 'niveau') sh.append(livesLine());
    sh.append(el('div', { class: 'actions' }, el('div', { class: 'two' },
      el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); if (g.mode === 'niveau') startLevel(g.n); else if (g.mode === 'zen') startZen(); else startDaily(); } }, g.mode === 'zen' ? 'Autre partie' : 'Rejouer'),
      el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); leaveGame(); } }, g.mode === 'niveau' ? 'Niveaux' : 'Accueil'))));
  });
}
export function leaveGame() {
  if (R && !R.done && G && G.mode === 'course') { endCourse(); return; }
  app.back(G && G.mode === 'niveau' ? 'niveaux' : G && G.mode === 'duel' ? 'duel' : 'accueil');
}
export function openMore() {
  openModal(sh => {
    const lvl = G.mode === 'niveau', started = lvl && G.moves > 0 && !G.done;
    sh.append(el('h2', { id: 'm-title' }, lvl ? 'Niveau ' + G.n : G.mode === 'jour' ? 'Défi du jour' : G.mode === 'zen' ? 'Zen' : G.mode === 'course' ? 'Course' : 'Duel'));
    sh.append(el('p', null, 'Passe de ' + G.a + ' à ' + G.b + ' : objectif ' + plural(G.par, 'coup', 'coups') + (G.limit ? ', ' + G.max + ' coups permis.' : '.')));
    if (lvl) sh.append(app.rulesSummary ? app.rulesSummary(G) : '');
    const act = el('div', { class: 'actions' });
    if (lvl && !G.done) act.append(el('button', { type: 'button', class: 'btn small', id: 'more-plus', disabled: state.plus <= 0, onclick: () => { closeModal(); useBoost(); } },
      icon('i-plus3'), (G.chrono ? 'Rallonge : +3 coups ou +30 s (' : 'Rallonge : +3 coups (') + state.plus + ')'));
    if (G.mode !== 'course') act.append(
      el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); if (started) confirmRestart(); else restartGame(true); } }, icon('i-retry'), started && !E.plusActive() ? 'Recommencer (−1 vie)' : 'Recommencer'),
      el('button', { type: 'button', class: 'btn small', disabled: G.done, onclick: () => { closeModal(); confirmGiveUp(); } }, icon('i-flag'), lvl && !E.plusActive() ? 'Voir une solution (−1 vie)' : 'Voir une solution'));
    act.append(
      el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); app.openRules(); } }, icon('i-help'), 'Comment jouer'),
      el('button', { type: 'button', class: 'btn small', onclick: () => { closeModal(); leaveGame(); } }, icon('i-back'), G.mode === 'course' ? 'Arrêter la course' : 'Quitter (la partie est gardée)'));
    sh.append(act);
  });
}
function confirmRestart() {
  openModal(sh => {
    sh.append(el('h2', { id: 'm-title' }, 'Recommencer ?'));
    sh.append(el('p', null, 'Recommencer un niveau commencé coûte une vie.'));
    sh.append(livesLine());
    sh.append(el('div', { class: 'actions' }, el('div', { class: 'two' },
      el('button', { type: 'button', class: 'btn small danger', id: 'restart-ok', onclick: () => { closeModal(); if (E.lives().n <= 0 && !E.plusActive()) { app.openNoLives(); return; } restartGame(false); } }, 'Recommencer'),
      el('button', { type: 'button', class: 'btn small', onclick: closeModal }, 'Continuer'))));
  });
}
function confirmGiveUp() {
  openModal(sh => {
    sh.append(el('h2', { id: 'm-title' }, 'Abandonner ?'));
    sh.append(el('p', null, G.mode === 'jour' ? 'Tu verras une solution, mais le défi du jour ne comptera pas pour toi au classement.'
      : G.mode === 'niveau' ? 'Tu verras une solution, mais tu perds une vie, et le niveau passera à une autre version, hors classement.' : 'Tu verras une solution.'));
    sh.append(el('div', { class: 'actions' }, el('div', { class: 'two' },
      el('button', { type: 'button', class: 'btn small danger', onclick: () => { closeModal(); giveUp(); } }, 'Abandonner'),
      el('button', { type: 'button', class: 'btn small', onclick: closeModal }, 'Continuer'))));
  });
}

/* ---------- définitions (Wiktionnaire) : touche un mot ---------- */
const defs = new Map();
export function openDef(w) {
  openModal(sh => {
    sh.append(el('h2', { id: 'm-title' }, tiles(w, 'small'), el('span', { class: 'sr' }, w)));
    const box = el('div', { class: 'defs' }, el('p', { class: 'muted' }, 'Recherche de la définition…'));
    sh.append(box);
    const show = r => {
      box.textContent = '';
      if (!r || r.status === 0) { box.append(el('p', null, 'Pas de réseau : les définitions viennent d’Internet.')); return; }
      if (!r.entries || !r.entries.length) { box.append(el('p', null, 'Pas de définition trouvée pour « ' + w + ' ». C’est peut-être un prénom, un nom de famille ou une forme conjuguée.')); return; }
      for (const e of r.entries) {
        box.append(el('h3', null, e.title));
        for (const p of e.parts) {
          box.append(el('p', { class: 'pos' }, p.pos));
          box.append(el('ol', null, p.defs.map(d => el('li', null, d))));
        }
        box.append(el('p', { class: 'muted small' }, 'Source : ', el('a', { href: /^https:\/\/fr\.wiktionary\.org\/wiki\//.test(e.url) ? e.url : 'https://fr.wiktionary.org/', target: '_blank', rel: 'noopener noreferrer' }, 'Wiktionnaire'), ', licence ',
          el('a', { href: 'https://creativecommons.org/licenses/by-sa/4.0/deed.fr', target: '_blank', rel: 'noopener license' }, 'CC BY-SA 4.0'), ' (texte simplifié).'));
      }
    };
    if (defs.has(w)) show(defs.get(w));
    else api('def', { w }).then(r => { if (r.status === 200) defs.set(w, r); show(r.status === 200 ? r : r.status === 404 ? { entries: [] } : null); });
    track('def', 0);
  });
}
