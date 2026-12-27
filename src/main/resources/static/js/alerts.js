import { fetchJson } from "./weather-api.js";

let refreshTimer;
const element = id => document.getElementById(id);

export function resetWeatherAlerts() {
    clearTimeout(refreshTimer);
    element("alerts-list").replaceChildren();
    element("alerts-status").textContent = "Search a location to check available alerts.";
    element("alert-source").href = "https://www.weather.gov/";
    element("alert-source").textContent = "US alerts from the National Weather Service";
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

export async function loadWeatherAlerts(location, isCurrent) {
    const india = (location.countryCode || "").toUpperCase() === "IN"
        || (location.country || "").toLowerCase() === "india";
    if (!isUnitedStates(location) && !india) {
            element("alerts-status").textContent = "Check your local weather authority for warnings.";
            element("alert-source").href = "https://severeweather.wmo.int/";
            element("alert-source").textContent = "World Meteorological Organization warnings";
        return;
    }
    element("alert-source").href = india ? "https://sachet.ndma.gov.in/" : "https://www.weather.gov/";
    element("alert-source").textContent = india ? "Official SACHET warnings (NDMA)" : "US alerts from the National Weather Service";
    element("alerts-status").textContent = india ? "Checking SACHET weather warnings..." : "Checking National Weather Service alerts...";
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
        const list = element("alerts-list");
        list.replaceChildren(...alerts.map(alert => {
            const item = document.createElement("li");
            const title = document.createElement("strong");
            title.textContent = `${alert.event} · ${alert.severity}`;
            const description = document.createElement("p");
            description.textContent = alert.headline || alert.event;
            item.append(title, description);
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
        }));
        element("alerts-status").textContent = india
            ? (alerts.length ? `${alerts.length} active SACHET weather warning(s) matching area names. Check the affected area in each warning.`
                : "No active English-language SACHET weather warnings matched these area names. Coverage may be incomplete.")
            : (alerts.length ? `${alerts.length} active official alert(s).` : "No active NWS alerts returned for this location.");
    } catch {
        if (!isCurrent()) return;
        element("alerts-list").replaceChildren();
        element("alerts-status").textContent = india
            ? "SACHET warnings could not be checked. Consult the official warning portal."
            : "Official alerts could not be checked. Consult weather.gov for current warnings.";
    }
    if (isCurrent()) {
        refreshTimer = setTimeout(() => loadWeatherAlerts(location, isCurrent), 300000);
        refreshTimer.unref?.();
    }
}
