// Chop Chop service worker: caches the app shell so saved recipes open offline. Never caches /api.
const VERSION = "chopchop-v7";
const SHELL = [
  "/", "/styles.css", "/manifest.webmanifest",
  "/js/app.js", "/js/art.js", "/js/demo.js", "/js/core/parse.js", "/js/core/units.js", "/js/core/recipe.js", "/js/core/artkeys.js", "/js/core/sync.js",
  "/fonts/archivo-black.woff2", "/fonts/space-grotesk.woff2", "/icons/icon-192.png", "/icons/logo.svg",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  // Navigations (the app, /share, any route) are the shell at "/": Cloudflare redirects /index.html to "/",
  // and a redirected response cannot answer a navigation.
  const shell = e.request.mode === "navigate";
  const key = shell ? "/" : e.request;
  // Network first with a 3-second limit, so a deploy shows up at once and weak kitchen Wi-Fi falls back to the cache.
  e.respondWith((async () => {
    const cached = await caches.match(key);
    try {
      const res = await Promise.race([fetch(e.request), new Promise((_, no) => setTimeout(() => no(new Error("slow")), cached ? 3000 : 15000))]);
      if (res.ok && !res.redirected && !shell) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
      if (shell && res.ok && !res.redirected && url.pathname === "/") { const copy = res.clone(); caches.open(VERSION).then((c) => c.put("/", copy)); }
      // A redirected answer cannot serve a navigation: rebuild it as a plain response.
      if (shell && res.redirected) return new Response(res.body, { status: res.status, headers: res.headers });
      return res;
    } catch {
      return cached || (await caches.match("/")) || Response.error();
    }
  })());
});
