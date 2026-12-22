/* Liloword · en plus : notifications (Web Push), publicité récompensée (désactivée tant qu'aucun compte n'est réglé),
   événements de saison, installation de l'appli. */
import { app, $, el, icon, toast, C, isIOS, standalone } from './util.js';
import { state, persist } from './store.js';
import { N, api, ensureGuest, track } from './net.js';
import { fullLivesAt } from './economy.js';

/* ---------- notifications ---------- */
const swReady = () => navigator.serviceWorker ? navigator.serviceWorker.ready : Promise.reject(new Error('pas de service worker'));
app.pushSupport = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function b64ToBytes(s) {
  const t = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), out = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) out[i] = t.charCodeAt(i);
  return out;
}
function subscribe() {
  return ensureGuest().then(() => N.vapid ? { key: N.vapid } : api('vapid')).then(r => {
    if (!r || !r.key) throw new Error('clé du serveur indisponible');
    N.vapid = r.key;
    return swReady().then(reg => reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(r.key) }));
  }).then(sub => {
    const n = state.settings.notif;
    return api('push_on', { sub: sub.toJSON(), hour: n.hour, tz: -new Date().getTimezoneOffset(), kinds: n.kinds });
  });
}
app.toggleNotif = on => {
  const n = state.settings.notif;
  if (!on) {
    n.on = false; persist(true);
    swReady().then(reg => reg.pushManager.getSubscription()).then(s => { if (s) { api('push_off', { endpoint: s.endpoint }); s.unsubscribe(); } }).catch(() => { /* rien */ });
    app.renderSettings && app.renderSettings();
    return;
  }
  if (!app.pushSupport()) { toast(isIOS() && !standalone() ? 'Sur iPhone : ajoute d’abord Liloword à l’écran d’accueil (Partager → Sur l’écran d’accueil).' : 'Les notifications ne sont pas disponibles sur ce navigateur.', 'bad', 6000); return; }
  Notification.requestPermission().then(p => {
    if (p !== 'granted') { toast('Notifications refusées : tu peux les autoriser dans les réglages du téléphone.', 'bad', 5000); return; }
    return subscribe().then(r => {
      if (r && r.status === 200) { n.on = true; persist(true); toast('Rappels activés.', 'good'); track('notif', 1); }
      else toast('Le serveur n’a pas pu enregistrer les rappels : réessaie.', 'bad');
      app.renderSettings && app.renderSettings();
    });
  }).catch(() => toast('Activation impossible pour le moment.', 'bad'));
};
/* suppression des données : le téléphone se désabonne aussi des rappels */
app.dropPush = () => swReady().then(reg => reg.pushManager.getSubscription()).then(s => s && s.unsubscribe()).catch(() => { /* rien */ });
app.updateNotif = () => { if (state.settings.notif.on) subscribe().catch(() => { /* hors ligne */ }); };
/* l'heure à laquelle les vies seront pleines : le serveur enverra « vies pleines » */
app.livesChanged = () => {
  if (!state.settings.notif.on || !state.settings.notif.kinds.includes('vies')) return;
  const at = fullLivesAt();
  if (at) api('push_lives', { at });
};
document.addEventListener('change', e => {
  if (e.target && e.target.id === 'set-hour') { state.settings.notif.hour = +e.target.value; persist(true); app.updateNotif(); }
});

/* ---------- publicité récompensée (Ad Placement API de Google) : seulement si un compte est réglé dans la configuration ---------- */
let adsOk = false;
function loadAds() {
  if (!C.ads || !C.ads.client || state.adsOff) return;
  window.adsbygoogle = window.adsbygoogle || [];
  window.adBreak = window.adConfig = function (o) { window.adsbygoogle.push(o); };
  const s = el('script', { async: true, src: 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(C.ads.client), crossorigin: 'anonymous', 'data-ad-frequency-hint': '30s' });
  s.onload = () => { window.adConfig({ preloadAdBreaks: 'on', sound: state.settings.sound ? 'on' : 'off' }); adsOk = true; };
  document.head.append(s);
}
app.adReady = () => adsOk && !N.plus;
app.watchAd = (name, done) => {
  if (!app.adReady()) { done(false); return; }
  let given = false;
  window.adBreak({ type: 'reward', name, beforeReward: show => show(), adViewed: () => { given = true; }, adDismissed: () => { /* pas de récompense */ },
    adBreakDone: () => { track('ad', given ? 1 : 0, { name }); done(given); } });
};

