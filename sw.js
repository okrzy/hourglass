// Keeps a copy of the app on your device. It opens from that copy, so it starts fast
// and works with no internet. After opening, it checks for a newer version in the
// background and saves it for next time.
const CACHE = 'hourglass';
const FILES = ['./', 'app.css', 'manifest.webmanifest', 'vendor/preact.js', 'vendor/supabase.js',
  'js/main.js', 'js/config.js', 'js/util.js', 'js/store.js', 'js/timer.js', 'js/alerts.js', 'js/ui.js', 'js/chart.js', 'js/pages.js', 'js/forms.js',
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
  // Get every file first. If one fails, change nothing, so you never end up with half an update.
  const fresh = await Promise.all(FILES.map((f) => fetch(f, { cache: 'no-cache' })));
  if (fresh.some((r) => !r.ok)) return;
  const old = await Promise.all(FILES.map((f) => cache.match(f)));
  const diff = [];
  for (let i = 0; i < FILES.length; i++) if (!old[i] || (await version(old[i])) !== (await version(fresh[i]))) diff.push(i);
  if (!diff.length) return;
  await Promise.all(diff.map((i) => cache.put(FILES[i], fresh[i])));
  (await self.clients.matchAll()).forEach((c) => c.postMessage('updated'));
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return; // never touches your data
  const page = e.request.mode === 'navigate';
  e.respondWith(caches.open(CACHE).then((c) => c.match(page ? './' : e.request, { ignoreSearch: true })).then((hit) => hit || fetch(e.request)));
  if (page) e.waitUntil(new Promise((r) => setTimeout(r, 2000)).then(refresh).catch(() => {}));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => (cs[0] ? cs[0].focus() : self.clients.openWindow('./#/timer'))));
});
