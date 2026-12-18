/* Liloword · interface du jeu (carte, partie animée, comptes, classements). Le moteur est dans engine.js. */
'use strict';
const C = self.LILO, LW = self.LW;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const wait = ms => new Promise(r => setTimeout(r, ms));
const nf = new Intl.NumberFormat('fr-FR');
const fmt = n => nf.format(Math.round(n || 0)).replace(/\u202f/g, '\u00a0');
const fr = s => s.replace(/ ([!?;])/g, '\u202f$1').replace(/ :/g, '\u00a0:').replace(/« /g, '«\u00a0').replace(/ »/g, '\u00a0»');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const AVATARS = ['🦁', '🐘', '🦒', '🐆', '🦓', '🐢', '🦜', '🐒', '🦉', '🐬', '🦋', '🌟', '🔥', '🌍', '⚽', '🎧', '🎨', '👑'];
const ICON = { mots: 'i-words', score: 'i-score', longs: 'i-long', or: 'i-gold', diamant: 'i-diamond' };
const LABEL = { mots: 'Mots', score: 'Points', longs: 'Mots longs', or: 'Lettres d’or', diamant: 'Mot diamant' };

/* ================= progression locale ================= */
const KEY = 'liloword.v1';
const blank = () => ({ v: 1, levels: {}, unlocked: 1, sound: true, vibe: true, up: 0 });
function clean(o) {
  const s = blank();
  if (!o || typeof o !== 'object') return s;
  s.unlocked = Math.max(1, Math.min(100000, Math.floor(+o.unlocked) || 1));
  s.sound = o.sound !== false; s.vibe = o.vibe !== false; s.up = +o.up || 0;
  if (o.levels && typeof o.levels === 'object') for (const [k, v] of Object.entries(o.levels)) {
    const n = Math.floor(+k);
    if (n >= 1 && n <= 100000 && v && typeof v === 'object') s.levels[n] = { stars: Math.max(0, Math.min(3, Math.floor(+v.stars) || 0)), best: Math.max(0, Math.floor(+v.best) || 0) };
  }
  return s;
}
let state = (() => { try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch { return blank(); } })();
function persist(sync = true) {
  state.up = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* stockage plein ou interdit */ }
  if (sync) saveSoon();
}
/* Fusion de deux progressions : on garde le meilleur de chaque niveau. */
function merge(a, b) {
  const out = clean(a), o = clean(b);
  out.unlocked = Math.max(out.unlocked, o.unlocked);
  for (const [n, v] of Object.entries(o.levels)) {
    const cur = out.levels[n] || { stars: 0, best: 0 };
    out.levels[n] = { stars: Math.max(cur.stars, v.stars), best: Math.max(cur.best, v.best) };
  }
  return out;
}
const totalStars = () => Object.values(state.levels).reduce((s, v) => s + v.stars, 0);

/* ================= messages, sons, vibrations ================= */
function toast(msg, kind = '', ms = 3200) {
  const el = document.createElement('div');
  el.className = 'toast' + (kind ? ' ' + kind : '');
  el.textContent = fr(msg);
  $('#toasts').append(el);
  while ($('#toasts').children.length > 2) $('#toasts').firstElementChild.remove();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, ms);
}
let actx = null;
function beep(f, t, d, type = 'triangle', vol = 0.07) {
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(g).connect(actx.destination); o.start(t); o.stop(t + d + 0.02);
}
function sound(kind, n = 1) {
  if (!state.sound) return;
  try {
    actx = actx || new (self.AudioContext || self.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
  } catch { return; }
  const t = actx.currentTime;
  switch (kind) {
    case 'swap': beep(540, t, 0.06, 'sine', 0.04); break;
    case 'non': beep(170, t, 0.11, 'square', 0.025); beep(140, t + 0.08, 0.12, 'square', 0.025); break;
    case 'mot': [523, 659, 784].forEach((f, i) => beep(f, t + i * 0.055, 0.14)); break;
    case 'combo': [659, 784, 988, 1175, 1319].slice(0, 2 + Math.min(n, 3)).forEach((f, i) => beep(f * (1 + 0.05 * n), t + i * 0.05, 0.14)); break;
    case 'boom': beep(90, t, 0.25, 'sawtooth', 0.05); beep(60, t + 0.03, 0.3, 'sine', 0.08); break;
    case 'reveal': beep(1319, t, 0.1, 'sine', 0.05); beep(1760, t + 0.08, 0.18, 'sine', 0.05); break;
    case 'win': [523, 659, 784, 1047, 1319].forEach((f, i) => beep(f, t + i * 0.11, 0.28)); break;
    case 'lose': [392, 330, 262].forEach((f, i) => beep(f, t + i * 0.16, 0.3, 'sine')); break;
  }
}
const vibe = ms => { if (state.vibe && navigator.vibrate) try { navigator.vibrate(ms); } catch { /* rien */ } };

/* ================= écrans et fenêtres ================= */
let current = 'load';
function show(name) {
  current = name;
  for (const s of $$('.screen')) s.hidden = s.id !== 's-' + name;
  if (name === 'carte') renderMap();
  if (name === 'classement') renderRanks();
  if (name === 'profil') renderProfile();
  if (name === 'jeu') requestAnimationFrame(layout);
}
function openDialog(sel) { const d = $(sel); if (!d.open) d.showModal(); return d; }
function closeDialog(sel) { const d = $(sel); if (d.open) d.close(); }
function route() {
  const h = location.hash.slice(1) || 'carte';
  if (h === 'jeu') { if (game) show('jeu'); else location.replace('#carte'); return; }
  if (current === 'jeu' && game && !game.over && !leaving) { history.pushState(null, '', '#jeu'); openDialog('#dQuit'); return; }
  leaving = false;
  show(['carte', 'classement', 'profil', 'aide'].includes(h) ? h : 'carte');
}
let leaving = false;
const go = h => { if (location.hash === '#' + h) route(); else location.hash = '#' + h; };

/* ================= dictionnaire ================= */
let DICT = null;
async function loadDict() {
  const bar = $('#loadBar');
  const r = await fetch('mots.txt?d=' + C.dict.slice(0, 12));
  if (!r.ok) throw new Error('dictionnaire ' + r.status);
  const total = +r.headers.get('content-length') || 1200000;
  let text;
  if (r.body && r.body.getReader) {
    const reader = r.body.getReader(), parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got += value.length;
      bar.style.width = Math.min(95, 8 + got / total * 87) + '%';
    }
    const all = new Uint8Array(got);
    let o = 0;
    for (const p of parts) { all.set(p, o); o += p.length; }
    text = new TextDecoder().decode(all);
  } else text = await r.text();
  DICT = LW.parseDict(text);
  bar.style.width = '100%';
}

