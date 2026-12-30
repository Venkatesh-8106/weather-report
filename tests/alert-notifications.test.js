import test from "node:test";
import assert from "node:assert/strict";
import { createAlertNotifier } from "../src/main/resources/static/js/alert-notifications.js";

const today = Date.parse("2026-12-30T00:00:00Z");
const rain = { event: "Heavy rain", headline: "Heavy rain in Mumbai", severity: "Severe",
    expires: "2026-12-31T00:00:00Z", url: "https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=123" };
const makeStorage = () => {
    const data = new Map();
    return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
};
function setup(storage = makeStorage(), permission = "default") {
    const sent = [];
    let requests = 0;
    const NotificationApi = {
        permission,
        async requestPermission() { requests++; this.permission = "granted"; return this.permission; }
    };
    const options = { storage, NotificationApi, secure: true, now: () => today,
        async show(title, options, current) {
            if (!current()) return false;
            sent.push({ title, ...options });
            return true;
        }
    };
    return { notifier: createAlertNotifier(options), NotificationApi, sent, requests: () => requests, options };
}

test("permission is never requested automatically; toggle enables and disables notices", async () => {
    const { notifier, sent, requests } = setup();
    assert.equal(notifier.state(), "disabled");
    await notifier.notify([rain]);
    assert.equal(requests(), 0);
    assert.equal(sent.length, 0);
    assert.equal(await notifier.toggle(), "enabled");
    assert.equal(requests(), 1);
    await notifier.notify([rain]);
    assert.equal(sent.length, 1);
    assert.match(sent[0].title, /SkyCast: Heavy rain/);
    assert.match(sent[0].body, /Heavy rain in Mumbai/);
    assert.equal(await notifier.toggle(), "disabled");
    await notifier.notify([{ ...rain, url: rain.url + "4" }]);
    assert.equal(sent.length, 1);
});

test("a browser permission alone is not opt-in; repeated warnings and reloads are deduplicated", async () => {
    const { notifier, sent, options, requests } = setup(makeStorage(), "granted");
    assert.equal(notifier.state(), "disabled");
    await notifier.notify([rain]);
    assert.equal(sent.length, 0);
    await notifier.toggle();
    assert.equal(requests(), 0);
    await Promise.all([notifier.notify([rain, rain]), notifier.notify([rain])]);
    assert.equal(sent.length, 1);
    const reloaded = createAlertNotifier(options);
    assert.equal(reloaded.state(), "enabled");
    await reloaded.notify([rain]);
    assert.equal(sent.length, 1);
    await reloaded.notify([{ ...rain, severity: "Extreme" }]);
    assert.equal(sent.length, 2);
    await notifier.toggle();
    assert.equal(reloaded.state(), "disabled");
});

test("expired, unverified-expiry, stale-location and empty warnings do not notify", async () => {
    const { notifier, sent } = setup();
    await notifier.toggle();
    await notifier.notify([]);
    await notifier.notify([{ ...rain, expires: "2026-12-29T00:00:00Z" }, { ...rain, expires: "" }]);
    await notifier.notify([rain], () => false);
    assert.equal(sent.length, 0);
    await notifier.notify([rain]);
    assert.equal(sent.length, 1);
});

test("denied, unsupported or insecure browsers stay safe and do not prompt", async () => {
    const { notifier, NotificationApi, requests, sent } = setup(makeStorage(), "denied");
    assert.equal(await notifier.toggle(), "blocked");
    assert.equal(requests(), 0);
    await notifier.notify([rain]);
    assert.equal(sent.length, 0);
    const unavailable = createAlertNotifier({ NotificationApi: null, secure: true, storage: makeStorage() });
    assert.equal(await unavailable.toggle(), "unsupported");
    const insecure = createAlertNotifier({ NotificationApi, secure: false, storage: makeStorage() });
    assert.equal(await insecure.toggle(), "unsupported");
});

test("dismissed permission is not saved and a failed delivery is retryable", async () => {
    const { options, NotificationApi, sent } = setup();
    NotificationApi.requestPermission = async () => "default";
    const notifier = createAlertNotifier(options);
    assert.equal(await notifier.toggle(), "disabled");
    NotificationApi.permission = "granted";
    await notifier.toggle();
    let attempts = 0;
    const failed = createAlertNotifier({ ...options, show: async (...args) => {
        if (attempts++ === 0) throw new Error("Browser blocked delivery");
        return options.show(...args);
    } });
    assert.equal((await failed.notify([rain])).failed, true);
    assert.equal((await failed.notify([rain])).failed, false);
    assert.equal(sent.length, 1);
});

test("a pending mobile notification does not deliver after a location change or opt out", async () => {
    const { options, sent } = setup(makeStorage(), "granted");
    let finish;
    const waiting = new Promise(resolve => { finish = resolve; });
    const notifier = createAlertNotifier({ ...options, show: async (...args) => {
        await waiting;
        return options.show(...args);
    } });
    await notifier.toggle();
    const delivery = notifier.notify([rain]);
    await notifier.toggle();
    finish();
    await delivery;
    assert.equal(sent.length, 0);
});

test("blocked local storage still supports in-session opt-in and deduplication", async () => {
    const { notifier, sent } = setup({ getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } });
    await notifier.toggle();
    await notifier.notify([rain, rain]);
    assert.equal(sent.length, 1);
});
