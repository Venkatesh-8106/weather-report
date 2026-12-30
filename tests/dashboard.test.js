import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { clearRequestCache } from "../src/main/resources/static/js/weather-api.js";
import { clearRequestCache as clearSearchCache } from "../src/main/resources/static/js/weather-api.js?v=3";

async function loadDashboard(mode = "normal") {
    clearRequestCache();
    clearSearchCache();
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
    const mapCalls = [];
    const markers = [];
    const circles = [];
    const map = {
        setView(coordinates, zoom, options) { mapCalls.push(["set", coordinates, zoom, options]); return this; },
        stop() { mapCalls.push(["stop"]); },
        invalidateSize() {},
        flyTo(coordinates, zoom, options) { mapCalls.push(["fly", coordinates, zoom, options]); },
        fitBounds() {},
        flyToBounds() { mapCalls.push(["india"]); },
        getBoundsZoom() { return 16; }
    };
    const layers = { addTo() { return this; }, clearLayers() { markers.length = 0; circles.length = 0; } };
    const geoBefore = Object.getOwnPropertyDescriptor(globalThis.navigator, "geolocation");
    const geolocationCalls = [];
    if (mode === "device-map") {
        Object.defineProperty(globalThis.navigator, "geolocation", { configurable: true, value: {
            getCurrentPosition(success, failure, options) {
                geolocationCalls.push(options);
                success({ coords: { latitude: 17.4, longitude: 78.4, accuracy: 42 } });
            }
        } });
    }
    globalThis.window = mode.endsWith("-map") ? {
        setTimeout(fn) { fn(); },
        L: {
            map() { return map; },
            layerGroup() { return layers; },
            tileLayer() { return { addTo() { return this; }, once() {} }; },
            latLngBounds(bounds) { return bounds; },
            latLng(coords) { return { toBounds(size) { return { coords, size }; } }; },
            point(x, y) { return [x, y]; },
            divIcon(options) { return options; },
            marker(coordinates, options) {
                markers.push({ coordinates, options });
                return { bindPopup() { return this; }, addTo() { return this; }, bindTooltip() { return this; } };
            },
            circle(coordinates, options) {
                circles.push({ coordinates, options });
                return { addTo() { return this; } };
            }
        }
    } : {};
    element.mapCalls = mapCalls;
    element.markers = markers;
    element.circles = circles;
    element.geolocationCalls = geolocationCalls;
    globalThis.localStorage = { getItem: () => null, setItem() {} };
    globalThis.fetch = async url => {
        url = String(url);
        if (url.includes("/data/geonames-cities.tsv")) {
            return { ok: true, text: async () => "1\tThane\t19.218\t72.978\tIN\t1841000" };
        }
        let data;
        if (url.includes("/api/weather/provider")) data = { openWeatherConfigured: mode === "coordinates" };
        else if (url.startsWith("/api/weather?")) {
            const params = new URL(url, "http://localhost").searchParams;
            const matches = params.get("latitude") === "19.07" && params.get("longitude") === "72.87";
            data = { city: matches ? "Mumbai" : "Mumbai", country: matches ? "IN" : "US",
                temperature: matches ? 20 : 5, condition: "Rain", description: "rain", icon: "10d" };
        }
        else if (url.includes("/api/weather/alerts/india")) data = [
            { event: "Heavy Rain", headline: "Heavy rain in Mumbai", severity: "Moderate",
                expires: "2099-12-29T00:00:00+05:30", url: "https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=123" }
        ];
        else if (url.includes("reverse-geocode-client")) data = {
            locality: "Sample area", city: "Sample city", principalSubdivision: "Telangana",
            countryCode: "IN", countryName: "India", lookupSource: "coordinates"
        };
        else if (url.includes("geocoding-api") && mode === "neighbourhood-map") data = {};
        else if (url.includes("/api/places/neighbourhood")) data = { features: [{ geometry: { type: "Point", coordinates: [78.3519638, 17.4436222] }, properties: { name: "Gachibowli", type: "locality", osm_key: "place", city: "Hyderabad", state: "Telangana", country: "India", countrycode: "IN" } }] };
        else if (url.includes("geocoding-api")) data = { results: [
            { name: "Mumbai", country: "India", country_code: "IN", admin1: "Maharashtra", admin3: "Mumbai City District", latitude: 19.07, longitude: 72.87 }
        ] };
        else if (url.includes("air-quality")) data = { current: { us_aqi: 42, pm2_5: 8, pm10: 12 } };
        else data = {
            current: { temperature_2m: mode === "missing" ? null : 20, apparent_temperature: 19, relative_humidity_2m: 55,
                wind_speed_10m: 10, weather_code: 61, is_day: 1, time: "2026-12-28T12:00" },
            hourly: { time: ["2026-12-28T12:00", "2026-12-28T13:00"], temperature_2m: [20, 21],
                precipitation_probability: [70, 80] },
            daily: { time: ["2026-12-28"], temperature_2m_max: [mode === "missing" ? null : 22], temperature_2m_min: [15],
                weather_code: [61], precipitation_probability_max: [80] }
        };
        return { ok: true, json: async () => data };
    };
    await import(`../src/main/resources/static/js/script.js?mode=${mode}`);
    if (mode === "device-map") {
        for (const listener of element("locate").listeners.click) listener({});
    } else {
        element("city").value = mode === "neighbourhood-map" ? "Gachibowli" : "Mumbai";
        for (const listener of element("search").listeners.submit) listener({ preventDefault() {} });
    }
    for (let i = 0; i < 30 && !element("current-description").textContent; i++) {
        await new Promise(resolve => setImmediate(resolve));
    }
    if (mode === "device-map") {
        if (geoBefore) Object.defineProperty(globalThis.navigator, "geolocation", geoBefore);
        else delete globalThis.navigator.geolocation;
    }
    return element;
}

