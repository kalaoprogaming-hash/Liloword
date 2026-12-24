/* Liloword · l'application : navigation, branchements, démarrage. */
import { app, C, $, $$, toast, closeModal, modalOpen, modalLocked, trapFocus, setText, mmss } from './util.js';
import { state, persist, localOk, applySettings, getId, levelsDone } from './store.js';
import { D, loadLevels, loadCommon, loadDict, solution } from './data.js';
import { N, api, sync, sinceSync, flushPending, sendSave, ensureGuest, loadAuth, hasSession, track, flushEvents, reportError, online } from './net.js';
import * as E from './economy.js';
import * as GM from './game.js';
import * as S from './screens.js';
import { levelInfo } from './tutorial.js';
import { initExtras } from './extras.js';

/* jamais affichée dans le cadre d'un autre site (piège à clics) : cachée, et la page tente de reprendre toute la fenêtre */
if (window.top !== window.self) { document.documentElement.hidden = true; try { window.top.location.replace(location.href); } catch (e) { /* bloqué : elle reste cachée */ } }

C.version = C.version || '';
/* ================= navigation ================= */
const SCREENS = { accueil: 's-home', niveaux: 's-levels', jeu: 's-game', classement: 's-ranks', compte: 's-account', profil: 's-profile',
  boutique: 's-shop', reglages: 's-settings', duel: 's-duel' };