/* ================= carte des niveaux ================= */
function goalText(L, withMoves) {
  let s;
  switch (L.type) {
    case 'mots': s = `Écris ${L.target} mots`; break;
    case 'score': s = `Marque ${fmt(L.target)} points`; break;
    case 'longs': s = L.target > 1 ? `Écris ${L.target} mots de ${L.len} lettres ou plus` : `Écris un mot de ${L.len} lettres ou plus`; break;
    case 'or': s = `Utilise les ${L.target} lettres d’or dans des mots`; break;
    default: s = 'Trouve le mot diamant';
  }
  return fr(withMoves ? `${s}, en ${L.moves} coups.` : s);
}
function svgUse(id, cls = 'i') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  s.setAttribute('class', cls); u.setAttribute('href', '#' + id); s.append(u);
  return s;
}
function starsHtml(n, total = 3) { let h = ''; for (let k = 1; k <= total; k++) h += `<svg class="i${k <= n ? ' on' : ''}"><use href="#i-star"/></svg>`; return h; }
function renderMap() {
  $('#starsTotal').textContent = totalStars();
  const path = $('#path'), max = Math.max(state.unlocked + 8, 20);
  path.textContent = '';
  for (let n = 1; n <= max; n++) {
    const L = LW.level(n), info = state.levels[n], locked = n > state.unlocked;
    const li = document.createElement('li');
    li.className = `node t-${L.type}${locked ? ' locked' : ''}${n === state.unlocked ? ' current' : ''}`;
    li.style.transform = `translateX(${Math.round(Math.sin(n * 0.9) * 105)}px)`;
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.level = n;
    b.setAttribute('aria-label', locked ? `Niveau ${n}, verrouillé` : `Niveau ${n} : ${goalText(L)}${info ? `, ${info.stars} étoile${info.stars > 1 ? 's' : ''}` : ''}`);
    if (locked) b.append(svgUse('i-lock')); else b.textContent = n;
    if (!locked) { const mk = document.createElement('span'); mk.className = 'mk'; mk.append(svgUse(ICON[L.type])); b.append(mk); }
    const st = document.createElement('div');
    st.className = 'st';
    if (!locked) st.innerHTML = starsHtml(info ? info.stars : 0);
    li.append(b, st);
    path.append(li);
  }
  $('#playNextT').textContent = `Jouer le niveau ${state.unlocked}`;
  requestAnimationFrame(() => {
    const cur = path.querySelector('.current');
    if (cur) $('#pathWrap').scrollTop = cur.offsetTop - $('#pathWrap').clientHeight / 2 + 50;
  });
}
let preview = 1;
function openLevel(n) {
  preview = n;
  const L = LW.level(n), info = state.levels[n];
  $('#dLevelT').textContent = `Niveau ${n}`;
  $('#dLevelIcon').textContent = ''; $('#dLevelIcon').append(svgUse(ICON[L.type]));
  $('#dLevelGoal').textContent = goalText(L, true);
  $('#dLevelStars').innerHTML = starsHtml(info ? info.stars : 0);
  $('#dLevelBest').textContent = info && info.best ? fr(`Ton meilleur score : ${fmt(info.best)} points`) : fr(`2 étoiles dès ${fmt(L.stars[0])} points, 3 étoiles dès ${fmt(L.stars[1])}.`);
  $('#dLevelNote').textContent = session ? (player ? 'Partie classée.' : 'Choisis un pseudo dans ton profil pour apparaître au classement.') : 'Connecte-toi dans ton profil pour être classé.';
  openDialog('#dLevel');
}

/* ================= partie ================= */
let game = null, ranked = null, busy = false, sel = -1, drag = null, view = [], cell = 40, hints = 3, idleT = 0, cursor = 40;
let disp = null;
const els = new Map();
const board = () => $('#board');

async function startLevel(n) {
  closeDialog('#dLevel'); closeDialog('#dEnd');
  if (n > state.unlocked) n = state.unlocked;
  busy = true;
  let seed = null;
  ranked = null;
  if (session && player && navigator.onLine) {
    const r = await api('start', { level: n }, 4000);
    if (r.status === 200 && r.seed && r.dict === C.dict) { seed = r.seed; ranked = { id: r.id }; }
  }
  if (!seed) { const a = new Uint8Array(12); crypto.getRandomValues(a); seed = [...a].map(x => x.toString(16).padStart(2, '0')).join(''); }
  game = LW.newGame(DICT, n, seed);
  hints = 3; sel = -1; cursor = 40;
  disp = { score: 0, words: 0, nLong: 0, gold: 0 };
  $('#lvlTitle').textContent = `Niveau ${n}`;
  $('#tip').textContent = fr(ranked ? 'Partie classée : le serveur vérifiera ton score.' : session ? (player ? 'Hors connexion : cette partie ne sera pas classée.' : 'Choisis un pseudo dans ton profil pour être classé.') : 'Échange deux lettres voisines pour écrire un mot de 4 lettres ou plus.');
  if (location.hash !== '#jeu') location.hash = '#jeu'; else show('jeu');
  renderBoard(); renderHud(); renderDiamond();
  busy = false;
  armIdle();
}

