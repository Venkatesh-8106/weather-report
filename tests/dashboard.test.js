import test from "node:test";
import assert from "node:assert/strict";

test("dashboard renders a selected location with forecast, rain and alert coverage", async () => {
    class Element {
        constructor() { this.dataset = {}; this.children = []; this.listeners = {}; this.classList = { toggle() {} }; }
        addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
        setAttribute() {}
        removeAttribute() {}
        replaceChildren(...children) { this.children = children; }
        append(...children) { this.children.push(...children); }
        closest() { return this; }
    }
    const elements = new Map();
    const element = id => {
        if (!elements.has(id)) elements.set(id, new Element());
        return elements.get(id);
    };
    globalThis.document = {
        body: element("body"), getElementById: element, querySelector: element,
        querySelectorAll: () => [], createElement: () => new Element(), createElementNS: () => new Element()
    };
    globalThis.window = {};
    globalThis.localStorage = { getItem: () => null, setItem() {} };
    globalThis.fetch = async url => {
        url = String(url);
        if (url.includes("/data/geonames-cities.tsv")) {
            return { ok: true, text: async () => "1\tThane\t19.218\t72.978\tIN\t1841000" };
        }
        let data;
        if (url.includes("/api/weather/provider")) data = { openWeatherConfigured: false };
        else if (url.includes("/api/weather/alerts/india")) data = [
            { event: "Heavy Rain", headline: "Heavy rain in Mumbai", severity: "Moderate",
                expires: "2026-12-29T00:00:00+05:30", url: "https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=123" }
        ];
        else if (url.includes("geocoding-api")) data = { results: [
            { name: "Mumbai", country: "India", country_code: "IN", admin1: "Maharashtra", latitude: 19.07, longitude: 72.87 }
        ] };
        else if (url.includes("air-quality")) data = { current: { us_aqi: 42, pm2_5: 8, pm10: 12 } };
        else data = {
            current: { temperature_2m: 20, apparent_temperature: 19, relative_humidity_2m: 55,
                wind_speed_10m: 10, weather_code: 61, is_day: 1, time: "2026-12-28T12:00" },
            hourly: { time: ["2026-12-28T12:00", "2026-12-28T13:00"], temperature_2m: [20, 21],
                precipitation_probability: [70, 80] },
            daily: { time: ["2026-12-28"], temperature_2m_max: [22], temperature_2m_min: [15],
                weather_code: [61], precipitation_probability_max: [80] }
        };
        return { ok: true, json: async () => data };
    };
    await import("../src/main/resources/static/js/script.js");
    element("city").value = "Mumbai";
    for (const listener of element("search").listeners.submit) listener({ preventDefault() {} });
    for (let i = 0; i < 30 && !element("current-description").textContent; i++) {
        await new Promise(resolve => setImmediate(resolve));
    }
    assert.equal(element("current-temperature").textContent, 20, String(element("error").textContent || ""));
    assert.match(element("current-rain").textContent, /70%/);
    assert.match(element("last-updated").textContent, /Forecast fetched/);
    assert.match(element("alerts-status").textContent, /SACHET/);
    assert.match(element("alerts-status").textContent, /1 active/);
    assert.equal(element("alerts-list").children.length, 1);
    assert.equal(element("city-list").children.length, 1);
    assert.match(element("header-location").textContent, /Mumbai/);
    assert.equal(element("search-progress").hidden, true);
});
