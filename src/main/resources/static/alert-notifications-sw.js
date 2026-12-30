// One worker for the PWA and page-triggered notifications. No background push,
// no weather API or map-tile caching, and no stale weather shown while offline.
const CACHE = "skycast-offline-v1";
const OFFLINE_PAGE = "/offline.html";

self.addEventListener("install", event => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE);
        await cache.add(new Request(OFFLINE_PAGE, { cache: "reload" }));
        await self.skipWaiting();
    })());
});

self.addEventListener("activate", event => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(keys.filter(key => key.startsWith("skycast-offline-") && key !== CACHE)
            .map(key => caches.delete(key)));
        await self.clients.claim();
    })());
});

self.addEventListener("fetch", event => {
    const request = event.request;
    if (request.method !== "GET" || request.mode !== "navigate") return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin || !["/", "/index.html"].includes(url.pathname)) return;
    // Live navigation always goes to the network. Only the offline message is cached.
    event.respondWith(fetch(request).catch(async () => {
        const offline = await caches.match(OFFLINE_PAGE, { cacheName: CACHE });
        return offline || new Response("SkyCast is offline. Connect to the internet for live weather and warnings.",
            { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }));
});

self.addEventListener("notificationclick", event => {
    event.notification.close();
    event.waitUntil((async () => {
        const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        const page = windows.find(client => new URL(client.url).origin === self.location.origin);
        if (page) await page.focus();
        else await self.clients.openWindow("/");
    })());
});