/* --- grille --- */
function layout() {
  const wrap = $('#boardWrap');
  if (!wrap.clientWidth) return;
  const avail = Math.min(wrap.clientWidth - 16, wrap.clientHeight - 8, 560);
  cell = Math.max(30, Math.floor(avail / 9));
  board().style.setProperty('--cell', cell + 'px');
  board().style.setProperty('--bw', cell * 9 + 'px');
  view.forEach((id, i) => { const e = els.get(id); if (e) { e.style.transition = 'none'; place(e, i); } });
  requestAnimationFrame(() => els.forEach(e => { e.style.transition = ''; }));
}
function place(e, i, row) {
  const r = row ?? ((i / 9) | 0);
  e._row = r;
  e.style.transform = `translate(${(i % 9) * cell}px,${r * cell}px)`;
}
function paint(e, t, i) {
  e.classList.toggle('v', LW.VOYELLES.includes(t.ch));
  e.classList.toggle('gold', !!t.gold);
  e.classList.toggle('sp1', t.sp === 1);
  e.classList.toggle('sp2', t.sp === 2);
  const f = e.firstChild;
  f.children[0].textContent = t.ch;
  f.children[1].textContent = LW.VAL[t.ch];
  const k = f.querySelector('.k');
  if (t.sp && !k) f.append(svgUse(t.sp === 1 ? 'i-bolt' : 'i-bomb', 'k'));
  else if (t.sp && k) k.firstChild.setAttribute('href', t.sp === 1 ? '#i-bolt' : '#i-bomb');
  else if (!t.sp && k) k.remove();
  if (i !== undefined) e.setAttribute('aria-label', `${t.ch}, ligne ${((i / 9) | 0) + 1}, colonne ${(i % 9) + 1}${t.gold ? ', lettre d’or' : ''}${t.sp === 1 ? ', éclair' : t.sp === 2 ? ', bombe' : ''}`);
}
function makeTile(t) {
  const e = document.createElement('button');
  e.type = 'button'; e.className = 't'; e.dataset.id = t.id; e.tabIndex = -1;
  const f = document.createElement('span');
  f.className = 'f';
  f.append(document.createElement('b'), document.createElement('small'));
  e.append(f);
  board().append(e);
  els.set(t.id, e);
  return e;
}
function renderBoard() {
  board().textContent = ''; els.clear();
  view = game.grid.map(t => t.id);
  layout();
  game.grid.forEach((t, i) => { const e = makeTile(t); paint(e, t, i); e.style.transition = 'none'; place(e, i); });
  requestAnimationFrame(() => els.forEach(e => { e.style.transition = ''; }));
  setCursor(cursor, false);
}
const elAt = i => els.get(view[i]);
function select(i) {
  if (sel >= 0 && elAt(sel)) elAt(sel).classList.remove('sel');
  sel = i;
  if (sel >= 0 && elAt(sel)) elAt(sel).classList.add('sel');
}
function setCursor(i, focus = true) {
  const old = elAt(cursor);
  if (old) old.tabIndex = -1;
  cursor = Math.max(0, Math.min(80, i));
  const e = elAt(cursor);
  if (e) { e.tabIndex = 0; if (focus) e.focus({ preventScroll: true }); }
}
function clearHint() { for (const e of els.values()) e.classList.remove('hint'); }
function armIdle() {
  clearTimeout(idleT);
  idleT = setTimeout(() => { if (game && !game.over && !busy && current === 'jeu') showHint(false); }, game && game.lvl.n <= 2 ? 6000 : 15000);
}
function showHint(paid) {
  if (!game || game.over || busy) return;
  const all = LW.validMoves(game.grid, DICT);
  if (!all.length) return;
  const [a, b] = all[Math.floor(Math.random() * all.length)];
  clearHint();
  elAt(a)?.classList.add('hint'); elAt(b)?.classList.add('hint');
  if (paid) { hints--; renderHud(); }
}