let stack = [], current = '', replacing = false, reloadWhenFree = false;
app.current = () => current;
export function go(name) { if (location.hash.slice(1) === name) show(name); else location.hash = name; }
/* retour : l'écran d'avant (par exemple la partie, après la boutique), sinon l'écran parent */
export function back(parent) {
  if (stack.length > 1) history.back();
  else { replacing = true; location.replace('#' + parent); }
}
/* barre d'onglets : l'onglet de l'écran affiché ; cachée pendant une partie */
const TAB_OF = { accueil: 'accueil', duel: 'accueil', niveaux: 'niveaux', classement: 'classement', compte: 'compte', profil: 'compte', boutique: 'compte', reglages: 'compte' };
function setTab(name) {
  const bar = $('#tabbar');
  if (!bar) return;
  bar.hidden = name === 'jeu';
  $$('#tabbar [data-go]').forEach(a => { if (a.dataset.go === TAB_OF[name]) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
}
function route() {
  let name = location.hash.slice(1);
  if (!SCREENS[name] || (name === 'jeu' && !GM.G)) {
    name = 'accueil';
    if (location.hash.slice(1) !== name) { replacing = true; location.replace('#' + name); return; }
  }
  if (replacing) { replacing = false; if (stack.length) stack[stack.length - 1] = name; else stack.push(name); }
  else if (stack.length > 1 && stack[stack.length - 2] === name) stack.pop();
  else if (stack[stack.length - 1] !== name) stack.push(name);
  show(name);
}
function show(name) {
  if (reloadWhenFree && name !== 'jeu') { location.reload(); return; }
  if (!modalLocked()) closeModal();
  if (name !== 'jeu' && current === 'jeu' && GM.G && !GM.G.done) { GM.clockStop(); GM.saveCur(); }
  current = name;
  $$('.screen').forEach(s => { const on = s.id === SCREENS[name]; s.classList.toggle('on', on); s.toggleAttribute('hidden', !on); });
  setTab(name);
  if (!D.levels) return;
  render(name);
  const h = $('#' + SCREENS[name] + ' h1');
  if (h && stack.length > 1) { h.setAttribute('tabindex', '-1'); try { h.focus({ preventScroll: true }); } catch (e) { /* rien */ } }
}
function render(name) {
  if (name === 'accueil') S.renderHome();
  else if (name === 'niveaux') S.renderLevels();
  else if (name === 'jeu') { GM.renderGame(); GM.clockRun(); }
  else if (name === 'classement') S.renderRanks();
  else if (name === 'compte') S.renderAccount();
  else if (name === 'profil') S.renderProfile();
  else if (name === 'boutique') S.renderShop();
  else if (name === 'reglages') S.renderSettings();
  else if (name === 'duel') S.renderDuel();
}
function refresh() { if (D.levels && current !== 'jeu') render(current); else S.renderInv(); }
Object.assign(app, {
  go, back, refresh, renderHome: S.renderHome, renderSettings: S.renderSettings, renderGame: GM.renderGame, openNoLives: S.openNoLives, openRules: S.openRules,
  rulesSummary: S.rulesSummary, openShopFor: S.openShopFor, receiveGifts: S.receiveGifts, duelResults: S.duelResults, startLevel: GM.startLevel,
  clockRun: GM.clockRun, rkTab: S.setRkTab
});

/* ================= chaque seconde : seulement ce qui change ================= */
let lastDay = -1;
function tick() {
  if (current === 'jeu') GM.tickGame();
  S.renderInv();
  const d = GM.todayDay();
  if (lastDay >= 0 && d !== lastDay) {   // minuit (heure universelle) : nouveau défi du jour, même si l'appli est restée ouverte
    if (state.curDay && state.curDay.n !== d) { state.curDay = null; persist(false); }
    GM.fetchDaily().then(() => { if (current === 'accueil') S.renderHome(); });
  }
  lastDay = d;
}

/* ================= aperçu d'un niveau (carte) ================= */
function openLevel(n) {
  const lv = D.levels[n - 1];
  if (!lv) return;
  const rec = state.lv[n], p = GM.levelPair(n, state.cur && state.cur.n === n ? state.cur : null);
  if (!rec && !lv.rules.boss && !lv.rules.via && !lv.rules.lock && !lv.rules.noundo && !lv.rules.chrono && !lv.rules.gold) { GM.startLevel(n); return; }
  import('./util.js').then(U => U.openModal(sh => {
    sh.append(U.el('h2', { id: 'm-title' }, (lv.rules.boss ? 'Boss · ' : '') + 'Niveau ' + n));
    sh.append(levelInfo(lv, p));
    if (rec) sh.append(U.el('p', { class: 'line' }, 'Ton meilleur : ' + U.plural(rec.m, 'coup', 'coups') + (rec.t ? ', ' + U.duree(rec.t) : '') + (rec.gem ? ' · gemme' : '') + (rec.md ? ' · médaille ' + ['', 'de bronze', 'd’argent', 'd’or'][rec.md] : '') + '.'));
    sh.append(U.el('div', { class: 'actions' }, U.el('button', { type: 'button', class: 'btn go', autofocus: true, onclick: () => { U.closeModal(); GM.startLevel(n); } }, rec ? 'Rejouer' : 'Jouer')));
  }));
}

/* ================= branchements ================= */
function wire() {
  addEventListener('hashchange', route);
  document.addEventListener('click', e => {
    const t = e.target.closest('button, a[data-go]');
    if (!t || t.hasAttribute("disabled")) return;
    if (t.dataset.k) { GM.typeKey(t.dataset.k); return; }
    if (t.dataset.pos !== undefined && t.classList.contains('cell')) { GM.selectCell(+t.dataset.pos); return; }
    if (t.dataset.level) { openLevel(+t.dataset.level); return; }
    if (t.dataset.back) { back(t.dataset.back); return; }
    if (t.dataset.go) { e.preventDefault(); go(t.dataset.go); return; }
    if (t.dataset.def) { GM.openDef(t.dataset.def); return; }
    if (t.dataset.rule && GM.G) { import('./util.js').then(U => U.openModal(sh => { sh.append(U.el('h2', { id: 'm-title' }, 'Règles du niveau'), S.rulesSummary(GM.G)); })); return; }
    if (t.dataset.report !== undefined) { if (t.dataset.report) S.openReport(t.dataset.report); return; }
    if (t.dataset.signin) { if (t.dataset.signin === 'email') S.openEmail(); else S.signIn(t.dataset.signin); return; }
    if (t.dataset.duel) { S.openDuel(t.dataset.duel); return; }
    if (current === 'boutique' && S.shopClick(t)) { S.renderInv(); return; }
    if (current === 'reglages' && S.settingsClick(t)) return;
    switch (t.id) {
      case 'key-ok': GM.validate(); break;
      case 'key-del': GM.erase(); break;
      case 'btn-undo': GM.undo(); break;
      case 'btn-hint': GM.useHint(); break;
      case 'btn-skip': GM.courseSkip(); break;
      case 'btn-more': GM.openMore(); break;
      case 'btn-leave': GM.leaveGame(); break;
      case 'btn-play': case 'tab-play': {
        const c = state.cur;
        if (c && c.mode === 'niveau' && D.levels[c.n - 1]) GM.startLevel(c.n);
        else { const n = S.nextLevel(); if (n) GM.startLevel(n); else go('niveaux'); }
        break;
      }
      case 'btn-daily': GM.startDaily(); break;
      case 'btn-zen': GM.startZen(); break;
      case 'btn-course': GM.startCourse(); break;
      case 'btn-duel': go('duel'); break;
      case 'du-new': S.newDuel(); break;
      case 'btn-inv': case 'btn-inv2': S.openInventory(); break;
      case 'btn-levels': go('niveaux'); break;
      case 'btn-ranks': go('classement'); break;
      case 'btn-shop': go('boutique'); break;
      case 'btn-profile': go('profil'); break;
      case 'btn-rules': S.openRules(); break;
      case 'btn-account': go('compte'); break;
      case 'btn-settings': case 'btn-settings2': go('reglages'); break;
      case 'tab-jour': case 'tab-etoiles': case 'tab-course': case 'tab-ligue': S.setRkTab(t.id.slice(4)); S.renderRanks(); break;
      case 'acc-pseudo': S.openPseudo(); break;
      case 'acc-out': S.signOut(); break;
      case 'acc-del': S.confirmDelete(); break;
      case 'ios-tip-x': state.iosTip = true; persist(false); $('#ios-tip').hidden = true; break;
      case 'code-tip-x': state.recoveryNoted = true; persist(false); $('#code-tip').hidden = true; break;
      case 'code-tip-go': go('compte'); break;
    }
  });
  $('#modal').addEventListener('click', e => { if (e.target === e.currentTarget && !modalLocked()) closeModal(); });
  document.addEventListener('keydown', e => {
    if (modalOpen()) { if (e.key === 'Escape' && !modalLocked()) closeModal(); trapFocus(e); return; }
    if (current !== 'jeu' || !GM.G || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const k = e.key, G = GM.G;
    if (/^[a-zA-Z]$/.test(k)) { GM.typeKey(k.toUpperCase()); e.preventDefault(); }
    else if (k === 'Backspace' || k === 'Delete') { GM.erase(); e.preventDefault(); }
    else if (k === 'Enter' && !(e.target && e.target.closest && e.target.closest('button:not(.key):not(.cell)'))) { GM.validate(); e.preventDefault(); }
    else if (k === 'ArrowLeft' || k === 'ArrowRight') {
      if (G.done) return;
      let s = G.sel < 0 ? (k === 'ArrowLeft' ? G.L : -1) : G.sel;
      for (let i = 0; i < G.L; i++) { s = (s + (k === 'ArrowLeft' ? -1 : 1) + G.L) % G.L; if (s !== G.k) break; }
      G.sel = s;
      GM.renderCurrent();
      e.preventDefault();
    }
  });
  addEventListener('online', () => { N.netFail = false; ensureGuest().then(() => { flushPending(); sendSave(); }); GM.fetchDaily(); });
  document.addEventListener('visibilitychange', onVisibility);
  addEventListener('pagehide', () => { sendSave(true); flushEvents(true); });
  if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applySettings);
  addEventListener('error', e => reportError(e.message, e.error && e.error.stack));
  addEventListener('unhandledrejection', e => reportError('Promesse : ' + (e.reason && e.reason.message || e.reason), e.reason && e.reason.stack));
}
let hiddenAt = 0;
function busy() { return current === 'jeu' && GM.G && !GM.G.done || modalOpen(); }
function onVisibility() {
  if (document.hidden) {
    hiddenAt = Date.now();
    if (GM.G && !GM.G.done) { GM.clockStop(); GM.saveCur(); }
    sendSave(true);
    flushEvents(true);
    if (reloadWhenFree) location.reload();
    return;
  }
  GM.clockRun();
  S.renderInv();
  if (Date.now() - hiddenAt > 60000) {
    if (swReg) swReg.update().catch(() => { /* hors ligne */ });
    if (online() && sinceSync() > 60000) sync(true);
    GM.fetchDaily();
    if (current === 'accueil') S.renderHome();
  }
}

/* ================= installation et mises à jour ================= */
let swReg = null;
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  let hadController = !!navigator.serviceWorker.controller, reloaded = false;
  const activate = w => { if (w && navigator.serviceWorker.controller) w.postMessage('skipWaiting'); };
  navigator.serviceWorker.register('sw.js').then(reg => {
    swReg = reg;
    activate(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; if (w) w.addEventListener('statechange', () => { if (w.state === 'installed') activate(w); }); });
  }).catch(() => { /* pas de mise en cache */ });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) { hadController = true; return; }
    if (reloaded) return;
    if (busy() && !document.hidden) { reloadWhenFree = true; return; }
    reloaded = true;
    location.reload();
  });
  navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.go) handleGo(e.data.go); });
}

