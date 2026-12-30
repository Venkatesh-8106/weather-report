import { fetchJson } from "./weather-api.js";
import { createAlertNotifier } from "./alert-notifications.js";

let notifier;
let latestWarnings = [];
let latestCurrent = () => false;
let notificationBusy = false;
const notificationLabels = {
    enabled: ["Disable notifications", "Weather notifications are on while SkyCast is open."],
    disabled: ["Enable notifications", "Optional browser notifications for official warnings while SkyCast is open."],
    blocked: ["Notifications blocked", "Allow notifications in your browser site settings to enable them."],
    unsupported: ["Notifications unavailable", "This browser cannot send notifications. Warnings still appear here."]
};

function renderNotificationControl(failed = false) {
    if (!notifier) return;
    const state = notifier.state();
    const button = element("alert-notifications-toggle");
    const [label, description] = notificationLabels[state];
    button.textContent = label;
    button.disabled = notificationBusy || state === "unsupported" || state === "blocked";
    button.setAttribute("aria-pressed", String(state === "enabled"));
    element("alert-notifications-status").textContent = failed && state === "enabled"
        ? "The browser could not display a notification. Warnings still appear here." : description;
}

async function notifyLatest() {
    if (!notifier) return;
    const current = latestCurrent;
    const warnings = latestWarnings;
    const result = await notifier.notify(warnings, () => current() && latestCurrent === current && latestWarnings === warnings);
    if (latestCurrent === current && latestWarnings === warnings) renderNotificationControl(result.failed);
}

export function initAlertNotifications() {
    notifier = createAlertNotifier();
    renderNotificationControl();
    element("alert-notifications-toggle").addEventListener("click", async () => {
        if (notificationBusy) return;
        notificationBusy = true;
        renderNotificationControl();
        try { await notifier.toggle(); }
        finally { notificationBusy = false; renderNotificationControl(); }
        await notifyLatest();
    });
    globalThis.window?.addEventListener?.("focus", () => renderNotificationControl());
    globalThis.window?.addEventListener?.("storage", () => renderNotificationControl());
}

let refreshTimer;
const element = id => document.getElementById(id);
const severityRank = { extreme: 4, severe: 3, moderate: 2, minor: 1, unknown: 0 };

function alertSeverity(alert) {
    const level = String(alert.severity || "").toLowerCase();
    return Object.hasOwn(severityRank, level) ? level : "unknown";
}

function setState(state, badge, message, severity = "unknown") {
    element("weather-alerts").dataset.state = state;
    element("weather-alerts").dataset.severity = severity;
    element("alerts-badge").textContent = badge;
    element("alerts-status").textContent = message;
}

function setSource(href, label) {
    element("alert-source").href = href;
    element("alert-source").textContent = label;
}

function checked() {
    const timestamp = element("alerts-checked");
    timestamp.textContent = "Last checked " + new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    timestamp.hidden = false;
}

export function resetWeatherAlerts() {
    latestWarnings = [];
    latestCurrent = () => false;
    clearTimeout(refreshTimer);
    element("alerts-list").replaceChildren();
    element("alerts-checked").hidden = true;
    setState("idle", "Select a city", "Search a location to check available official weather alerts.");
    setSource("https://severeweather.wmo.int/", "Official warning portals (WMO)");
}

function isUnitedStates(location) {
    const code = (location.countryCode || "").toUpperCase();
    const country = (location.country || "").toLowerCase();
    return code === "US" || ["us", "usa", "united states", "united states of america"].includes(country);
}

function officialLink(value) {
    try {
        const url = new URL(value);
        return url.protocol === "https:" && ["api.weather.gov", "www.weather.gov", "weather.gov", "sachet.ndma.gov.in"].includes(url.hostname)
            ? url.href : null;
    } catch { return null; }
}

