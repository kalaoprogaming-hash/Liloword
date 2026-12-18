/* Liloword · service worker : le jeu s'ouvre et se joue hors connexion. */
'use strict';
importScripts('config.js?v=def5800c70');
const V = 'def5800c70';
const CACHE = 'liloword-' + V;
const DICT = 'mots.txt?d=' + self.LILO.dict.slice(0, 12);
const ASSETS = [
  './', 'index.html', 'app.css?v=' + V, 'app.js?v=' + V, 'engine.js?v=' + V, 'config.js?v=' + V, 'vendor/auth.js?v=' + V,
  'manifest.webmanifest', 'fonts/fredoka-latin-500-normal.woff2', 'fonts/fredoka-latin-700-normal.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/favicon-32.png', 'icons/apple-touch-icon.png', DICT
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // le dictionnaire change rarement : on le reprend de l'ancien cache s'il y est déjà
    for (const k of await caches.keys()) {
      if (k === CACHE) continue;
      const hit = await (await caches.open(k)).match(DICT);
      if (hit) { await c.put(DICT, hit); break; }
    }
    await c.addAll(ASSETS.filter(a => a !== DICT));
    if (!(await c.match(DICT))) await c.add(DICT);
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
