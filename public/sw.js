/* CineDheu Service Worker — shell, images & public non-VIP catalogue GETs only.
   CRITICAL: Never caches video segments (.mp4, .m3u8, .mpd, .ts, .m4s, .mkv),
   protected VIP stream responses, authentication cookies, or Firestore traffic. */
const VERSION = "cinedheu-next-v2";
const SHELL_CACHE = `${VERSION}-shell`;
const IMAGE_CACHE = `${VERSION}-images`;
const API_CACHE = `${VERSION}-api`;

const SHELL_URLS = ["/", "/browse", "/search", "/watchlist", "/history", "/settings", "/vip"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

function isVideoOrMediaSegment(url, request) {
  if (request.destination === "video" || request.destination === "audio") return true;
  const href = url.href.toLowerCase();
  return (
    /\.(mp4|m3u8|mpd|mkv|webm|ts|m4s|mov|aac)(\?|$)/.test(href) ||
    href.includes("fsl-cdn.movielinkbdcdn1.workers.dev") ||
    href.includes("r2.cloudflarestorage.com") ||
    href.includes("hls.newcdn.autos") ||
    url.pathname.startsWith("/api/catalogue/streams")
  );
}

function isSensitiveOrDynamic(url) {
  const path = url.pathname;
  const host = url.hostname;
  if (
    path.startsWith("/api/admin") ||
    path.startsWith("/api/user") ||
    path.startsWith("/api/auth") ||
    path.startsWith("/api/webhooks") ||
    path.startsWith("/api/app/status") ||
    path.startsWith("/api/health")
  ) {
    return true;
  }
  return (
    host.includes("firestore.googleapis.com") ||
    host.includes("identitytoolkit.googleapis.com") ||
    host.includes("securetoken.googleapis.com") ||
    host.includes("firebaseinstallations.googleapis.com") ||
    host.includes("fcmregistrations.googleapis.com") ||
    host.includes("stripe.com")
  );
}

function isPublicCatalogueApi(url) {
  return (
    url.pathname === "/api/catalogue/home" ||
    url.pathname === "/api/catalogue/details" ||
    url.pathname === "/api/catalogue/search"
  );
}

function isImage(url, request) {
  if (request.destination === "image") return true;
  const host = url.hostname;
  return (
    host.includes("img.movielinkapp.com") ||
    host.includes("image.tmdb.org") ||
    host.includes("i.ytimg.com")
  );
}

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res && res.ok && res.status === 200) {
      cache.put(request, res.clone()).catch(() => {});
    }
    return res;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (request.mode === "navigate") {
      const home = await cache.match("/");
      if (home) return home;
    }
    return new Response("Offline", { status: 503, statusText: "Offline" });
  }
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const net = fetch(request)
    .then((res) => {
      if (res && res.ok && res.status === 200) {
        cache.put(request, res.clone()).catch(() => {});
      }
      return res;
    })
    .catch(() => null);
  return cached || net || new Response("Offline", { status: 503 });
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const res = await fetch(request);
    if (res && res.ok) {
      cache.put(request, res.clone()).catch(() => {});
    }
    return res;
  } catch {
    return new Response("Offline", { status: 503 });
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (!/^https?:$/.test(url.protocol)) return;
  if (isVideoOrMediaSegment(url, request)) return;
  if (isSensitiveOrDynamic(url)) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, SHELL_CACHE));
    return;
  }
  if (isPublicCatalogueApi(url)) {
    event.respondWith(staleWhileRevalidate(request, API_CACHE));
    return;
  }
  if (isImage(url, request)) {
    event.respondWith(cacheFirst(request, IMAGE_CACHE));
  }
});
