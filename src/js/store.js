/* Liloword · progression sur le téléphone (deux copies, la plus récente gagne), réglages et identité du joueur.
   Version 3 : reprend automatiquement une sauvegarde de la version 2. */
import { app, toast } from './util.js';

const KEY = 'liloword-v3', COPY = 'liloword-v3-copie', OLD = ['liloword-v2', 'liloword-v2-copie'], IDKEY = 'liloword-id';
export let localOk = (function () { try { localStorage.setItem('liloword-essai', '1'); localStorage.removeItem('liloword-essai'); return true; } catch (e) { return false; } })();

function readSave(k, v) {
  try { const s = JSON.parse(localStorage.getItem(k) || 'null'); return s && typeof s === 'object' && s.v === v ? s : null; } catch (e) { return null; }
}
export function newSeed() {
  let x = 0;
  try { x = crypto.getRandomValues(new Uint32Array(1))[0]; } catch (e) { x = Math.floor(Math.random() * 4294967296); }
  return (x >>> 1) || 1;
}
export const DEFAULT_SETTINGS = { sound: true, vib: true, text: 0, theme: 'auto', motion: 'auto', stats: true, skin: 'bonbons',
  notif: { on: false, hour: 18, kinds: ['jour', 'serie', 'vies'] } };

function fill(s) {
  s.v = 3;
  const obj = (k, d) => { if (!s[k] || typeof s[k] !== 'object' || Array.isArray(s[k])) s[k] = d; };
  const num = (k, d) => { if (typeof s[k] !== 'number' || !isFinite(s[k])) s[k] = d; };
  obj('lv', {}); obj('days', {}); obj('chests', {}); obj('reveal', {}); obj('badges', {}); obj('seen', {}); obj('owned', {});
  num('hints', 3); num('plus', 1); num('bonbons', 0); num('combo', 0); num('bestCombo', 0); num('invAt', 0); num('bestStreak', 0);
  if (!s.lives || typeof s.lives.n !== 'number') s.lives = { n: 5, at: 0 };
  if (!s.streak || typeof s.streak.n !== 'number') s.streak = { n: 0, last: -9 };
  if (!Array.isArray(s.pend)) s.pend = [];
  if (!Array.isArray(s.ops)) s.ops = [];
  if (!Array.isArray(s.duels)) s.duels = [];
  obj('stats', {});
  for (const k of ['words', 'hints', 'boosts', 'secs', 'wins', 'fails', 'dailies', 'gems', 'golds', 'rare', 'medals', 'courseBest', 'courses', 'duels', 'duelsWon', 'zen', 'reveals', 'chests', 'combos', 'bought'])
    if (typeof s.stats[k] !== 'number') s.stats[k] = 0;
  obj('settings', {});
  for (const k of Object.keys(DEFAULT_SETTINGS)) if (s.settings[k] === undefined) s.settings[k] = JSON.parse(JSON.stringify(DEFAULT_SETTINGS[k]));
  if (typeof s.sound === 'boolean') { s.settings.sound = s.sound; delete s.sound; }   // version 2
  if (!(s.seed > 0)) s.seed = newSeed();
  if (s.cur && s.cur.mode === 'jour') { s.curDay = s.cur; s.cur = null; }
  if (s.rules) { s.seen.rules = 1; delete s.rules; }
  if (s.tipUndo) { s.seen.undo = 1; delete s.tipUndo; }
  return s;
}
function loadState() {
  let a = readSave(KEY, 3), b = readSave(COPY, 3), s = a && b ? ((b.saved || 0) > (a.saved || 0) ? b : a) : a || b;
  if (!s) {   // ancienne version : progression reprise telle quelle (niveaux gagnés, bonus, série)
    const o1 = readSave(OLD[0], 2), o2 = readSave(OLD[1], 2), o = o1 && o2 ? ((o2.saved || 0) > (o1.saved || 0) ? o2 : o1) : o1 || o2;
    s = o ? Object.assign({}, o, { migrated: 2 }) : {};
    if (o) {   // les étoiles comptaient les mots annulés : on garde le meilleur des deux
      for (const k of Object.keys(s.lv || {})) { const r = s.lv[k]; if (r && r.c) { const path = String(r.c).split(' ').length - 1; if (path < r.m) r.m = path; } }
      s.cur = null; s.curDay = null;   // les niveaux ont changé : une partie commencée repart de zéro
    }
  }
  return fill(s);
}
export const state = loadState();
app.state = () => state;
app.settings = () => state.settings;

let warnedLocal = false, saveSoon = null, wiped = false;
export function onPersist(f) { saveSoon = f; }
/* suppression des données : tout ce que Liloword garde sur le téléphone (progression, identité, session, réglages) */
export function wipeLocal() {
  wiped = true;
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('liloword')) localStorage.removeItem(k); } catch (e) { /* rien */ }
}
export function persist(sync) {
  if (wiped) return;
  state.saved = Date.now();
  const txt = JSON.stringify(state);
  try {
    localStorage.setItem(KEY, txt);
    localStorage.setItem(COPY, txt);
    localOk = true;
  } catch (e) {
    localOk = false;
    if (!warnedLocal) { warnedLocal = true; toast('Ta progression ne peut pas être enregistrée sur ce téléphone (stockage plein ou navigation privée).', 'bad', 7000); }
  }
  if (sync && saveSoon) saveSoon();
}
/* demande au navigateur de ne jamais effacer la sauvegarde de lui-même (une seule fois, après une première réussite) */
export function keepForever() {
  if (state.persistAsked || !navigator.storage || !navigator.storage.persist) return;
  state.persistAsked = true;
  navigator.storage.persisted().then(p => p || navigator.storage.persist()).catch(() => { /* pas pris en charge */ });
}

/* ---------- identité : compte invité (jeton secret sur le téléphone) ---------- */
export function getId() { try { const x = JSON.parse(localStorage.getItem(IDKEY) || 'null'); return x && x.pid && x.token ? x : null; } catch (e) { return null; } }
export function setId(x) { try { if (x) localStorage.setItem(IDKEY, JSON.stringify(x)); else localStorage.removeItem(IDKEY); } catch (e) { /* rien */ } }

/* ---------- réglages : thème, taille du texte, animations ---------- */
export function applySettings() {
  const s = state.settings, h = document.documentElement, dark = s.theme === 'sombre' || (s.theme === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  h.toggleAttribute('data-dark', dark);
  h.setAttribute('data-text', String(s.text || 0));
  h.setAttribute('data-skin', s.skin || 'bonbons');
  h.toggleAttribute('data-reduce-motion', s.motion === 'reduit');
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute('content', dark ? '#14243a' : '#49b6f5');
}

/* ---------- petits calculs sur la progression ---------- */
export function totalStars() { let t = 0; for (const k of Object.keys(state.lv)) t += state.lv[k].s || 0; return t; }
export function levelsDone() { return Object.keys(state.lv).length; }
export function gemsCount() { let t = 0; for (const k of Object.keys(state.lv)) if (state.lv[k].gem) t++; return t; }
export function medalsCount(min) { let t = 0; for (const k of Object.keys(state.lv)) if ((state.lv[k].md || 0) >= (min || 1)) t++; return t; }
export function trimDays() {
  const keys = Object.keys(state.days).sort();
  while (keys.length > 120) delete state.days[keys.shift()];
}