async function animSwap(a, b) {
  const ea = elAt(a), eb = elAt(b);
  place(ea, b); place(eb, a);
  [view[a], view[b]] = [view[b], view[a]];
  await wait(175);
}
async function attempt(a, b) {
  if (busy || !game || game.over || !LW.adjacent(a, b)) return;
  busy = true; clearHint(); select(-1); clearTimeout(idleT);
  await animSwap(a, b);
  const res = LW.play(game, DICT, a, b);
  if (!res.ok) {
    sound('non'); vibe(40);
    elAt(a)?.classList.add('nope'); elAt(b)?.classList.add('nope');
    await animSwap(a, b);
    await wait(160);
    elAt(a)?.classList.remove('nope'); elAt(b)?.classList.remove('nope');
    busy = false; armIdle();
    return;
  }
  sound('swap');
  renderHud(true);
  for (const st of res.steps) await animStep(st);
  disp = { score: game.score - game.bonus, words: game.words.length, nLong: game.nLong, gold: game.gold };
  renderHud(); renderDiamond();
  busy = false;
  setCursor(cursor, false);
  if (game.over) endGame(); else armIdle();
}
function fxAt(cells, cls, html) {
  const bd = board(), fx = $('#fx');
  let x = 0, y = 0;
  for (const i of cells) { x += (i % 9) + 0.5; y += ((i / 9) | 0) + 0.5; }
  const d = document.createElement('div');
  d.className = cls; d.innerHTML = html;
  d.style.left = bd.offsetLeft + x / cells.length * cell + 'px';
  d.style.top = bd.offsetTop + y / cells.length * cell + 'px';
  fx.append(d);
  setTimeout(() => d.remove(), 1200);
}
async function animStep(st) {
  if (st.shuffle) {
    toast('Plus aucun mot possible : les lettres sont mélangées.');
    await applyGrid(st.grid, true);
    return;
  }
  const hit = [];
  for (const w of st.words) for (const i of w.cells) { const e = elAt(i); if (e) { e.classList.add('hit'); hit.push(e); } }
  for (const w of st.words) fxAt(w.cells, 'wordfx', `<b>${esc(w.text)}</b><small>+${fmt(w.pts)}</small>`);
  if (st.chain > 1) {
    const c = document.createElement('div');
    c.className = 'combofx'; c.textContent = st.chain > 2 ? `Combo ×${st.chain} !` : 'Combo !';
    $('#fx').append(c); setTimeout(() => c.remove(), 1000);
    sound('combo', st.chain); vibe(25);
  } else sound('mot');
  disp.score += st.pts; disp.words += st.words.length;
  if (game.lvl.type === 'longs') disp.nLong += st.words.filter(w => w.text.length >= game.lvl.len).length;
  disp.gold += st.cleared.filter(i => elAt(i) && elAt(i).classList.contains('gold')).length;
  renderHud();
  await wait(330);
  if (st.blasts.length) {
    sound('boom'); vibe(60);
    for (const b of st.blasts) {
      const r = (b.i / 9) | 0, c = b.i % 9, d = document.createElement('div');
      d.className = 'blastfx';
      const size = b.sp === 2 ? 3 : 9;
      if (b.sp === 2) { d.style.left = board().offsetLeft + (c - 1) * cell + 'px'; d.style.top = board().offsetTop + (r - 1) * cell + 'px'; d.style.width = d.style.height = size * cell + 'px'; }
      else { d.style.left = board().offsetLeft + 'px'; d.style.top = board().offsetTop + r * cell + 'px'; d.style.width = 9 * cell + 'px'; d.style.height = cell + 'px'; }
      $('#fx').append(d); setTimeout(() => d.remove(), 500);
      if (b.sp === 1) { const v = document.createElement('div'); v.className = 'blastfx'; v.style.left = board().offsetLeft + c * cell + 'px'; v.style.top = board().offsetTop + 'px'; v.style.width = cell + 'px'; v.style.height = 9 * cell + 'px'; $('#fx').append(v); setTimeout(() => v.remove(), 500); }
    }
  }
  for (const i of st.cleared) { const e = elAt(i); if (e) { e.classList.remove('hit'); e.classList.add('pop'); } }
  for (const m of st.made) { const e = elAt(m.i); if (e) { e.classList.remove('hit'); e.classList.add('made'); } }
  await wait(240);
  for (const i of st.cleared) { const id = view[i], e = els.get(id); if (e) { e.remove(); els.delete(id); } view[i] = 0; }
  for (const e of hit) e.classList.remove('hit');
  if (st.reveal >= 0) { sound('reveal'); renderDiamond(st.reveal); }
  await applyGrid(st.grid, false);
  for (const e of els.values()) e.classList.remove('made');
}
/* Place chaque lettre selon la grille donnée : les lettres restantes tombent, les nouvelles arrivent d'en haut. */
async function applyGrid(grid, shuffle) {
  for (let c = 0; c < 9; c++) {
    const fresh = [];
    for (let r = 0; r < 9; r++) if (!els.has(grid[r * 9 + c].id)) fresh.push(r);
    fresh.forEach(r => {
      const t = grid[r * 9 + c], e = makeTile(t);
      e.style.transition = 'none';
      place(e, r * 9 + c, r - fresh.length - 0.4);
    });
  }
  board().offsetWidth;
  let longest = 0;
  grid.forEach((t, i) => {
    const e = els.get(t.id);
    paint(e, t, i);
    const dist = Math.abs(((i / 9) | 0) - e._row);
    const ms = shuffle ? 380 : dist ? Math.round(150 + 70 * Math.sqrt(dist)) : 0;
    longest = Math.max(longest, ms);
    e.style.transition = ms ? `transform ${ms}ms ${shuffle ? 'ease' : 'cubic-bezier(.3,1.35,.5,1)'}` : 'none';
    place(e, i);
  });
  view = grid.map(t => t.id);
  await wait(longest + 30);
  for (const e of els.values()) e.style.transition = '';
}