/* ================= liens : ?go=defi, ?duel=CODE, ?parrain=CODE, retour de connexion ================= */
function handleGo(g0) {
  if (g0 === 'defi') GM.startDaily(); else if (g0 === 'niveaux') go('niveaux'); else if (g0 === 'jouer') $('#btn-play').click();
  else if (g0 === 'course') GM.startCourse(); else if (g0 === 'zen') GM.startZen();
}
function links() {
  const q = new URLSearchParams(location.search), out = {};
  if (q.get('parrain') && /^[0-9A-Za-z]{6}$/.test(q.get('parrain')) && !getId()) { state.ref = q.get('parrain').toUpperCase(); persist(false); }
  out.go = q.get('go'); out.duel = q.get('duel');
  if (q.get('supprime')) setTimeout(() => toast('Toutes tes données Liloword sont supprimées, en ligne et sur ce téléphone.', 'good', 6000), 300);
  const err = q.get('error_description') || new URLSearchParams(location.hash.slice(1)).get('error_description');
  if (err) toast(/not enabled/i.test(err) ? 'Cette connexion n’est pas encore activée sur le serveur.' : 'Connexion refusée : ' + err.slice(0, 120), 'bad', 6000);
  out.code = /[?&]code=/.test(location.search);
  if (q.toString() && !out.code) history.replaceState(null, '', location.pathname + (location.hash || '#accueil'));
  return out;
}
/* connexion Supabase réussie (retour de Google/Facebook, code reçu par e-mail) : l'invité devient ce compte */
let signedFor = null;
app.onSession = () => {
  if (!N.session || !N.session.user || signedFor === N.session.user.id) return;
  signedFor = N.session.user.id;
  if (/[?&]code=/.test(location.search)) history.replaceState(null, '', location.pathname + '#compte');
  sync(false, true).then(r => {
    if (!r) return;
    track('signin', 0, { p: (N.session.user.app_metadata || {}).provider });
    toast(N.player ? 'Re-bonjour, ' + N.player.pseudo + ' !' : 'Connexion réussie ! Ta progression est liée à ton compte.', 'good');
    if (!N.player) S.openPseudo();
  });
};

