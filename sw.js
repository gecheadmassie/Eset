// Daily Word service worker: offline support + reminder notifications.
// Change VERSION whenever you upload a new index.html or verses.js, so phones pick up the update.
const VERSION = 'dailyword-v3';
importScripts('verses.js');
const CORE = ['./', './index.html', './verses.js', './config.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin && !/fonts\.(googleapis|gstatic)\.com$/.test(new URL(req.url).hostname)) return;
  if (req.mode === 'navigate' || /\/(verses|config)\.js$/.test(new URL(req.url).pathname)) {
    // Pages and data: network first (so updates arrive), saved copy when offline.
    e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(VERSION).then(c => c.put(req.mode === 'navigate' ? './index.html' : req, copy)); return r; })
      .catch(() => caches.match(req.mode === 'navigate' ? './index.html' : req)));
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => {
    if (r.ok || r.type === 'opaque') { const copy = r.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
    return r;
  })));
});

// A reminder arrives from the server: { s: time slot 0-5, m: 'v' verse | 'p' prayer, l: 'b' | 'a' | 'e' }
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) {}
  const n = dwNote(d.s ?? 0, d.m || 'v', d.l || 'b', new Date());
  e.waitUntil(self.registration.showNotification(n.title, {
    body: n.body, icon: 'icon-192.png', badge: 'icon-192.png', tag: n.tag, data: { url: n.url }
  }));
});

// Tapping a reminder opens the app at that verse or prayer.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    for (const c of cs) if ('focus' in c) { c.navigate(url); return c.focus(); }
    return clients.openWindow(url);
  }));
});
