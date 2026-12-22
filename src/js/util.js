/* Liloword · petits outils partagés : éléments, icônes, formats, son, vibrations, bulles, fenêtres, confettis.
   « app » relie les modules entre eux (chacun y range ce que les autres appellent). */
export const app = {};
export const C = __CONFIG__;   // eslint-disable-line no-undef
export const $ = (s, r) => (r || document).querySelector(s);
export const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
const SVGNS = 'http://www.w3.org/2000/svg';

function append(e, c) {
  if (c === null || c === undefined || c === false) return;
  if (Array.isArray(c)) { c.forEach(x => append(e, x)); return; }
  e.append(c.nodeType ? c : String(c));
}
export function el(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  if (attrs) for (const k of Object.keys(attrs)) {
    const v = attrs[k];
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.slice(0, 2) === 'on' && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids) append(e, c);
  return e;
}
export function icon(id, cls) {
  const s = document.createElementNS(SVGNS, 'svg'), u = document.createElementNS(SVGNS, 'use');
  s.setAttribute('class', cls || 'ic');
  s.setAttribute('aria-hidden', 'true');
  u.setAttribute('href', '#' + id);
  s.append(u);
  return s;
}
export const star = on => icon('i-star', on ? 'star-on' : 'star-off');
/* écrit un texte seulement s'il a changé (rien n'est redessiné chaque seconde sans raison) */
export function setText(e, t) { if (e && e.textContent !== t) e.textContent = t; }

