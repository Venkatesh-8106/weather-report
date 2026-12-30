import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { initPwa } from "../src/main/resources/static/js/pwa.js";

const root = new URL("../src/main/resources/static/", import.meta.url);
const read = name => readFileSync(new URL(name, root), "utf8");

test("manifest configures standalone SkyCast and correctly sized icons", () => {
    const manifest = JSON.parse(read("manifest.webmanifest"));
    assert.equal(manifest.id, "/");
    assert.equal(manifest.start_url, "/");
    assert.equal(manifest.scope, "/");
    assert.equal(manifest.display, "standalone");
    assert.equal(manifest.short_name, "SkyCast");
    for (const size of [192, 512]) {
        const icon = manifest.icons.find(icon => icon.sizes === size + "x" + size);
        assert.ok(icon);
        assert.match(icon.purpose, /maskable/);
        const png = readFileSync(new URL(icon.src.slice(1), root));
        assert.equal(png.readUInt32BE(16), size);
        assert.equal(png.readUInt32BE(20), size);
    }
    const html = read("index.html");
    assert.match(html, /rel="manifest" href="\/manifest.webmanifest"/);
    assert.match(html, /id="install-app"/);
    assert.match(html, /src="\/js\/pwa.js\?v=1"/);
    assert.match(html, /rel="apple-touch-icon" href="\/images\/skycast-180.png"/);
});

function setup(standalone = false) {
    const buttons = new Map();
    const listeners = {};
    const media = { matches: standalone, addEventListener() {} };
    const registrations = [];
    const doc = { getElementById(id) {
        if (!buttons.has(id)) buttons.set(id, { hidden: true, disabled: false,
            addEventListener(type, fn) { this[type] = fn; } });
        return buttons.get(id);
    } };
    const win = { isSecureContext: true, matchMedia() { return media; },
        addEventListener(type, fn) { listeners[type] = fn; } };
    const nav = { serviceWorker: { register: async url => { registrations.push(url); } } };
    initPwa({ doc, win, nav });
    return { button: doc.getElementById("install-app"), status: doc.getElementById("install-app-status"), listeners, registrations };
}

test("install guidance works without prompting and standalone hides the install button", async () => {
    const { button, status, registrations } = setup();
    assert.equal(button.hidden, false);
    assert.deepEqual(registrations, ["/alert-notifications-sw.js"]);
    await button.click();
    assert.match(status.textContent, /Add to home screen/);
    assert.equal(status.hidden, false);
    assert.equal(setup(true).button.hidden, true);
});

test("browser install prompt runs only on the user's click; acceptance hides the button", async () => {
    const { button, listeners } = setup();
    let prevented = false;
    let prompted = false;
    listeners.beforeinstallprompt({
        preventDefault() { prevented = true; },
        async prompt() { prompted = true; },
        userChoice: Promise.resolve({ outcome: "accepted" })
    });
    assert.equal(prevented, true);
    assert.equal(prompted, false);
    await button.click();
    assert.equal(prompted, true);
    assert.equal(button.hidden, true);
});

test("dismissal preserves manual installation guidance; appinstalled hides controls", async () => {
    const { button, status, listeners } = setup();
    listeners.beforeinstallprompt({
        preventDefault() {}, async prompt() {}, userChoice: Promise.resolve({ outcome: "dismissed" })
    });
    await button.click();
    assert.equal(button.hidden, false);
    assert.match(status.textContent, /dismissed/);
    listeners.appinstalled();
    assert.equal(button.hidden, true);
    assert.equal(status.hidden, true);
});

function workerHarness() {
    const events = {};
    const cached = [];
    const deleted = [];
    let online = true;
    const context = {
        URL, Request, Response, Promise,
        self: {
            location: { origin: "https://weather.example" },
            addEventListener(type, handler) { events[type] = handler; },
            async skipWaiting() {},
            clients: { async claim() {}, async matchAll() { return []; }, async openWindow() {} }
        },
        caches: {
            async open() { return { async add(request) { cached.push(request.url); } }; },
            async keys() { return ["skycast-offline-old", "skycast-offline-v1", "other-app"]; },
            async delete(key) { deleted.push(key); },
            async match() { return new Response("SkyCast is offline"); }
        },
        async fetch() {
            if (!online) throw new Error("Offline");
            return new Response("Fresh dashboard");
        }
    };
    // Browser Request resolves relative URLs against the service worker's origin.
    context.Request = class { constructor(url) { this.url = new URL(url, context.self.location.origin).href; } };
    vm.runInNewContext(read("alert-notifications-sw.js"), context);
    let result;
    function request(path, mode = "navigate") {
        result = undefined;
        events.fetch({ request: { url: new URL(path, context.self.location.origin).href, method: "GET", mode },
            respondWith(promise) { result = promise; } });
        return result;
    }
    return { events, cached, deleted, request, offline: () => { online = false; } };
}

test("worker caches only the offline screen, serves fresh navigation, and leaves weather requests alone", async () => {
    const worker = workerHarness();
    let finished;
    worker.events.install({ waitUntil(promise) { finished = promise; } });
    await finished;
    assert.deepEqual(worker.cached, ["https://weather.example/offline.html"]);
    worker.events.activate({ waitUntil(promise) { finished = promise; } });
    await finished;
    assert.deepEqual(worker.deleted, ["skycast-offline-old"]);
    assert.equal(await (await worker.request("/?v=current")).text(), "Fresh dashboard");
    assert.equal(worker.request("/api/weather/alerts/india"), undefined);
    assert.equal(worker.request("/js/script.js", "cors"), undefined);
    assert.equal(worker.request("https://api.open-meteo.com/v1/forecast"), undefined);
    worker.offline();
    assert.match(await (await worker.request("/")).text(), /offline/);
    assert.match(read("offline.html"), /Weather alerts cannot be checked while offline/);
    assert.ok(worker.events.notificationclick);
});
