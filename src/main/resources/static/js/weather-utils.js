const svgNamespace = "http://www.w3.org/2000/svg";

export function weatherKind(code) {
    if (code === 0) return "clear";
    if (code === 1 || code === 2) return "partly";
    if (code === 3) return "cloud";
    if (code === 45 || code === 48) return "fog";
    if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return "rain";
    if ([71, 73, 75, 77, 85, 86].includes(code)) return "snow";
    if ([95, 96, 99].includes(code)) return "storm";
    return "cloud";
}

export function weatherDescription(code) {
    if (code === 0) return "Clear sky";
    if (code === 1) return "Mainly clear";
    if (code === 2) return "Partly cloudy";
    if (code === 3) return "Overcast";
    if (code === 45 || code === 48) return "Fog";
    if ([51, 53, 55, 56, 57].includes(code)) return "Drizzle";
    if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return "Rain";
    if ([71, 73, 75, 77, 85, 86].includes(code)) return "Snow";
    if ([95, 96, 99].includes(code)) return "Thunderstorm";
    return "Conditions unavailable";
}

export function openWeatherCode(condition) {
    if (condition === "Clear") return 0;
    if (condition === "Clouds") return 3;
    if (condition === "Drizzle") return 51;
    if (condition === "Rain") return 61;
    if (condition === "Snow") return 71;
    if (condition === "Thunderstorm") return 95;
    if (["Mist", "Smoke", "Haze", "Dust", "Fog", "Sand", "Ash"].includes(condition)) return 45;
    return 3;
}

export function weatherIconMarkup(code, isDay = true) {
    if (!Number.isFinite(code)) return "";
    const kind = weatherKind(code);
    const sun = isDay
        ? '<circle cx="23" cy="21" r="8" fill="currentColor" opacity=".92"/><path d="M23 7v3m0 22v3m14-14h-3M12 21H9m24-10-2 2m-16 16-2 2m20 0-2-2m-16-16-2-2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
        : '<path d="M30 8a13 13 0 0 0 14 17A16 16 0 1 1 30 8Z" fill="currentColor" opacity=".9"/><circle cx="13" cy="13" r="1" fill="currentColor"/><circle cx="19" cy="8" r="1" fill="currentColor"/>';
    const cloud = '<path d="M15 33h23a8 8 0 0 0 .4-16A13 13 0 0 0 14 20a6.5 6.5 0 0 0 1 13Z" fill="#8498a7" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>';
    let detail = "";
    if (kind === "clear") detail = sun;
    if (kind === "partly") detail = `${sun}${cloud}`;
    if (kind === "cloud" || kind === "fog") detail = cloud;
    if (kind === "rain") detail = `${cloud}<path d="m21 38-2 4m11-4-2 4m11-4-2 4" stroke="#8fd3e3" stroke-width="2.5" stroke-linecap="round"/>`;
    if (kind === "snow") detail = `${cloud}<path d="M20 39v5m-2.2-3.8 4.4 2.6m0-2.6-4.4 2.6m13-2.3v5m-2.2-3.8 4.4 2.6m0-2.6-4.4 2.6" stroke="#d7eef6" stroke-width="1.8" stroke-linecap="round"/>`;
    if (kind === "storm") detail = `${cloud}<path d="m28 35-5 8h5l-2 6 8-10h-5l2-4" fill="#e8c66c" stroke="#e8c66c" stroke-linejoin="round"/>`;
    if (kind === "fog") detail += '<path d="M13 39h27m-23 5h20" stroke="#b3c0c6" stroke-width="2" stroke-linecap="round"/>';
    return `<svg viewBox="0 0 52 52" fill="none" xmlns="${svgNamespace}">${detail}</svg>`;
}

export function formatHour(value) {
    const match = /T(\d{2}):/.exec(value);
    if (!match) return "";
    const hour = Number(match[1]);
    return `${hour % 12 || 12}${hour < 12 ? "AM" : "PM"}`;
}

export function formatDay(value, index) {
    if (index === 0) return "Today";
    if (index === 1) return "Tomorrow";
    return new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" });
}

export function formatClock(value) {
    const match = /T(\d{2}):(\d{2})/.exec(value || "");
    if (!match) return "";
    const date = new Date(Date.UTC(2020, 0, 1, Number(match[1]), Number(match[2])));
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
}


export function placeParts(place) {
    if (!place) return [];
    const parts = [
        place.locality, place.name || place.city, place.city,
        ...(Array.isArray(place.areas) ? place.areas : []),
        place.admin4, place.admin3, place.admin2, place.region || place.admin1, place.country
    ];
    const seen = new Set();
    return parts.filter(value => {
        if (typeof value !== "string" || !value.trim()) return false;
        const key = value.trim().toLocaleLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    }).map(value => value.trim());
}

export function formatPlace(place) {
    return placeParts(place).join(", ");
}

// Display only meaningful geographic levels; keep full place metadata for search and alerts.
export function summaryPlaceParts(place) {
    if (!place) return [];
    const firstText = (...values) => values.find(value => typeof value === "string" && value.trim());
    const local = firstText(place.locality, place.name, place.city)
        || firstText(...(Array.isArray(place.areas) ? place.areas : []), place.admin4, place.admin3, place.admin2);
    const parts = [local, place.city, firstText(place.region, place.admin1), place.country];
    const seen = new Set();
    return parts.filter(value => {
        if (typeof value !== "string" || !value.trim()) return false;
        const key = value.trim().normalize("NFD")
            .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
            .toLowerCase().replace(/\s+/g, " ");
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    }).map(value => value.trim());
}
