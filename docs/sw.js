/* Liloword · service worker : le jeu s'ouvre et se joue hors connexion. */
'use strict';
importScripts('config.js?v=abb3f854a4');
const V = 'abb3f854a4';
const CACHE = 'liloword-' + V;
const DATA = [
  'mots.txt?d=' + self.LILO.dict.slice(0, 12),
  'courants.txt?d=' + self.LILO.common.slice(0, 12),
  'niveaux.txt?d=' + self.LILO.levels.slice(0, 12)
];
const ASSETS = [
  './', 'index.html', 'app.css?v=' + V, 'app.js?v=' + V, 'engine.js?v=' + V, 'config.js?v=' + V, 'vendor/auth.js?v=' + V,
  'manifest.webmanifest', 'fonts/fredoka-latin-500-normal.woff2', 'fonts/fredoka-latin-700-normal.woff2',
  'fonts/atkinson-hyperlegible-latin-400-normal.woff2', 'fonts/atkinson-hyperlegible-latin-700-normal.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/favicon-32.png', 'icons/apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // les fichiers de mots changent rarement : on les reprend de l'ancien cache quand ils y sont déjà
    for (const k of await caches.keys()) {
      if (k === CACHE) continue;
      const old = await caches.open(k);
      for (const d of DATA) { const hit = await old.match(d); if (hit && !(await c.match(d))) await c.put(d, hit); }
    }
    await c.addAll(ASSETS);
    for (const d of DATA) if (!(await c.match(d))) await c.add(d);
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
    const net = fetch(req).then(res => { if (res.ok) c.put('./', res.clone()); return res; });
    return await Promise.race([net, new Promise((_, no) => setTimeout(() => no(new Error('lent')), 3500))]);
  } catch {
    return (await c.match('./')) || (await c.match('index.html')) || fetch(req);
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
