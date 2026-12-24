/* Liloword · service worker : le jeu s'ouvre et se joue hors connexion ; il affiche aussi les rappels (notifications). */
'use strict';
const V = '7a7d940376';
const CACHE = 'liloword-' + V;
const PRECACHE = ["./","index.html","app.css?v=270412078e","js/app-5IVBBOSD.js","js/part-E4TOH3R5.js","js/part-WN5L5TB3.js","js/part-B6RULLMK.js","js/part-EORN7DWU.js","js/part-PHDJ3PZJ.js","manifest.webmanifest","fonts/fredoka-latin-700-normal.woff2","fonts/plus-jakarta-sans-latin-400-normal.woff2","fonts/plus-jakarta-sans-latin-600-normal.woff2","fonts/plus-jakarta-sans-latin-700-normal.woff2","fonts/plus-jakarta-sans-latin-800-normal.woff2","icons/icon-192.png","icons/icon-512.png","icons/favicon-32.png","icons/apple-touch-icon.png"];
const DATA = ["data/mots.fc?v=0f7e377c83","data/courants.txt?v=f4410b211b","data/niveaux-01.txt?v=d442fc3c11","data/niveaux-02.txt?v=cb2108a1d6","data/niveaux-03.txt?v=f50097274c","data/niveaux-04.txt?v=6ce034da17","data/niveaux-05.txt?v=4e525e63df","data/niveaux-06.txt?v=a6c48ddd01","data/niveaux-07.txt?v=39aa6dea87","data/niveaux-08.txt?v=3d56a58a5a","data/niveaux-09.txt?v=5fa08e2fd0","data/niveaux-10.txt?v=7181014219","data/niveaux-11.txt?v=2b8feac88c","data/niveaux-12.txt?v=18c5ec733d","data/niveaux-13.txt?v=a80dc092d0","data/niveaux-14.txt?v=35a5e9c600","data/niveaux-15.txt?v=bc31258ea1","data/niveaux-16.txt?v=f68cfd4cf3","data/niveaux-17.txt?v=f88bed5570","data/niveaux-18.txt?v=c0439bd357","data/niveaux-19.txt?v=45966402e1","data/niveaux-20.txt?v=5b178094d1","data/course.txt?v=924ee9f4e0","data/duel.txt?v=f7fe4a582b"];   // fichiers de mots et de niveaux : versionnés un par un, repris de l'ancien cache quand ils n'ont pas changé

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
