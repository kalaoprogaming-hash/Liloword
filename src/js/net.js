/* Liloword · serveur : compte invité automatique, connexion Supabase (chargée seulement quand elle sert), sauvegarde en ligne,
   parties envoyées et rejouées par le serveur, file d'attente hors connexion, statistiques anonymes et erreurs. */
import { app, C, toast } from './util.js';
import { state, persist, getId, setId, onPersist, trimDays, applySettings } from './store.js';
import { D } from './data.js';

export const N = { skew: 0, session: null, player: null, hidden: false, netFail: false, me: null, plus: false, admin: false, vapid: null, refInfo: null, recovery: null };
export const clock = () => Date.now() + N.skew;

/* ---------- connexion Supabase (e-mail, Google, Facebook) : bibliothèque chargée à la demande ---------- */
let auth = null, authP = null;
const AUTH_KEY = 'liloword-auth';
export const hasSession = () => { try { return !!localStorage.getItem(AUTH_KEY); } catch (e) { return false; } };
export function loadAuth() {
  if (auth) return Promise.resolve(auth);
  if (!authP) authP = import('./auth.js').then(m => {
    auth = new m.AuthClient({ url: C.supabase + '/auth/v1', headers: { apikey: C.key }, storageKey: AUTH_KEY, storage: localStorage,
      persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' });
    auth.onAuthStateChange((ev, s) => {
      N.session = s;
      if (s && (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION')) setTimeout(() => app.onSession && app.onSession(ev), 0);
      if (ev === 'SIGNED_OUT') { N.player = null; app.refresh && app.refresh(); }
    });
    return auth.getSession().then(r => { N.session = r.data.session; return auth; }, () => auth);
  }).catch(e => { authP = null; throw e; });
  return authP;
}
export const authClient = () => auth;

/* ---------- appels à la fonction ---------- */
export function api(op, body, ms, keepalive) {
  const headers = { 'Content-Type': 'application/json' };
  const id = getId();
  if (id) headers['x-lilo-id'] = id.pid + '.' + id.token;
  const ready = N.session && auth ? auth.getSession().then(r => { N.session = r.data.session; }, () => { /* hors ligne */ }) : Promise.resolve();
  return ready.then(() => {
    if (N.session) headers.Authorization = 'Bearer ' + N.session.access_token;
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms || 10000);
    return fetch(C.fn, { method: 'POST', headers, body: JSON.stringify(Object.assign({ op }, body || {})), signal: ctl.signal, keepalive: !!keepalive })
      .then(r => r.json().catch(() => ({})).then(j => { j.status = r.status; if (typeof j.now === 'number') N.skew = j.now - Date.now(); return j; }))
      .catch(() => ({ status: 0 }))
      .then(j => { clearTimeout(t); if (j.status === 0 || j.status >= 500) N.netFail = true; else N.netFail = false; return j; });
  });
}
export function getJSON(q, ms) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms || 8000);
  return fetch(C.fn + '?' + q, { signal: ctl.signal }).then(r => r.json().then(j => { j.status = r.status; if (typeof j.now === 'number') N.skew = j.now - Date.now(); return j; }))
    .catch(() => ({ status: 0 })).then(j => { clearTimeout(t); return j; });
}
export const online = () => !!(getId() || N.session);

/* ---------- compte invité : créé tout seul, sans e-mail ; la progression part en ligne dès la première partie ---------- */
let guestP = null;
export function ensureGuest() {
  if (getId()) return Promise.resolve(true);
  if (!guestP) guestP = api('guest', { seed: Object.keys(state.lv).length ? state.seed : undefined, ref: state.ref || undefined }).then(r => {
    guestP = null;
    if (r.status !== 200 || !r.pid) return false;
    setId({ pid: r.pid, token: r.token });
    state.seed = r.seed;
    state.recovery = r.recovery;
    state.refCode = r.refCode;
    persist(false);
    track('install', 0, { step: 'compte' });
    return true;
  });
  return guestP;
}

/* ---------- sauvegarde légère (bonus, série, coffres…) ---------- */
let saveT = 0, saveDirty = false;
export function saveSoon() {
  if (!online()) return;
  saveDirty = true;
  clearTimeout(saveT);
  saveT = setTimeout(sendSave, 1500);
}
onPersist(saveSoon);
export function saveBlob() {
  return { hints: state.hints, plus: state.plus, lives: state.lives, bonbons: state.bonbons, combo: state.combo, bestCombo: state.bestCombo,
    streak: state.streak, bestStreak: state.bestStreak, invAt: state.invAt, chests: state.chests, days: state.days, stats: state.stats,
    badges: state.badges, owned: state.owned, seen: state.seen, settings: { skin: state.settings.skin }, md: medals() };
}
function medals() { const o = {}; for (const k of Object.keys(state.lv)) if (state.lv[k].md || state.lv[k].gem) o[k] = [state.lv[k].md || 0, state.lv[k].gem ? 1 : 0]; return o; }
export function sendSave(keepalive) {
  clearTimeout(saveT);
  if (!online() || !saveDirty) return Promise.resolve(null);
  saveDirty = false;
  return api('save', { data: saveBlob() }, 10000, keepalive === true).then(r => {
    if (r.status !== 200) saveDirty = true;
    else { if (r.fixed) applyFixed(r.fixed); state.synced = Date.now(); persist(false); }
    return r;
  });
}
/* le serveur a corrigé une sauvegarde impossible (bonus au-delà du plafond, thème jamais acheté) : l'appli reprend sa version */
function applyFixed(f) {
  for (const k of ['hints', 'plus', 'bonbons']) if (typeof f[k] === 'number') state[k] = f[k];
  if (f.lives && typeof f.lives.n === 'number') state.lives = { n: f.lives.n, at: +f.lives.at || 0 };
  if (f.owned && typeof f.owned === 'object') state.owned = Object.assign({}, f.owned);
  if (f.settings && typeof f.settings.skin === 'string' && state.settings.skin !== f.settings.skin) { state.settings.skin = f.settings.skin; applySettings(); }
  state.invAt = Date.now();
  if (app.refresh) app.refresh();
}
/* « déconnecter mes autres appareils » : les autres téléphones perdent leur jeton ; avec un compte, ses autres sessions aussi */
export function logoutOthers() {
  return api('logout_others', {}).then(r => {
    if (r.status !== 200) return null;
    const a = N.session ? loadAuth() : null;
    return (a ? a.then(x => x.signOut({ scope: 'others' })).catch(() => null) : Promise.resolve()).then(() => r.gone || 0);
  });
}

/* ---------- parties envoyées au serveur (rejouées coup par coup) ; hors connexion : en file d'attente ---------- */
export function queue(item) {
  state.pend = state.pend.filter(p => !(p.op === item.op && p.kind === item.kind && p.n === item.n && p.day === item.day && p.code === item.code));
  state.pend.push(item);
  if (state.pend.length > 80) state.pend.shift();
  persist(false);
}
export function send(item) {
  if (!online()) { queue(item); return Promise.resolve(null); }
  return api(item.op || 'submit', item).then(r => {
    if (r.status === 0 || r.status >= 500) { queue(item); return null; }
    if (r.status === 200) { state.synced = Date.now(); persist(false); }
    return r;
  });
}
export function flushPending() {
  if (!online() || !state.pend.length) return Promise.resolve();
  const items = state.pend.slice();
  state.pend = [];
  persist(false);
  return items.reduce((p, item) => p.then(() => api(item.op || 'submit', item).then(r => { if (r.status === 0 || r.status >= 500) queue(item); })), Promise.resolve());
}

/* ---------- synchronisation : ce qui a été joué ailleurs revient, ce qui a été joué ici part ---------- */
let lastPull = 0, syncing = null;
/* fresh : une synchronisation déjà en cours (lancée avant la connexion) ne suffit pas, on en refait une après elle */
export function sync(quiet, fresh) {
  if (syncing) return fresh ? syncing.then(() => sync(quiet)) : syncing;
  lastPull = Date.now();
  syncing = api('me').then(r => {
    if (r.status !== 200) { if (r.status === 401 && getId() && !N.session) { setId(null); return ensureGuest().then(ok => ok ? null : null); } return null; }
    const id = getId();
    if (id && r.pid && r.pid !== id.pid) setId({ pid: r.pid, token: id.token });   // fusion : ce téléphone suit le compte
    N.me = r; N.player = r.player; N.hidden = !!r.hidden; N.plus = !!r.plus; N.admin = !!r.admin; N.vapid = r.vapid; N.refInfo = r.ref;
    if (r.seed > 0 && r.seed !== state.seed) state.seed = r.seed;   // les mêmes versions des niveaux sur tous les appareils
    if (r.ref && r.ref.code) state.refCode = r.ref.code;
    const srv = {};
    (r.levels || []).forEach(x => {
      srv[x[0]] = x;
      const loc = state.lv[x[0]], tm = x[4] && loc && loc.t ? Math.min(x[4], loc.t) : (x[4] || (loc && loc.t) || undefined);
      if (!loc || x[1] < loc.m || (x[1] === loc.m && x[2] > loc.s)) state.lv[x[0]] = Object.assign({}, loc || {}, { m: x[1], s: Math.max(x[2], loc ? loc.s : 0), c: x[3], g: x[5] || x[3], t: tm, gem: !!x[6] || !!(loc && loc.gem) });
      else if (tm) loc.t = tm;
    });
    if (r.reveals) for (const k of Object.keys(r.reveals)) if (/^\d+$/.test(k) && r.reveals[k] > (state.reveal[k] || 0)) state.reveal[k] = Math.min(99, r.reveals[k]);
    mergeSave(r.save);
    const up = [];
    for (const n of Object.keys(state.lv)) {
      const loc = state.lv[n], s = srv[n];
      if ((loc.g || loc.c) && (!s || loc.m < s[1]) && !loc.v2) up.push([+n, loc.g || loc.c, loc.t || null]);
    }
    up.sort((a, b) => a[0] - b[0]);
    persist(false);
    const gifts = (r.gifts || []).filter(g => !(state.claimed || []).includes(g.id));
    return sendLevels(up).then(() => flushPending()).then(() => { if (gifts.length && app.receiveGifts) app.receiveGifts(gifts); })
      .then(() => { if (!N.netFail && !state.pend.length) { state.synced = Date.now(); persist(false); } return r; });
  }).finally(() => { syncing = null; app.refresh && app.refresh(); if (!quiet && N.player) { /* rien de plus */ } });
  return syncing;
}
export const sinceSync = () => Date.now() - lastPull;
function mergeSave(sv) {
  if (!sv || typeof sv !== 'object') return;
  if (typeof sv.invAt === 'number' && sv.invAt > state.invAt) {   // bonus et vies : la sauvegarde la plus récente gagne
    for (const k of ['hints', 'plus', 'bonbons', 'combo']) if (typeof sv[k] === 'number' && sv[k] >= 0) state[k] = sv[k];
    if (sv.lives && typeof sv.lives.n === 'number') state.lives = { n: Math.min(5, Math.max(0, sv.lives.n)), at: +sv.lives.at || 0 };
    state.invAt = sv.invAt;
  }
  if (sv.streak && typeof sv.streak.n === 'number' && (sv.streak.last > state.streak.last || (sv.streak.last === state.streak.last && sv.streak.n > state.streak.n))) state.streak = { n: sv.streak.n, last: sv.streak.last };
  for (const k of ['bestCombo', 'bestStreak']) if (typeof sv[k] === 'number' && sv[k] > state[k]) state[k] = sv[k];
  if (sv.chests && typeof sv.chests === 'object') for (const k of Object.keys(sv.chests)) if (/^\d+$/.test(k)) state.chests[k] = 1;
  if (sv.days && typeof sv.days === 'object') for (const k of Object.keys(sv.days)) {
    const a = state.days[k], b = sv.days[k];
    if (b && (!a || (b.m && (!a.m || b.m < a.m)))) state.days[k] = b;
  }
  if (sv.stats && typeof sv.stats === 'object') for (const k of Object.keys(state.stats)) if (typeof sv.stats[k] === 'number' && sv.stats[k] > state.stats[k]) state.stats[k] = sv.stats[k];
  if (sv.badges && typeof sv.badges === 'object') for (const k of Object.keys(sv.badges)) if (!state.badges[k]) state.badges[k] = sv.badges[k];
  if (sv.owned && typeof sv.owned === 'object') for (const k of Object.keys(sv.owned)) state.owned[k] = 1;
  if (sv.seen && typeof sv.seen === 'object') for (const k of Object.keys(sv.seen)) if (!state.seen[k]) state.seen[k] = sv.seen[k];
  if (sv.md && typeof sv.md === 'object') for (const k of Object.keys(sv.md)) {
    const l = state.lv[k], m = sv.md[k];
    if (l && Array.isArray(m)) { l.md = Math.max(l.md || 0, m[0] || 0); if (m[1]) l.gem = true; }
  }
  trimDays();
}
/* niveaux faits hors connexion : envoyés par paquets de 100 (le serveur revérifie chaque partie) */
function sendLevels(up) {
  if (!up.length) return Promise.resolve(null);
  return api('batch', { levels: up.slice(0, 100) }, 20000).then(r => {
    if (r && r.status === 200 && r.refused) for (const e of r.errors || []) { const n = +String(e).split(' ')[0]; if (state.lv[n]) state.lv[n].v2 = 1; }
    return r && r.status === 200 && up.length > 100 ? sendLevels(up.slice(100)) : r;
  });
}

/* ---------- statistiques anonymes (désactivables) et erreurs ---------- */
let evq = [], evT = 0;
export function track(kind, n, v) {
  if (!state.settings.stats) return;
  evq.push([kind, Number.isFinite(n) ? n : null, v || null, Date.now()]);
  if (evq.length > 200) evq.shift();
  clearTimeout(evT);
  evT = setTimeout(flushEvents, evq.length >= 20 ? 0 : 15000);
}
export function flushEvents(keepalive) {
  clearTimeout(evT);
  if (!evq.length || !navigator.onLine) return;
  const items = evq.splice(0, 50);
  api('ev', { items }, 8000, keepalive === true).then(r => { if (r.status === 0) evq = items.concat(evq).slice(-200); });
}
let errs = 0;
export function reportError(msg, stack) {
  if (errs++ > 5 || !navigator.onLine) return;
  api('err', { msg: String(msg).slice(0, 500), stack: String(stack || '').slice(0, 2000), ver: C.version || '', url: location.pathname + location.hash });
}
export { D };
