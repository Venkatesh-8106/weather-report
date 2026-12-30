import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadWeatherAlerts, resetWeatherAlerts, initAlertNotifications } from "../src/main/resources/static/js/alerts.js";
import { clearRequestCache } from "../src/main/resources/static/js/weather-api.js";

const india = { name: "Amritsar", countryCode: "IN", country: "India", latitude: 31.63, longitude: 74.87 };
const us = { name: "Boston", countryCode: "US", latitude: 42.36, longitude: -71.06 };

function setup(t, data, ok = true) {
    const originalFetch = globalThis.fetch;
    const originalDocument = globalThis.document;
    class Element {
        constructor() { this.dataset = {}; this.children = []; this.listeners = {}; this.attributes = {}; }
        addEventListener(type, fn) { this.listeners[type] = fn; }
        setAttribute(name, value) { this.attributes[name] = value; }
        append(...items) { this.children.push(...items); }
        replaceChildren(...items) { this.children = items; }
    }
    const elements = new Map();
    const elem = id => {
        if (!elements.has(id)) elements.set(id, new Element());
        return elements.get(id);
    };
    globalThis.document = { getElementById: elem, createElement: () => new Element() };
    const calls = [];
    globalThis.fetch = async url => {
        calls.push(String(url));
        return { ok, json: async () => data };
    };
    clearRequestCache();
    resetWeatherAlerts();
    t.after(() => {
        resetWeatherAlerts();
        clearRequestCache();
        globalThis.fetch = originalFetch;
        globalThis.document = originalDocument;
    });
    return { elem, calls };
}

test("official warnings display most severe first and show their source and expiry", async t => {
    const { elem, calls } = setup(t, [
        { event: "Rain", severity: "Moderate", expires: "2099-01-01T00:00:00Z" },
        { event: "Cold Wave", severity: "Severe", expires: "2099-01-01T00:00:00Z", url: "https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=1" },
        { event: "Expired", severity: "Extreme", expires: "2000-01-01T00:00:00Z" }
    ]);
    await loadWeatherAlerts(india, () => true);
    assert.match(calls[0], /\/api\/weather\/alerts\/india\?area=Amritsar/);
    assert.equal(elem("weather-alerts").dataset.state, "active");
    assert.equal(elem("weather-alerts").dataset.severity, "severe");
    assert.equal(elem("alerts-badge").textContent, "2 active warnings");
    assert.equal(elem("alerts-list").children[0].children[0].children[0].textContent, "Cold Wave");
    assert.equal(elem("alerts-list").children[0].children[0].children[1].textContent, "severe");
    assert.equal(elem("alerts-list").children[0].children.at(-1).href, "https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=1");
    assert.equal(elem("alerts-checked").hidden, false);
});

test("an empty official response is distinct from an unavailable source", async t => {
    const { elem } = setup(t, []);
    await loadWeatherAlerts(india, () => true);
    assert.equal(elem("weather-alerts").dataset.state, "none");
    assert.equal(elem("alerts-list").children.length, 0);
    assert.match(elem("alerts-status").textContent, /Coverage may be incomplete/);
    clearRequestCache();
    globalThis.fetch = async () => { throw new Error("network"); };
    await loadWeatherAlerts(india, () => true);
    assert.equal(elem("weather-alerts").dataset.state, "error");
    assert.equal(elem("alerts-badge").textContent, "Alerts unavailable");
    assert.equal(elem("alerts-checked").hidden, true);
});

test("unsupported regions retain an official warning link without claiming no alerts", async t => {
    const { elem, calls } = setup(t, []);
    await loadWeatherAlerts({ name: "London", countryCode: "GB" }, () => true);
    assert.equal(calls.length, 0);
    assert.equal(elem("weather-alerts").dataset.state, "unsupported");
    assert.equal(elem("alert-source").href, "https://severeweather.wmo.int/");
});

test("US coordinate alerts use the National Weather Service", async t => {
    const { elem, calls } = setup(t, [{ event: "Winter storm", severity: "Severe", expires: "2099-01-01T00:00:00Z" }]);
    await loadWeatherAlerts(us, () => true);
    assert.match(calls[0], /latitude=42.36&longitude=-71.06/);
    assert.equal(elem("alerts-badge").textContent, "1 active warning");
    assert.equal(elem("alert-source").href, "https://www.weather.gov/");
});

test("a superseded search cannot replace alerts for the new city", async t => {
    const { elem } = setup(t, [{ event: "Old warning", severity: "Severe" }]);
    let current = true;
    const pending = loadWeatherAlerts(india, () => current);
    current = false;
    resetWeatherAlerts();
    await pending;
    assert.equal(elem("weather-alerts").dataset.state, "idle");
    assert.equal(elem("alerts-list").children.length, 0);
});

test("city data and official warning sources are credited in the footer only", () => {
    const html = readFileSync(new URL("../src/main/resources/static/index.html", import.meta.url), "utf8");
    const footerStart = html.indexOf('<footer class="data-attribution">');
    const footerEnd = html.indexOf("</footer>", footerStart);
    assert.ok(footerStart > 0 && footerEnd > footerStart);
    const main = html.slice(0, footerStart);
    const footer = html.slice(footerStart, footerEnd);
    assert.doesNotMatch(main, /id="alert-source"|geonames\.org/);
    assert.match(footer, /id="alert-source"/);
    assert.match(footer, /geonames\.org/);
    assert.equal((html.match(/id="alert-source"/g) || []).length, 1);
    assert.match(main, /id="alerts-checked"/);
});


test("the real alert panel opt-in notifies a current warning once and can be switched off", async t => {
    const savedNotification = Object.getOwnPropertyDescriptor(globalThis, "Notification");
    const permissions = [];
    const sent = [];
    class MockNotification {
        static permission = "default";
        static async requestPermission() { permissions.push("requested"); this.permission = "granted"; return "granted"; }
        constructor(title, options) { sent.push({ title, options }); }
    }
    Object.defineProperty(globalThis, "Notification", { configurable: true, value: MockNotification });
    t.after(() => {
        if (savedNotification) Object.defineProperty(globalThis, "Notification", savedNotification);
        else delete globalThis.Notification;
    });
    const alert = { event: "Cold wave", headline: "Official test warning", severity: "Severe",
        expires: "2099-01-01T00:00:00Z", url: "https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=42" };
    const { elem } = setup(t, [alert]);
    initAlertNotifications();
    await loadWeatherAlerts(india, () => true);
    const button = elem("alert-notifications-toggle");
    assert.equal(button.textContent, "Enable notifications");
    assert.equal(permissions.length, 0);
    assert.equal(sent.length, 0);
    await button.listeners.click();
    assert.equal(button.attributes["aria-pressed"], "true");
    assert.equal(permissions.length, 1);
    assert.equal(sent.length, 1);
    await loadWeatherAlerts(india, () => true);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(sent.length, 1);
    await button.listeners.click();
    assert.equal(button.attributes["aria-pressed"], "false");
    assert.equal(button.textContent, "Enable notifications");
    assert.equal(elem("weather-alerts").dataset.state, "active");
});