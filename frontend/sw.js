/* Hermes Drop · service worker
   Red primero para tener siempre la última versión; la caché solo cubre cuando no hay conexión. */
const CACHE = "hermes-drop-v3";
const SHELL = [
  "/",
  "/src/css/app.css",
  "/src/js/app.js",
  "/src/js/api.js",
  "/src/js/create.js",
  "/src/js/explore.js",
  "/src/js/geo.js",
  "/src/js/icons.js",
  "/src/js/map.js",
  "/src/js/mine.js",
  "/src/js/session.js",
  "/src/js/seal.js",
  "/src/js/store.js",
  "/src/js/tools.js",
  "/src/js/tracker.js",
  "/src/js/ui.js",
  "/vendor/leaflet/leaflet.js",
  "/vendor/leaflet/leaflet.css",
  "/public/hermes-logo.svg",
  "/public/icons/icon-192.png",
  "/manifest.webmanifest"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // La API y los recursos externos (teselas del mapa) van directo a la red.
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api")) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();

          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }

        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request, { ignoreSearch: request.mode === "navigate" });

        return cached || (request.mode === "navigate" ? caches.match("/") : Response.error());
      })
  );
});
