/* Liloword · service worker : le jeu s'ouvre et se joue hors connexion ; il affiche aussi les rappels (notifications). */
'use strict';
const V = '__V__';
const CACHE = 'liloword-' + V;
const PRECACHE = __PRECACHE__;
const DATA = __DATA__;   // fichiers de mots et de niveaux : versionnés un par un, repris de l'ancien cache quand ils n'ont pas changé

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    for (const k of await caches.keys()) {
      if (k === CACHE || !k.startsWith('liloword-')) continue;
      const old = await caches.open(k);
      for (const d of DATA) { const hit = await old.match(d); if (hit && !(await c.match(d))) await c.put(d, hit); }
    }
    await c.addAll(PRECACHE);
    for (const d of DATA) if (!(await c.match(d))) { try { await c.add(d); } catch (err) { /* il viendra à la demande */ } }
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE && k.startsWith('liloword-')) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(req.mode === 'navigate' ? page(req) : asset(req));
});
async function page(req) {
  const c = await caches.open(CACHE);
  try {
    const net = fetch(req).then(res => { if (res.ok && new URL(req.url).pathname.endsWith('/')) c.put('./', res.clone()); return res; });
    return await Promise.race([net, new Promise((_, no) => setTimeout(() => no(new Error('lent')), 3500))]);
  } catch {
    return (await c.match(req, { ignoreSearch: true })) || (await c.match('./')) || (await c.match('index.html')) || fetch(req);
  }
}
async function asset(req) {
  const c = await caches.open(CACHE);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === 'basic') c.put(req, res.clone());
  return res;
}

/* ---------- rappels ---------- */
self.addEventListener('push', e => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch { m = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(m.title || 'Liloword', {
    body: m.body || '', tag: m.tag || 'liloword', icon: 'icons/icon-192.png', badge: 'icons/favicon-32.png', data: { url: m.url || './' }, renotify: false
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil((async () => {
    for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) {
      if (c.url.startsWith(self.registration.scope)) { await c.focus(); const go = new URL(url).searchParams.get('go'); if (go) c.postMessage({ go }); return; }
    }
    await self.clients.openWindow(url);
  })());
});
