// Keeps a copy of the app on your device. It opens from that copy, so it starts fast
// and works with no internet. After opening, it checks for a newer version in the
// background and saves it for next time.
const CACHE = 'hourglass';
const FILES = ['./', 'app.css', 'manifest.webmanifest', 'vendor/preact.js', 'vendor/supabase.js',
  'js/main.js', 'js/config.js', 'js/util.js', 'js/store.js', 'js/timer.js', 'js/alerts.js', 'js/ui.js', 'js/chart.js', 'js/pages.js', 'js/forms.js', 'js/notifications.js',
  'fonts/inter-latin-400-normal.woff2', 'fonts/inter-latin-500-normal.woff2', 'fonts/inter-latin-600-normal.woff2', 'fonts/nunito-latin-800-normal.woff2',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const version = async (r) => r.headers.get('etag') || r.clone().text();
let checked = 0;
async function refresh() {
  if (Date.now() - checked < 60000) return;
  checked = Date.now();
  const cache = await caches.open(CACHE);
  // First look at one file. GitHub stamps every file with the time of the last upload, so if
  // the stamp is the same nothing changed. Once a day it checks every file anyway, to be sure.
  const front = await fetch('./', { cache: 'no-cache' }), stamp = front.headers.get('last-modified');
  const note = await cache.match('last-check'), last = note ? await note.json() : {};
  if (!front.ok || (stamp && stamp === last.stamp && Date.now() - last.full < 86400000)) return;
  // Get every file before saving any. If one fails, change nothing, so you never end up with half an update.
  const fresh = await Promise.all(FILES.map((f) => (f === './' ? front : fetch(f, { cache: 'no-cache' }))));
  if (fresh.some((r) => !r.ok)) return;
  const old = await Promise.all(FILES.map((f) => cache.match(f)));
  const diff = [];
  for (let i = 0; i < FILES.length; i++) if (!old[i] || (await version(old[i])) !== (await version(fresh[i]))) diff.push(i);
  await Promise.all(diff.map((i) => cache.put(FILES[i], fresh[i])));
  await cache.put('last-check', new Response(JSON.stringify({ stamp, full: Date.now() })));
  if (diff.length) (await self.clients.matchAll()).forEach((c) => c.postMessage('updated'));
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return; // never touches your data
  const page = e.request.mode === 'navigate';
  e.respondWith(caches.open(CACHE).then((c) => c.match(page ? './' : e.request, { ignoreSearch: true })).then((hit) => hit || fetch(e.request)));
  if (page) e.waitUntil(new Promise((r) => setTimeout(r, 2000)).then(refresh).catch(() => {}));
});
// ---- notifications
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* show the fallback below */ }
  e.waitUntil((async () => {
    // If you're already looking at the app, keep it quiet. It rings by itself.
    const looking = (await self.clients.matchAll({ type: 'window' })).some((c) => c.visibilityState === 'visible');
    await self.registration.showNotification(m.title || 'Hourglass', { body: m.body || '', tag: m.tag || 'hourglass', silent: looking && m.tag === 'timer', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: m.url || '/' } });
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const go = (e.notification.data && e.notification.data.url) || '/timer';
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => { if (!cs[0]) return self.clients.openWindow('./#' + go); cs[0].postMessage({ go }); return cs[0].focus(); }));
});
