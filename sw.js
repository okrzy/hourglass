// Keeps a copy of the app on your device. It opens from that copy, so it starts fast
// and works with no internet. After opening, it checks for a newer version in the
// background and saves it for next time.
const CACHE = 'hourglass';
const FILES = ['./', 'app.css', 'manifest.webmanifest', 'vendor/preact.js', 'vendor/supabase.js',
  'js/main.js', 'js/config.js', 'js/util.js', 'js/store.js', 'js/timer.js', 'js/alerts.js', 'js/ui.js', 'js/chart.js', 'js/pages.js', 'js/forms.js', 'js/notifications.js',
  'fonts/inter-latin-400-normal.woff2', 'fonts/inter-latin-500-normal.woff2', 'fonts/inter-latin-600-normal.woff2', 'fonts/nunito-latin-800-normal.woff2',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => e.waitUntil(update().then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const version = async (r) => r.headers.get('etag') || r.clone().text();
// Gets every file, then saves them all or none, so you never end up with half an update.
async function update(front) {
  const cache = await caches.open(CACHE);
  const fresh = await Promise.all(FILES.map((f) => (f === './' && front ? front : fetch(f, { cache: 'no-cache' }))));
  if (fresh.some((r) => !r.ok)) throw new Error('A file is missing');
  // GitHub stamps all files within a second or two of each other. A bigger gap means some are
  // still from the last version. Nothing gets saved and the next time you open the app it tries again.
  const stamps = fresh.map((r) => Date.parse(r.headers.get('last-modified'))).filter((t) => t);
  if (Math.max(...stamps) - Math.min(...stamps) > 20000) throw new Error('The site is halfway through an update');
  const old = await Promise.all(FILES.map((f) => cache.match(f)));
  const diff = [];
  for (let i = 0; i < FILES.length; i++) if (!old[i] || (await version(old[i])) !== (await version(fresh[i]))) diff.push(i);
  const stamp = fresh[0].headers.get('last-modified');
  await Promise.all(diff.map((i) => cache.put(FILES[i], fresh[i])));
  await cache.put('last-check', new Response(JSON.stringify({ stamp, full: Date.now() })));
  if (diff.length && old[0]) (await self.clients.matchAll({ includeUncontrolled: true })).forEach((c) => c.postMessage('updated'));
}
let checked = 0;
async function refresh() {
  if (Date.now() - checked < 60000) return;
  checked = Date.now();
  // First look at one file. If its stamp is the same nothing changed. Once a day it checks
  // every file anyway, to be sure.
  const front = await fetch('./', { cache: 'no-cache' }), stamp = front.headers.get('last-modified');
  const note = await (await caches.open(CACHE)).match('last-check'), last = note ? await note.json() : {};
  if (!front.ok || (stamp && stamp === last.stamp && Date.now() - last.full < 86400000)) return;
  await update(front);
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
