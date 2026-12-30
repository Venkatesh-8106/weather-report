import test from "node:test";
import assert from "node:assert/strict";
import { deviceAccuracy, accuracyLabel, focusWeatherMap } from "../src/main/resources/static/js/map-navigation.js";

function harness(fitZoom = 15) {
    const calls = [];
    const map = {
        stop() { calls.push(["stop"]); },
        invalidateSize(options) { calls.push(["invalidate", options]); },
        getBoundsZoom(bounds, inside, padding) { calls.push(["bounds", bounds, inside, padding]); return fitZoom; },
        flyTo(coordinates, zoom, options) { calls.push(["fly", coordinates, zoom, options]); },
        setView(coordinates, zoom, options) { calls.push(["set", coordinates, zoom, options]); }
    };
    const leaflet = {
        latLng(coordinates) { return { toBounds(size) { return { coordinates, size }; } }; },
        point(x, y) { return [x, y]; }
    };
    return { map, leaflet, calls };
}

test("city search flies to resolved coordinates at city zoom", () => {
    const { map, leaflet, calls } = harness();
    focusWeatherMap(map, leaflet, { latitude: 19.07, longitude: 72.87, positionSource: "city" });
    assert.deepEqual(calls.map(call => call[0]), ["stop", "invalidate", "fly"]);
    assert.deepEqual(calls.at(-1), ["fly", [19.07, 72.87], 11, { duration: 1.4 }]);
});

test("detected device location fits an accuracy radius rather than assuming exact GPS", () => {
    const { map, leaflet, calls } = harness(18);
    const location = { latitude: 17.4, longitude: 78.4, positionSource: "device", accuracyMeters: 80 };
    assert.equal(deviceAccuracy(location), 80);
    assert.equal(accuracyLabel(location), "±80 m");
    focusWeatherMap(map, leaflet, location);
    assert.deepEqual(calls[0], ["bounds", { coordinates: [17.4, 78.4], size: 160 }, false, [50, 50]]);
    assert.deepEqual(calls.at(-1), ["fly", [17.4, 78.4], 17, { duration: 1.4 }]);
});

test("coarse device accuracy zooms farther out; no GPS circle for a city result", () => {
    const { map, leaflet, calls } = harness(9);
    const location = { latitude: 17.4, longitude: 78.4, positionSource: "device", accuracyMeters: 3400 };
    assert.equal(accuracyLabel(location), "±3.4 km");
    focusWeatherMap(map, leaflet, location);
    assert.equal(calls.at(-1)[2], 9);
    assert.equal(deviceAccuracy({ ...location, positionSource: "city" }), null);
    assert.equal(deviceAccuracy({ ...location, accuracyMeters: -1 }), null);
    assert.equal(accuracyLabel({ ...location, accuracyMeters: null }), "accuracy unavailable");
});

test("reduced-motion preference skips flight and invalid coordinates do nothing", () => {
    const { map, leaflet, calls } = harness();
    focusWeatherMap(map, leaflet, { latitude: NaN, longitude: 72.87 });
    assert.equal(calls.length, 0);
    focusWeatherMap(map, leaflet, { latitude: 19.07, longitude: 72.87, positionSource: "device" }, true);
    assert.deepEqual(calls.at(-1), ["set", [19.07, 72.87], 13, { animate: false }]);
});
