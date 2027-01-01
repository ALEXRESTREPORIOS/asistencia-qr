// Red primero (con límite de 3 s) y copia local si no hay señal.
const CACHE = 'asistencia-v2';
const ARCHIVOS = ['./', 'index.html', 'estilos.css', 'app.js', 'config.js', 'manifest.webmanifest',
  'icono-192.png', 'icono-512.png', 'lib/jsQR.js', 'lib/qrcode.js'];
const LOGOS = ['logos/iglesia.svg', 'logos/iglesia-blanco.svg', 'logos/colegio.png'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(ARCHIVOS).then(() =>
    // El logo del colegio puede no estar todavía.
    Promise.all(LOGOS.map(l => c.add(l).catch(() => {}))))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const red = fetch(e.request).then(r => { if (r.ok) cache.put(e.request, r.clone()); return r; });
    red.catch(() => {});
    const limite = new Promise((_, no) => setTimeout(() => no(new Error('lento')), 3000));
    try { return await Promise.race([red, limite]); }
    catch (_) { return (await cache.match(e.request, { ignoreSearch: true })) || red; }
  })());
});