test("dashboard renders a selected location with forecast, rain and alert coverage", async () => {
    const element = await loadDashboard();
    assert.equal(element("current-temperature").textContent, 20, String(element("error").textContent || ""));
    assert.match(element("current-rain").textContent, /70%/);
    assert.match(element("last-updated").textContent, /Forecast fetched/);
    assert.match(element("alerts-status").textContent, /SACHET/);
    assert.match(element("alerts-status").textContent, /1 active/);
    assert.equal(element("alerts-list").children.length, 1);
    assert.equal(element("weather-alerts").dataset.state, "active");
    assert.equal(element("weather-alerts").dataset.severity, "moderate");
    assert.equal(element("alerts-badge").textContent, "1 active warning");
    assert.equal(element("city-list").children.length, 1);
    assert.equal(element("header-location").textContent, "Mumbai, Maharashtra, India");
    assert.equal(element("details-location").textContent, "Mumbai, Maharashtra, India");
    assert.deepEqual(element("area-list").children.map(item => item.textContent), ["Mumbai", "Maharashtra", "India"]);
    assert.equal(element("search-progress").hidden, true);
});

test("same-name city search cannot mix weather from different coordinates", async () => {
    const element = await loadDashboard("coordinates");
    assert.equal(element("current-temperature").textContent, 20);
    assert.match(element("header-location").textContent, /Mumbai.*India/);
});

test("missing current and daily temperatures are unavailable in both units", async () => {
    const element = await loadDashboard("missing");
    assert.equal(element("current-temperature").textContent, "—");
    assert.equal(element("current-degree").hidden, true);
    assert.equal(element("forecast-cards").children[0].children[3].children[0].textContent, "—");
    for (const listener of element("unit-toggle").listeners.click) listener({});
    assert.equal(element("current-temperature").textContent, "—");
    assert.equal(element("forecast-cards").children[0].children[3].children[0].textContent, "—");
});

test("location details appear above current conditions and forecast cards", () => {
    const html = readFileSync(new URL("../src/main/resources/static/index.html", import.meta.url), "utf8");
    const location = html.indexOf('id="location-areas"');
    const current = html.indexOf('id="current-summary"');
    const forecast = html.indexOf('id="forecast-cards"');
    assert.ok(location >= 0 && location < current && current < forecast);
});

test("city search animates once; unit and nearby updates do not recenter the map", async () => {
    const element = await loadDashboard("city-map");
    const flights = () => element.mapCalls.filter(call => call[0] === "fly");
    assert.deepEqual(flights(), [["fly", [19.07, 72.87], 11, { duration: 1.4 }]]);
    for (const listener of element("unit-toggle").listeners.click) listener({});
    assert.equal(flights().length, 1);
    assert.equal(element.circles.length, 0);
});

test("device-location action requests accuracy and uses measured coordinates, radius and blue marker", async () => {
    const element = await loadDashboard("device-map");
    assert.equal(element.geolocationCalls[0].enableHighAccuracy, true);
    assert.deepEqual(element.mapCalls.filter(call => call[0] === "fly"), [["fly", [17.4, 78.4], 16, { duration: 1.4 }]]);
    assert.equal(element.circles.length, 1);
    assert.deepEqual(element.circles[0].coordinates, [17.4, 78.4]);
    assert.equal(element.circles[0].options.radius, 42);
    const marker = element.markers.find(marker => marker.options.title.startsWith("Detected location:"));
    assert.ok(marker);
    assert.match(marker.options.icon.html, /device-location-marker/);
    assert.match(element("map-location-note").textContent, /±42 m/);
});

test("neighbourhood search renders real place labels and flies to its own coordinates", async () => {
    const element = await loadDashboard("neighbourhood-map");
    assert.equal(element("header-location").textContent, "Gachibowli, Hyderabad, Telangana, India");
    assert.deepEqual(element.mapCalls.filter(call => call[0] === "fly"),
        [["fly", [17.4436222, 78.3519638], 11, { duration: 1.4 }]]);
    assert.equal(element("current-temperature").textContent, 20);
});

test("map displays plain OSM credit with licence and report links in footer", () => {
    const html = readFileSync(new URL("../src/main/resources/static/index.html", import.meta.url), "utf8");
    const script = readFileSync(new URL("../src/main/resources/static/js/script.js", import.meta.url), "utf8");
    assert.match(script, /attributionControl: true/);
    assert.match(script, /attribution: '© OpenStreetMap \(ODbL\)'/);
    assert.doesNotMatch(script, /openstreetmap\.org\/copyright/);
    assert.doesNotMatch(script, /fixthemap/);
    const footer = html.slice(html.indexOf('<footer class="data-attribution">'), html.indexOf("</footer>"));
    assert.match(footer, /openstreetmap\.org\/fixthemap/);
    assert.match(footer, /openstreetmap\.org\/copyright/);
    assert.match(footer, /ODbL licence/);
});
