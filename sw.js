/**
 * Service worker: deja la app instalable y permite abrirla sin señal.
 * Estrategia: primero la red (así cada publicación se ve al abrir la app) y, sin señal o si la red
 * tarda más de 4 s, la copia guardada. Las llamadas a Apps Script (otro dominio, POST) nunca se cachean.
 * Al publicar cambios, sube VERSION: la app se recarga sola cuando el service worker nuevo toma el control.
 */
const VERSION = 'rendiciones-v1.5.2-pdf';
const ESPERA_RED_MS = 4000;
const ARCHIVOS = [
  './',
  './index.html',
  './config.js',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/api.js',
  './js/estado.js',
  './js/utils.js',
  './js/auth.js',
  './js/rendicion.js',
  './js/firma.js',
  './js/captura.js',
  './js/admin.js',
  './js/exportar.js',
  './img/logo-yuval.png',
  './img/icono-192.png',
  './img/icono-512.png'
];

self.addEventListener('install', (e) => {
  // cache: 'reload' evita guardar copias viejas desde la caché HTTP del navegador
  e.waitUntil(
    caches.open(VERSION)
      .then((c) => c.addAll(ARCHIVOS.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((claves) => Promise.all(claves.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const red = fetch(req, { cache: 'no-cache' }).then((resp) => {
        if (resp.ok) cache.put(req, resp.clone());
        return resp;
      });
      red.catch(() => { /* sin señal: se maneja abajo */ });
      const guardada = () => cache.match(req, { ignoreSearch: true });
      try {
        // Red primero; si tarda demasiado (señal débil) se usa la copia guardada, si existe
        return await Promise.race([
          red,
          new Promise((resolver, rechazar) => setTimeout(async () => {
            const c = await guardada();
            if (c) resolver(c); else red.then(resolver, rechazar);
          }, ESPERA_RED_MS))
        ]);
      } catch {
        return (await guardada()) || Response.error();
      }
    })
  );
});
