// Page-triggered notifications only: no fetch interception, caching or push subscription.
self.addEventListener("notificationclick", event => {
    event.notification.close();
    event.waitUntil((async () => {
        const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        const page = windows.find(client => new URL(client.url).origin === self.location.origin);
        if (page) await page.focus();
        else await self.clients.openWindow("/");
    })());
});