/* ---------- événements de saison (thème et cadeaux) ---------- */
const SEASONS = [
  { id: 'noel', from: '12-18', to: '01-02', title: 'Noël sucré', text: 'Jusqu’au 2 janvier : cadeaux du défi du jour doublés le week-end, et de la neige sur la carte.', double: 'weekend' },
  { id: 'ramadan27', from: '2027-02-08', to: '2027-03-09', title: 'Ramadan Moubarak', text: 'Pendant le Ramadan, des défis du soir et des cadeaux du jour doublés le vendredi.', double: 'friday' },
  { id: 'ramadan28', from: '2028-01-28', to: '2028-02-26', title: 'Ramadan Moubarak', text: 'Pendant le Ramadan, des cadeaux du jour doublés le vendredi.', double: 'friday' },
  { id: 'rentree', from: '09-01', to: '09-14', title: 'C’est la rentrée !', text: 'Deux semaines pour reprendre les mots : cadeaux du jour doublés le mercredi.', double: 'wednesday' },
  { id: 'paques', from: '2027-03-26', to: '2027-03-29', title: 'Week-end de Pâques', text: 'Cadeaux du jour doublés tout le week-end.', double: 'all' }
];
function season(d) {
  const iso = d.toISOString().slice(0, 10), md = iso.slice(5);
  return SEASONS.find(s => s.from.length === 10 ? iso >= s.from && iso <= s.to : s.from <= s.to ? md >= s.from && md <= s.to : md >= s.from || md <= s.to) || null;
}
/* week-end des cadeaux : le premier week-end de chaque mois, en plus des saisons */
app.giftDouble = () => {
  const d = new Date(Date.now() + N.skew), s = season(d), wd = d.getUTCDay();
  if (s) {
    if (s.double === 'all') return true;
    if (s.double === 'weekend' && (wd === 0 || wd === 6)) return true;
    if (s.double === 'friday' && wd === 5) return true;
    if (s.double === 'wednesday' && wd === 3) return true;
  }
  return (wd === 0 || wd === 6) && d.getUTCDate() <= 7;
};
app.renderSeason = box => {
  if (!box) return;
  const d = new Date(Date.now() + N.skew), s = season(d), first = (d.getUTCDay() === 0 || d.getUTCDay() === 6) && d.getUTCDate() <= 7;
  document.documentElement.setAttribute('data-season', s ? s.id.replace(/\d+$/, '') : '');
  box.textContent = '';
  box.hidden = !s && !first;
  if (s) box.append(icon('i-gift'), el('span', null, el('b', null, s.title), ' ' + s.text));
  else if (first) box.append(icon('i-gift'), el('span', null, el('b', null, 'Week-end des cadeaux'), ' : le cadeau du défi du jour est doublé.'));
};

/* ---------- installation de l'appli ---------- */
let deferred = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; track('install', 0, { step: 'proposee' }); if (app.refresh) app.refresh(); });
addEventListener('appinstalled', () => { deferred = null; track('install', 1, { step: 'installee' }); });
app.canInstall = () => !!deferred;
app.install = () => {
  if (!deferred) return;
  deferred.prompt();
  deferred.userChoice.then(c => { track('install', c.outcome === 'accepted' ? 1 : 0, { step: c.outcome }); deferred = null; app.refresh && app.refresh(); });
};
export function initExtras() {
  loadAds();
  if (standalone()) track('install', 1, { step: 'ouverte' });
  const tip = $('#install-tip');
  if (tip) tip.hidden = true;
}
