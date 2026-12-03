/**
 * Service worker: deja la app instalable y permite abrirla sin señal.
 * Estrategia: archivos propios desde caché y actualización en segundo plano.
 * Las llamadas a Apps Script (otro dominio, POST) nunca se cachean.
 * Al publicar cambios, sube VERSION para forzar la actualización.
 */
const VERSION = 'rendiciones-v1.5.0-escritorio';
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
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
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
      const enCache = await cache.match(req, { ignoreSearch: true });
      const red = fetch(req)
        .then((resp) => {
          if (resp.ok) cache.put(req, resp.clone());
          return resp;
        })
        .catch(() => enCache || Response.error());
      return enCache || red;
    })
  );
});