/* --- tableau de bord --- */
function renderHud(movesOnly) {
  const g = game, L = g.lvl;
  $('#movesVal').textContent = g.moves;
  $('.hud-moves').classList.toggle('low', g.moves <= 3 && !g.over);
  if (movesOnly) return;
  $('#scoreVal').textContent = fmt(disp.score);
  const top = L.stars[1];
  $('#sbarFill').style.width = Math.min(100, disp.score / top * 100) + '%';
  $('.sk.k1').hidden = L.type !== 'score';
  $('.sk.k1').style.left = Math.min(98, L.target / top * 100) + '%';
  $('.sk.k2').style.left = Math.min(98, L.stars[0] / top * 100) + '%';
  const goal = $('#hudGoal');
  goal.querySelector('use').setAttribute('href', '#' + ICON[L.type]);
  $('#goalLbl').textContent = L.type === 'longs' ? `Mots de ${L.len}+` : LABEL[L.type];
  let v;
  switch (L.type) {
    case 'mots': v = `${Math.min(disp.words, L.target)} / ${L.target}`; break;
    case 'score': v = `${fmt(Math.min(disp.score, L.target))}`; break;
    case 'longs': v = `${Math.min(disp.nLong, L.target)} / ${L.target}`; break;
    case 'or': v = `${disp.gold} / ${g.goldTotal}`; break;
    default: v = g.found ? 'Trouvé !' : 'À trouver';
  }
  $('#goalVal').textContent = fr(v);
  $('#hintN').textContent = hints;
  $('#hintBtn').disabled = hints <= 0;
}
function renderDiamond(fresh = -1) {
  const g = game;
  for (const box of [$('#dSlots'), $('#gSlots')]) {
    box.textContent = '';
    g.diamond.split('').forEach((ch, i) => {
      const s = document.createElement('span');
      if (g.shown[i]) s.textContent = ch; else s.className = 'h';
      if (i === fresh) s.classList.add('new');
      box.append(s);
    });
  }
  $('#dSlots').setAttribute('aria-label', `Mot diamant de ${g.diamond.length} lettres : ${g.diamond.split('').map((c, i) => (g.shown[i] ? c : 'caché')).join(', ')}`);
  $('#guessBtn').disabled = g.found || g.over;
  $('#guessBtn').textContent = g.found ? 'Trouvé !' : 'Deviner';
}
async function submitGuess(e) {
  e.preventDefault();
  if (!game || game.over || busy) return;
  const w = LW.norm($('#gIn').value);
  if (w.length !== game.diamond.length) { $('#gIn').classList.remove('shake'); void $('#gIn').offsetWidth; $('#gIn').classList.add('shake'); toast(`Le mot diamant a ${game.diamond.length} lettres.`, 'bad'); return; }
  const r = LW.guess(game, w);
  if (!r.ok) return;
  if (r.correct) {
    closeDialog('#dGuess');
    sound('win'); vibe(80);
    disp.score += r.pts;
    toast(`Bravo, c’était ${game.diamond} ! +${r.bonus} coups et +${fmt(r.pts)} points.`, 'good', 4200);
  } else {
    sound('non'); vibe(40);
    $('#gIn').classList.remove('shake'); void $('#gIn').offsetWidth; $('#gIn').classList.add('shake');
    toast('Ce n’est pas ça : −1 coup.', 'bad');
    $('#gIn').select();
  }
  renderHud(); renderDiamond();
  if (game.over) { closeDialog('#dGuess'); endGame(); }
}

/* --- fin de niveau --- */
async function endGame() {
  const g = game, n = g.lvl.n;
  clearTimeout(idleT);
  await wait(450);
  if (g.won) {
    const prev = state.levels[n] || { stars: 0, best: 0 };
    state.levels[n] = { stars: Math.max(prev.stars, g.stars), best: Math.max(prev.best, g.score) };
    state.unlocked = Math.max(state.unlocked, n + 1);
    persist();
    sound('win'); vibe([60, 40, 90]);
  } else sound('lose');
  $('#dEndT').textContent = fr(g.won ? ['Bravo !', 'Excellent !', 'Magnifique !'][g.stars - 1] : 'Plus de coups !');
  $('#dEndStars').innerHTML = starsHtml(g.stars);
  $('#dEndScore').textContent = fmt(g.score);
  const L = g.lvl, p = LW.progress(g);
  $('#dEndDetail').textContent = fr(g.won
    ? (g.bonus ? `Objectif atteint avec ${g.moves} coup${g.moves > 1 ? 's' : ''} d’avance : +${fmt(g.bonus)} points.` : 'Objectif atteint au dernier coup !')
    : L.type === 'diamant' ? `Le mot diamant était ${g.diamond}.` : `Objectif : ${goalText(L)}. Tu en étais à ${L.type === 'score' ? fmt(p[0]) : p[0]} sur ${L.type === 'score' ? fmt(p[1]) : p[1]}.`);
  const seen = new Map();
  for (const w of g.words) seen.set(w, (seen.get(w) || 0) + 1);
  $('#dEndWords').innerHTML = [...seen.keys()].sort((a, b) => b.length - a.length || a.localeCompare(b)).slice(0, 40)
    .map(w => `<span class="${w.length >= 6 ? 'long' : ''}">${esc(w)}${seen.get(w) > 1 ? ' ×' + seen.get(w) : ''}</span>`).join('');
  $('#dEndNext').hidden = !g.won;
  $('#dEndRank').textContent = fr(ranked ? 'Vérification du score par le serveur…' : !session ? 'Connecte-toi pour apparaître au classement.' : !player ? 'Choisis un pseudo pour apparaître au classement.' : 'Partie non classée (pas de connexion au début du niveau).');
  openDialog('#dEnd');
  if (ranked) {
    const r = await api('submit', { id: ranked.id, log: g.log, score: g.score });
    ranked = null;
    if (r.status === 200) {
      $('#dEndRank').textContent = fr(!r.won ? 'Partie vérifiée par le serveur.' : r.best > g.score ? `Score vérifié. Ton record sur ce niveau reste ${fmt(r.best)} points (${r.rank}${r.rank === 1 ? 're' : 'e'} place).` : `Score vérifié : ${r.rank}${r.rank === 1 ? 're' : 'e'} place sur ce niveau !`);
    } else $('#dEndRank').textContent = fr(r.status === 0 ? 'Pas de connexion : score non envoyé.' : 'Le serveur n’a pas pu vérifier cette partie.');
  }
}