const KMAP = '02654132104612305625504163';   // A→0 (fraise), B→2 (citron)… : 7 couleurs de bonbons
export function kc(ch) { const i = ch.charCodeAt(0) - 65; return 'k' + (i >= 0 && i < 26 ? KMAP[i] : 0); }
export const plural = (n, one, many) => n + ' ' + (n > 1 ? many : one);
export const rankTxt = n => n === 1 ? '1er' : n + 'e';
export function duree(s) {
  if (s === null || s === undefined) return '';
  s = Math.max(0, Math.round(s));
  if (s < 60) return s + ' s';
  const m = Math.floor(s / 60);
  if (m < 60) return m + ' min ' + String(s % 60).padStart(2, '0');
  return Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0');
}
export function mmss(s) {
  s = Math.max(0, Math.floor(s));
  const m = Math.floor(s / 60), h = Math.floor(m / 60);
  return (h ? h + ':' + String(m % 60).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0');
}
let fmtDate = null;
export function dateLabel(key) {
  const p = key.split('-').map(Number), d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  try { fmtDate = fmtDate || new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' }); return fmtDate.format(d); } catch (e) { return key; }
}
export const nf = n => { try { return n.toLocaleString('fr-FR'); } catch (e) { return String(n); } };

/* ---------- son et vibrations (réglables) ---------- */
let actx = null;
function tone(f, t, d, type, vol) {
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type || 'triangle';
  o.frequency.setValueAtTime(f, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol || 0.06, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(g); g.connect(actx.destination);
  o.start(t); o.stop(t + d + 0.02);
}
export function sound(kind) {
  if (!app.settings || !app.settings().sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const t = actx.currentTime;
    if (kind === 'write') tone(1500, t, 0.035, 'triangle', 0.02);
    else if (kind === 'erase') tone(320, t, 0.09, 'sine', 0.03);
    else if (kind === 'ok') { tone(523, t, 0.09); tone(784, t + 0.07, 0.13); }
    else if (kind === 'bad') tone(165, t, 0.2, 'sawtooth', 0.035);
    else if (kind === 'win') [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.09, 0.24));
    else if (kind === 'hint') tone(880, t, 0.12, 'sine', 0.04);
    else if (kind === 'coin') { tone(1318, t, 0.07, 'square', 0.025); tone(1760, t + 0.06, 0.12, 'square', 0.025); }
    else if (kind === 'tick') tone(1000, t, 0.03, 'sine', 0.02);
  } catch (e) { /* pas de son sur cet appareil */ }
}
export function buzz(ms) { try { if (app.settings && app.settings().vib && navigator.vibrate) navigator.vibrate(ms || 25); } catch (e) { /* rien */ } }
export const reducedMotion = () => document.documentElement.hasAttribute('data-reduce-motion') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

/* ---------- fenêtres (avec piège du focus) et petits mots ---------- */
let modalLock = false, lastFocus = null, onClose = null;
export function openModal(build, opts) {
  const m = $('#modal'), sh = $('#sheet');
  if (!m.classList.contains('on')) lastFocus = document.activeElement;
  modalLock = !!(opts && opts.lock);
  onClose = (opts && opts.onClose) || null;
  sh.textContent = '';
  sh.className = 'sheet' + (opts && opts.cls ? ' ' + opts.cls : '');
  if (!modalLock) sh.append(el('button', { type: 'button', class: 'x', 'aria-label': 'Fermer', onclick: closeModal }, icon('i-close')));
  build(sh);
  m.classList.add('on');
  $('#app').setAttribute('aria-hidden', 'true');
  sh.scrollTop = 0;
  setTimeout(() => { const f = sh.querySelector('[autofocus]'); (f || sh).focus(); }, 0);
}
export function closeModal() {
  const m = $('#modal');
  if (!m.classList.contains('on')) return;
  modalLock = false;
  m.classList.remove('on');
  $('#app').removeAttribute('aria-hidden');
  const f = onClose; onClose = null;
  if (lastFocus && lastFocus.focus && document.contains(lastFocus)) try { lastFocus.focus({ preventScroll: true }); } catch (e) { /* rien */ }
  if (f) f();
}
export const modalOpen = () => $('#modal').classList.contains('on');
export const modalLocked = () => modalLock;
/* Tab reste dans la fenêtre ouverte */
export function trapFocus(e) {
  if (e.key !== 'Tab' || !modalOpen()) return;
  const f = $$('#sheet button:not([disabled]), #sheet a[href], #sheet input, #sheet select, #sheet textarea, #sheet [tabindex="0"]').filter(x => x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
  else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
}
let toastT = 0;
export function toast(msg, kind, ms, action) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast on' + (kind ? ' ' + kind : '');
  if (action) t.append(el('button', { type: 'button', onclick: action.run }, action.label));
  clearTimeout(toastT);
  if (ms !== 0) toastT = setTimeout(() => t.classList.remove('on'), ms || 3400);
}
const CONF = ['#ff5c8a', '#ff9f1c', '#ffd23f', '#2ec4b6', '#4d8bff', '#a066e8', '#6ccb3f'];
export function confetti(n) {
  if (reducedMotion()) return;
  const box = el('div', { class: 'confetti', 'aria-hidden': 'true' });
  for (let i = 0; i < (n || 70); i++) {
    const p = el('i');
    p.style.left = (Math.random() * 100) + '%';
    p.style.background = CONF[i % CONF.length];
    p.style.setProperty('--d', (1.4 + Math.random() * 1.2).toFixed(2) + 's');
    p.style.setProperty('--w', (Math.random() * 0.5).toFixed(2) + 's');
    p.style.setProperty('--x', Math.round(Math.random() * 160 - 80) + 'px');
    p.style.setProperty('--r', Math.round(Math.random() * 720 - 360) + 'deg');
    box.append(p);
  }
  document.body.append(box);
  setTimeout(() => box.remove(), 3400);
}
/* rangée de bonbons pour un mot (aperçu, règles, définitions) */
export function tiles(word, cls) {
  const r = el('span', { class: 'tiles ' + (cls || ''), 'aria-hidden': 'true' });
  for (const ch of word) r.append(el('span', { class: 'tile ' + kc(ch) }, ch));
  return r;
}
export function isIOS() { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
export function standalone() { return navigator.standalone === true || !!(window.matchMedia && matchMedia('(display-mode: standalone)').matches); }
