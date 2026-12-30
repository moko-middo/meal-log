// オフライン用（ネット優先）と、ほかのアプリからの「共有」の受け取り
const CACHE = "meal-log-v3", SHARE = "meal-log-share";
const FILES = ["./", "index.html", "style.css", "app.js", "logic.js", "holidays.js", "store.js", "ai.js", "dinner.js", "review.js", "swaps.js", "recipes.js", "manifest.json", "icon-app-192.png", "icon-app-512.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith("meal-log-") && k !== CACHE && k !== SHARE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim())
));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (e.request.method === "POST" && url.pathname.endsWith("/share")) {
    e.respondWith((async () => {
      const back = (q) => Response.redirect(new URL("./?" + q, self.registration.scope), 303);
      try {
        const f = (await e.request.formData()).get("file");
        if (!f || typeof f === "string") return back("share=none");
        const c = await caches.open(SHARE);
        await c.put("shared-file", new Response(f, { headers: { "Content-Type": f.type || "application/octet-stream" } }));
        return back("share=1");
      } catch { return back("share=none"); }
    })());
    return;
  }
  if (e.request.method !== "GET") return;
  e.respondWith(
    fetch(e.request, { cache: "no-cache" })
      .then((r) => { if (r.ok && !url.search) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); } return r; })
      .catch(async () => (await caches.open(CACHE)).match(e.request, { ignoreSearch: true }).then((r) => r || Response.error()))
  );
});