/* ================= serveur : comptes, sauvegarde, classements ================= */
let auth = null, session = null, player = null, saveT = 0, signedFor = null, justSigned = location.search.includes('code=');
async function api(op, body = {}, ms = 10000) {
  const headers = { 'Content-Type': 'application/json' };
  if (session && auth) {
    try { const { data } = await auth.getSession(); session = data.session; } catch { /* hors ligne */ }
    if (session) headers.Authorization = 'Bearer ' + session.access_token;
  }
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(C.fn, { method: 'POST', headers, body: JSON.stringify({ op, ...body }), signal: ctl.signal });
    const j = await r.json().catch(() => ({}));
    return { ...j, status: r.status };
  } catch { return { status: 0 }; } finally { clearTimeout(t); }
}
function saveSoon() {
  if (!session) return;
  clearTimeout(saveT);
  saveT = setTimeout(() => api('save', { data: state }), 1500);
}
function authUrlError() {
  const q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.slice(1));
  const msg = q.get('error_description') || h.get('error_description');
  if (msg) {
    toast(/provider is not enabled|not enabled/i.test(msg) ? 'Cette connexion n’est pas encore activée sur le serveur.' : `Connexion refusée : ${msg.slice(0, 120)}`, 'bad', 6000);
    history.replaceState(null, '', location.pathname + '#profil');
  }
}
async function initAuth() {
  try {
    auth = new self.SupabaseAuth.AuthClient({
      url: C.supabase + '/auth/v1', headers: { apikey: C.key }, storageKey: 'liloword-auth', storage: localStorage,
      persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce'
    });
  } catch { auth = null; return; }
  authUrlError();
  auth.onAuthStateChange((ev, s) => {
    session = s;
    if (s && (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION')) setTimeout(maybeSignedIn, 0);
    if (ev === 'SIGNED_OUT') { player = null; signedFor = null; if (current === 'profil') renderProfile(); }
  });
  try { const { data } = await auth.getSession(); session = data.session; } catch { session = null; }
  if (location.search.includes('code=')) history.replaceState(null, '', location.pathname + '#profil');
  maybeSignedIn();
}
/* Une seule fois par compte : la session revient au démarrage, après Google/Facebook ou après le code e-mail. */
function maybeSignedIn() {
  if (!session || !session.user || signedFor === session.user.id) return;
  signedFor = session.user.id;
  const quiet = !justSigned;
  justSigned = false;
  onSignedIn(quiet);
}
async function onSignedIn(quiet) {
  const r = await api('me');
  if (r.status !== 200) { if (!quiet) toast('Connecté. Le serveur ne répond pas pour l’instant.'); return; }
  player = r.player;
  if (r.save) { state = merge(state, r.save); persist(false); }
  saveSoon();
  if (!quiet) toast('Connexion réussie !', 'good');
  if (!player) openPseudo();
  if (current === 'profil') renderProfile();
  if (current === 'carte') renderMap();
}
async function signIn(provider) {
  if (!auth) return toast('Connexion indisponible pour le moment.', 'bad');
  const { error } = await auth.signInWithOAuth({ provider, options: { redirectTo: location.origin + location.pathname } });
  if (error) toast(`Connexion impossible : ${error.message}`, 'bad');
}
let emailTo = '';
async function sendEmail(e) {
  e.preventDefault();
  const email = $('#eIn').value.trim();
  $('#emErr').hidden = true;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $('#emErr').textContent = 'Adresse e-mail invalide.'; $('#emErr').hidden = false; return; }
  $('#eSend').disabled = true;
  const { error } = await auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: location.origin + location.pathname } });
  $('#eSend').disabled = false;
  if (error) { $('#emErr').textContent = fr(/rate|seconds/i.test(error.message) ? 'Trop de demandes : réessaie dans une minute.' : `Envoi impossible : ${error.message}`); $('#emErr').hidden = false; return; }
  emailTo = email;
  $('#fEmail').hidden = true; $('#fCode').hidden = false;
  $('#codeMsg').textContent = fr(`E-mail envoyé à ${email}. Tape le code reçu, ou ouvre le lien dans l’e-mail.`);
  $('#cIn').value = ''; $('#cIn').focus();
}
async function verifyCode(e) {
  e.preventDefault();
  const token = $('#cIn').value.replace(/\s/g, '');
  if (!/^\d{6,10}$/.test(token)) { $('#emErr').textContent = 'Le code contient 6 chiffres ou plus.'; $('#emErr').hidden = false; return; }
  justSigned = true;
  const { error } = await auth.verifyOtp({ email: emailTo, token, type: 'email' });
  if (error) { $('#emErr').textContent = fr('Code incorrect ou expiré.'); $('#emErr').hidden = false; return; }
  closeDialog('#dEmail');
}
let avatarPick = 0;
function openPseudo() {
  $('#pIn').value = player ? player.pseudo : '';
  avatarPick = player ? player.avatar : Math.floor(Math.random() * AVATARS.length);
  $('#avatars').innerHTML = AVATARS.map((a, i) => `<button type="button" role="radio" aria-checked="${i === avatarPick}" data-av="${i}" aria-label="Avatar ${i + 1}">${a}</button>`).join('');
  $('#pErr').hidden = true;
  openDialog('#dPseudo');
}
async function savePseudo(e) {
  e.preventDefault();
  const pseudo = $('#pIn').value.trim();
  if (!/^[\p{L}\p{N}_.-]{3,16}$/u.test(pseudo)) { $('#pErr').textContent = fr('De 3 à 16 caractères : lettres, chiffres, point, tiret ou tiret bas.'); $('#pErr').hidden = false; return; }
  const r = await api('pseudo', { pseudo, avatar: avatarPick });
  if (r.status !== 200) { $('#pErr').textContent = fr(r.error || 'Le serveur ne répond pas : réessaie.'); $('#pErr').hidden = false; return; }
  player = { pseudo: r.pseudo, avatar: r.avatar };
  closeDialog('#dPseudo');
  toast(`Bienvenue, ${player.pseudo} !`, 'good');
  if (current === 'profil') renderProfile();
}
function renderProfile() {
  const box = $('#accountBox');
  if (!session) {
    box.innerHTML = `<h3>Compte</h3><p class="muted">${esc(fr('Connecte-toi pour apparaître au classement et retrouver ta progression sur un autre téléphone. Pas de mot de passe.'))}</p>
      <div class="signin">
        <button class="btn google" type="button" data-signin="google"><svg class="i"><use href="#i-google"/></svg>Continuer avec Google</button>
        <button class="btn facebook" type="button" data-signin="facebook"><svg class="i"><use href="#i-facebook"/></svg>Continuer avec Facebook</button>
        <button class="btn mail" type="button" data-signin="email"><svg class="i"><use href="#i-mail"/></svg>Continuer avec mon e-mail</button>
      </div>`;
  } else {
    const u = session.user || {}, prov = (u.app_metadata && u.app_metadata.provider) || 'email';
    const how = { google: 'Google', facebook: 'Facebook', email: 'e-mail' }[prov] || prov;
    box.innerHTML = `<div class="acct"><span class="av">${player ? AVATARS[player.avatar] || '🙂' : '🙂'}</span><div><b>${esc(player ? player.pseudo : 'Sans pseudo')}</b><span class="muted small">${esc(fr(`Connecté avec ${how}${u.email ? ' · ' + u.email : ''}`))}</span></div></div>
      <p class="muted small">${esc(fr('Ta progression est enregistrée en ligne : connecte-toi avec le même compte sur un autre téléphone pour la retrouver.'))}</p>
      <div class="btns"><button class="btn ghost sm" type="button" id="pEdit">${player ? 'Changer de pseudo' : 'Choisir mon pseudo'}</button><button class="btn ghost sm" type="button" id="signOut">Se déconnecter</button></div>
      <button class="link" type="button" id="delData">Supprimer mes données</button>`;
  }
  $('#optSound').checked = state.sound; $('#optVibe').checked = state.vibe;
  const done = Object.keys(state.levels).length;
  $('#progressTxt').textContent = fr(`Niveau ${state.unlocked} débloqué · ${done} niveau${done > 1 ? 'x' : ''} réussi${done > 1 ? 's' : ''} · ${totalStars()} étoile${totalStars() > 1 ? 's' : ''}.`);
  $('#installBox').hidden = !installEvt;
}