function createWarning(alert) {
    const item = document.createElement("li");
    const severity = alertSeverity(alert);
    item.dataset.severity = severity;
    const header = document.createElement("div");
    header.className = "alert-card-heading";
    const title = document.createElement("strong");
    title.textContent = alert.event || "Weather alert";
    const badge = document.createElement("span");
    badge.className = "alert-severity";
    badge.textContent = severity === "unknown" ? "Severity unknown" : severity;
    header.append(title, badge);
    const description = document.createElement("p");
    description.textContent = alert.headline || alert.event || "See the official warning details.";
    item.append(header, description);
    if (alert.expires && !Number.isNaN(Date.parse(alert.expires))) {
        const expiry = document.createElement("small");
        expiry.textContent = "Expires " + new Date(alert.expires).toLocaleString();
        item.append(expiry);
    }
    const href = officialLink(alert.url);
    if (href) {
        const link = document.createElement("a");
        link.href = href;
        link.textContent = "Official alert details";
        link.target = "_blank";
        link.rel = "noreferrer";
        item.append(link);
    }
    return item;
}

export async function loadWeatherAlerts(location, isCurrent) {
    if (!isCurrent()) return;
    clearTimeout(refreshTimer);
    const india = (location.countryCode || "").toUpperCase() === "IN"
        || (location.country || "").toLowerCase() === "india";
    if (!isUnitedStates(location) && !india) {
        element("alerts-list").replaceChildren();
        element("alerts-checked").hidden = true;
        setState("unsupported", "Local alerts", "Live official alerts are not integrated for this location. Check your local weather authority.");
        setSource("https://severeweather.wmo.int/", "World Meteorological Organization warnings");
        return;
    }
    setSource(india ? "https://sachet.ndma.gov.in/" : "https://www.weather.gov/",
        india ? "Official SACHET warnings (NDMA)" : "US alerts from the National Weather Service");
    const previousState = element("weather-alerts").dataset.state;
    if (previousState !== "active") setState("loading", "Checking", india
        ? "Checking SACHET weather warnings..." : "Checking National Weather Service alerts...");
    try {
        const params = new URLSearchParams({
            latitude: String(location.latitude), longitude: String(location.longitude)
        });
        let endpoint = "/api/weather/alerts";
        if (india) {
            const areas = [...new Set([location.name, location.locality, location.city, ...(location.areas || [])]
                .filter(name => name && name !== location.region && name !== location.country))].slice(0, 12);
            if (!areas.length) throw new Error("Area name unavailable");
            for (const area of areas) params.append("area", area);
            params.delete("latitude");
            params.delete("longitude");
            endpoint += "/india";
        }
        const alerts = await fetchJson(`${endpoint}?${params}`, "Weather alerts");
        if (!isCurrent()) return;
        if (!Array.isArray(alerts)) throw new Error("Invalid alerts response");
        const active = alerts.filter(alert => alert && typeof alert === "object" &&
            (!alert.expires || !Number.isFinite(Date.parse(alert.expires)) || Date.parse(alert.expires) > Date.now()))
            .sort((a, b) => severityRank[alertSeverity(b)] - severityRank[alertSeverity(a)]);
        element("alerts-list").replaceChildren(...active.map(createWarning));
        if (active.length) {
            setState("active", `${active.length} active warning${active.length === 1 ? "" : "s"}`,
                india ? `${active.length} active SACHET weather warning(s) matching area names. Check the affected area in each warning.`
                    : `${active.length} active official alert(s) for this location.`,
                alertSeverity(active[0]));
        } else {
            setState("none", "No active alerts found", india
                ? "No active English-language SACHET warnings matched these area names. Coverage may be incomplete."
                : "No active NWS alerts returned for this location. Stay informed through official updates.");
        }
        checked();
        latestWarnings = active;
        latestCurrent = isCurrent;
        void notifyLatest();
    } catch {
        if (!isCurrent()) return;
        element("alerts-list").replaceChildren();
        element("alerts-checked").hidden = true;
        latestWarnings = [];
        latestCurrent = () => false;
        setState("error", "Alerts unavailable", india
            ? "SACHET warnings could not be checked. Consult the official warning portal."
            : "Official alerts could not be checked. Consult weather.gov for current warnings.");
    }
    if (isCurrent()) {
        refreshTimer = setTimeout(() => loadWeatherAlerts(location, isCurrent), 300000);
        refreshTimer.unref?.();
    }
}