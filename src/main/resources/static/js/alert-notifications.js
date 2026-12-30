const ENABLED_KEY = "skycast-alert-notifications";
const SEEN_KEY = "skycast-alert-notifications-seen";
const LIMIT = 150;

function defaultStorage() {
    try { return globalThis.localStorage; } catch { return null; }
}

function safeRead(storage, key) {
    try { return storage?.getItem(key); } catch { return null; }
}

function safeWrite(storage, key, value) {
    try { storage?.setItem(key, value); } catch { /* Private browsing may disable storage. */ }
}

function readSeen(storage, now) {
    try {
        const entries = JSON.parse(safeRead(storage, SEEN_KEY) || "[]");
        return new Map(entries.filter(entry => Array.isArray(entry) && typeof entry[0] === "string"
            && Number.isFinite(entry[1]) && entry[1] > now).slice(-LIMIT));
    } catch { return new Map(); }
}

function warningKey(alert) {
    const severity = String(alert.severity || "unknown").toLowerCase();
    return JSON.stringify([alert.url || [alert.event, alert.headline, alert.expires], severity]);
}

async function showBrowserNotification(NotificationApi, title, options, stillCurrent) {
    if (!stillCurrent()) return false;
    try {
        new NotificationApi(title, options);
        return true;
    } catch {
        // Mobile browsers often require a service worker, even for page-triggered notices.
        const workers = globalThis.navigator?.serviceWorker;
        if (!workers) throw new Error("Notifications unavailable");
        const registration = await workers.register("/alert-notifications-sw.js");
        let timer;
        try {
            const ready = registration.active ? registration : await Promise.race([
                workers.ready,
                new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Notification worker unavailable")), 8000); })
            ]);
            if (!stillCurrent()) return false;
            await ready.showNotification(title, options);
            return true;
        } finally { clearTimeout(timer); }
    }
}

export function createAlertNotifier({
    NotificationApi = globalThis.Notification,
    storage = defaultStorage(),
    secure = globalThis.isSecureContext !== false,
    now = Date.now,
    show = (title, options, stillCurrent) => showBrowserNotification(NotificationApi, title, options, stillCurrent)
} = {}) {
    let enabled = safeRead(storage, ENABLED_KEY) === "true";
    let savedPreference = safeRead(storage, ENABLED_KEY);
    const seen = readSeen(storage, now());
    const pending = new Set();

    function state() {
        if (!secure || typeof NotificationApi?.requestPermission !== "function") return "unsupported";
        if (NotificationApi.permission === "denied") return "blocked";
        // Respect another tab's toggle without losing in-memory consent if storage is unavailable.
        const saved = safeRead(storage, ENABLED_KEY);
        if (saved !== null && saved !== undefined && saved !== savedPreference) {
            enabled = saved === "true";
            savedPreference = saved;
        }
        return enabled && NotificationApi.permission === "granted" ? "enabled" : "disabled";
    }

    function setEnabled(value) {
        enabled = value;
        safeWrite(storage, ENABLED_KEY, String(value));
        savedPreference = safeRead(storage, ENABLED_KEY);
    }

    async function toggle() {
        const current = state();
        if (current === "unsupported" || current === "blocked") return current;
        if (current === "enabled") {
            setEnabled(false);
            return state();
        }
        try {
            // Only called by the user's button gesture, never by a forecast or a page load.
            const permission = NotificationApi.permission === "granted"
                ? "granted" : await NotificationApi.requestPermission();
            setEnabled(permission === "granted");
        } catch { setEnabled(false); }
        return state();
    }

    async function notify(alerts, isCurrent = () => true) {
        let failed = false;
        for (const alert of alerts) {
            const expires = Date.parse(alert.expires);
            const valid = () => state() === "enabled" && isCurrent() && expires > now();
            // Only confirmed, currently unexpired official warnings are notified.
            if (!valid() || !alert.event || !Number.isFinite(expires)) continue;
            const key = warningKey(alert);
            const deliver = async () => {
                if (!valid() || pending.has(key) || (seen.get(key) || 0) > now()
                    || readSeen(storage, now()).has(key)) return;
                pending.add(key);
                try {
                    const severity = String(alert.severity || "unknown");
                    const title = "SkyCast: " + String(alert.event).slice(0, 80);
                    const options = {
                        body: (severity + " warning: " + (alert.headline || alert.event)).slice(0, 220),
                        tag: "skycast-" + key
                    };
                    if (!await show(title, options, valid)) return;
                    const recent = readSeen(storage, now());
                    for (const [id, expiry] of seen) if (expiry > now()) recent.set(id, expiry);
                    recent.set(key, expires);
                    seen.clear();
                    for (const entry of [...recent].slice(-LIMIT)) seen.set(...entry);
                    safeWrite(storage, SEEN_KEY, JSON.stringify([...seen]));
                } catch { failed = true; }
                finally { pending.delete(key); }
            };
            // Serialize delivery across tabs on browsers that implement Web Locks.
            const locks = globalThis.navigator?.locks;
            if (locks?.request) {
                try { await locks.request("skycast-weather-alert-notification", deliver); }
                catch { await deliver(); }
            } else await deliver();
        }
        return { failed };
    }
    return { state, toggle, notify };
}