/* --- classements --- */
let rkLevel = 0, rkPick = 1;
async function renderRanks() {
  $('#rkAll').classList.toggle('on', !rkLevel); $('#rkLvl').classList.toggle('on', !!rkLevel);
  $('#rkLvl').textContent = `Niveau ${rkPick}`; $('#rkLvlT').textContent = `Niveau ${rkPick}`;
  $('#lvlPick').hidden = !rkLevel;
  $('#ranks').textContent = ''; $('#ranksMsg').textContent = 'Chargement…'; $('#meRank').hidden = true;
  const r = await api('top', rkLevel ? { level: rkPick } : {});
  if (r.status !== 200) { $('#ranksMsg').textContent = fr('Classement indisponible : vérifie ta connexion.'); return; }
  $('#ranksMsg').textContent = r.rows.length ? '' : fr(rkLevel ? 'Personne n’a encore de score classé sur ce niveau. À toi !' : 'Le classement est vide pour l’instant : sois le premier !');
  $('#ranks').innerHTML = r.rows.map((x, i) => `<li class="${player && x.pseudo === player.pseudo ? 'me' : ''}"><span class="rk">${i + 1}</span><span class="av">${AVATARS[x.avatar] || '🙂'}</span><span class="nm">${esc(x.pseudo)}</span><span class="sc">${fmt(x.score)}</span></li>`).join('');
  if (r.mine) { $('#meRank').hidden = false; $('#meRank').innerHTML = `<span>${esc(fr('Ta place'))}</span><b>${r.mine.rank}${r.mine.rank === 1 ? 're' : 'e'} · ${fmt(r.mine.score)} pts</b>`; }
  else if (!session) { $('#meRank').hidden = false; $('#meRank').innerHTML = `<span class="muted">${esc(fr('Connecte-toi pour être classé.'))}</span><button class="btn sm primary" type="button" data-go="profil">Me connecter</button>`; }
}

/* ================= installation et mises à jour ================= */
let installEvt = null;
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').then(reg => {
    const ask = w => toastUpdate(w);
    if (reg.waiting) ask(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w && w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) ask(w); });
    });
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded && !(game && !game.over)) { reloaded = true; location.reload(); } });
}
function toastUpdate(w) {
  const el = document.createElement('div');
  el.className = 'toast good';
  el.textContent = 'Une nouvelle version est prête. ';
  const b = document.createElement('button');
  b.className = 'link'; b.type = 'button'; b.textContent = 'Mettre à jour';
  b.addEventListener('click', () => { w.postMessage('skipWaiting'); el.remove(); });
  el.append(b);
  $('#toasts').append(el);
}