/* ================= démarrage ================= */
function init() {
  const t0 = performance.now();
  applySettings();
  GM.buildKeyboard();
  wire();
  registerSW();
  initExtras();
  const l = links();
  if (hasSession() || l.code) loadAuth().catch(() => { /* hors ligne */ });
  Promise.all([loadLevels(), loadCommon()]).then(() => {
    if (state.curDay && state.curDay.n !== GM.todayDay()) { state.curDay = null; persist(false); }
    setInterval(tick, 1000);
    route();
    track('open', Math.round(performance.now() - t0), { st: matchMedia && matchMedia('(display-mode: standalone)').matches ? 1 : 0, net: navigator.connection ? navigator.connection.effectiveType : '' });
    track('perf', Math.round(performance.now()), null);
    loadDict().catch(() => { /* réessaiera au lancement d'une partie */ });
    GM.fetchDaily();
    if (l.go) handleGo(l.go);
    if (l.duel && /^[A-Za-z0-9]{6}$/.test(l.duel)) S.openDuel(l.duel.toUpperCase());
    if (!localOk) toast('Ce navigateur n’enregistre pas la progression (navigation privée ?). Garde ton code de sauvegarde.', 'bad', 7000);
    // en ligne sans e-mail : un compte invité, puis la synchronisation
    if (navigator.onLine) ensureGuest().then(ok => { if (ok || N.session) sync(true); });
  }).catch(e => {
    console.error(e);
    toast('Impossible de charger le jeu. Vérifie ta connexion, puis recharge la page.', 'bad', 0, { label: 'Recharger', run: () => location.reload() });
  });
}
/* accès pour les tests automatiques : seulement dans la version de test (node tools/build.mjs --test), jamais dans le site publié */
if (__TEST__) self.LILOAPP = { game: () => GM.G, state: () => state, dict: () => D.dict, data: () => D.levels, common: () => D.common, solution: (from, g, avoid) => solution(from, g, avoid),
  screen: () => current, lives: () => E.lives().n, nextLife: E.nextLifeMs, elapsed: GM.elapsed, skew: () => N.skew, lastShare: () => GM.lastShare, course: () => GM.R, net: () => N, startLevel: n => GM.startLevel(n, true) };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
void setText; void mmss; void levelsDone; void api;