/* ================= branchements ================= */
function wire() {
  addEventListener('hashchange', route);
  addEventListener('resize', () => { if (current === 'jeu') layout(); });
  document.addEventListener('click', e => {
    const t = e.target.closest('button,[data-go]');
    if (!t) return;
    if (t.dataset.go) return go(t.dataset.go);
    if (t.dataset.level) { const n = +t.dataset.level; if (n <= state.unlocked) openLevel(n); else toast(`Termine le niveau ${state.unlocked} pour débloquer la suite.`); return; }
    if (t.hasAttribute('data-close')) return t.closest('dialog').close();
    if (t.dataset.signin) { if (t.dataset.signin === 'email') { $('#fEmail').hidden = false; $('#fCode').hidden = true; $('#emErr').hidden = true; openDialog('#dEmail'); $('#eIn').focus(); } else signIn(t.dataset.signin); return; }
    if (t.dataset.av) { avatarPick = +t.dataset.av; for (const b of $$('#avatars button')) b.setAttribute('aria-checked', String(b === t)); return; }
    if (t.dataset.rk !== undefined) { rkLevel = +t.dataset.rk; renderRanks(); return; }
    switch (t.id) {
      case 'playNext': openLevel(state.unlocked); break;
      case 'dLevelPlay': startLevel(preview); break;
      case 'quitBtn': if (game && !game.over) openDialog('#dQuit'); else { leaving = true; go('carte'); } break;
      case 'dQuitOk': closeDialog('#dQuit'); game = null; leaving = true; go('carte'); break;
      case 'soundBtn': state.sound = !state.sound; persist(false); t.querySelector('use').setAttribute('href', state.sound ? '#i-sound' : '#i-mute'); toast(state.sound ? 'Sons activés.' : 'Sons coupés.'); break;
      case 'guessBtn': if (game && !game.over && !game.found && !busy) { $('#gIn').value = ''; $('#gIn').maxLength = game.diamond.length; renderDiamond(); openDialog('#dGuess'); $('#gIn').focus(); } break;
      case 'hintBtn': if (hints > 0) showHint(true); break;
      case 'dEndNext': closeDialog('#dEnd'); startLevel(game.lvl.n + 1); break;
      case 'dEndRetry': closeDialog('#dEnd'); startLevel(game.lvl.n); break;
      case 'dEndMap': closeDialog('#dEnd'); game = null; leaving = true; go('carte'); break;
      case 'pEdit': openPseudo(); break;
      case 'signOut': auth.signOut().then(() => { session = null; player = null; signedFor = null; renderProfile(); toast('Déconnecté. Ta progression reste sur ce téléphone.'); }); break;
      case 'delData': $('#dConfirmMsg').textContent = fr('Ton pseudo, tes scores et ta progression en ligne seront effacés. La progression sur ce téléphone reste.'); openDialog('#dConfirm'); break;
      case 'dConfirmOk': closeDialog('#dConfirm'); api('delete').then(r => { if (r.status === 200) { auth.signOut(); session = null; player = null; signedFor = null; renderProfile(); toast('Tes données en ligne sont supprimées.', 'good'); } else toast('Suppression impossible pour le moment.', 'bad'); }); break;
      case 'codeBack': $('#fEmail').hidden = false; $('#fCode').hidden = true; break;
      case 'rkPrev': rkPick = Math.max(1, rkPick - 1); renderRanks(); break;
      case 'rkNext': rkPick = Math.min(state.unlocked, rkPick + 1); renderRanks(); break;
      case 'installBtn': if (installEvt) { installEvt.prompt(); installEvt = null; renderProfile(); } break;
      case 'starsChip': toast(`${totalStars()} étoile${totalStars() > 1 ? 's' : ''} gagnée${totalStars() > 1 ? 's' : ''}.`); break;
    }
  });
  $('#fGuess').addEventListener('submit', submitGuess);
  $('#fPseudo').addEventListener('submit', savePseudo);
  $('#fEmail').addEventListener('submit', sendEmail);
  $('#fCode').addEventListener('submit', verifyCode);
  $('#gIn').addEventListener('input', () => { const v = LW.norm($('#gIn').value); if (v !== $('#gIn').value) $('#gIn').value = v; });
  $('#optSound').addEventListener('change', () => { state.sound = $('#optSound').checked; persist(false); });
  $('#optVibe').addEventListener('change', () => { state.vibe = $('#optVibe').checked; persist(false); });
  $('#dEnd').addEventListener('cancel', e => e.preventDefault());

  /* grille : glisser une lettre vers sa voisine, ou toucher deux lettres voisines */
  const bd = board();
  bd.addEventListener('pointerdown', e => {
    const t = e.target.closest('.t');
    if (!t || busy || !game || game.over) return;
    const idx = view.indexOf(+t.dataset.id);
    if (idx < 0) return;
    drag = { idx, x: e.clientX, y: e.clientY, moved: false };
    try { bd.setPointerCapture(e.pointerId); } catch { /* rien */ }
    sound('swap');
  });
  bd.addEventListener('pointermove', e => {
    if (!drag || drag.moved) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < cell * 0.32) return;
    drag.moved = true;
    const i = drag.idx, r = (i / 9) | 0, c = i % 9;
    let to = -1;
    if (Math.abs(dx) > Math.abs(dy)) to = dx > 0 ? (c < 8 ? i + 1 : -1) : (c > 0 ? i - 1 : -1);
    else to = dy > 0 ? (r < 8 ? i + 9 : -1) : (r > 0 ? i - 9 : -1);
    drag = null;
    select(-1);
    if (to >= 0) attempt(i, to);
  });
  bd.addEventListener('pointerup', () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.moved) return;
    if (sel < 0) select(d.idx);
    else if (sel === d.idx) select(-1);
    else if (LW.adjacent(sel, d.idx)) { const a = sel; select(-1); attempt(a, d.idx); }
    else select(d.idx);
    setCursor(d.idx, false);
  });
  bd.addEventListener('pointercancel', () => { drag = null; });
  bd.addEventListener('keydown', e => {
    if (!game) return;
    const mv = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -9, ArrowDown: 9 }[e.key];
    if (mv) {
      e.preventDefault();
      const n = cursor + mv;
      if (n < 0 || n > 80 || (Math.abs(mv) === 1 && ((n / 9) | 0) !== ((cursor / 9) | 0))) return;
      setCursor(n);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (sel < 0) select(cursor);
      else if (sel === cursor) select(-1);
      else if (LW.adjacent(sel, cursor)) { const a = sel; select(-1); attempt(a, cursor); }
      else select(cursor);
    } else if (e.key === 'Escape') select(-1);
  });
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (current === 'profil') renderProfile(); });
}

async function init() {
  wire();
  $('#soundBtn use').setAttribute('href', state.sound ? '#i-sound' : '#i-mute');
  registerSW();
  initAuth();
  try { await loadDict(); }
  catch { $('#loadMsg').textContent = fr('Impossible de charger le dictionnaire : vérifie ta connexion puis recharge la page.'); return; }
  if (!location.hash || location.hash === '#jeu') history.replaceState(null, '', location.pathname + location.search + '#carte');
  route();
}
init();
