import test from "node:test";
import assert from "node:assert/strict";
import { distanceKm, parseCities, rankNearbyCities } from "../src/main/resources/static/js/nearby-cities.js";

test("ranks nearby cities and excludes the selected city", () => {
    const cities = parseCities("# test\n1\tDelhi\t28.61\t77.21\tIN\t1000000\n"
        + "2\tNear\t28.9\t77.3\tIN\t200000\n3\tFar\t29.5\t77.4\tIN\t300000\n"
        + "4\tDistant\t45\t10\tIT\t400000");
    const ranked = rankNearbyCities(cities, { name: "Delhi", latitude: 28.61, longitude: 77.21 });
    assert.deepEqual(ranked.map(city => city.name), ["Near", "Far"]);
    assert.equal(ranked[0].country, "India");
    assert.ok(ranked[0].distanceKm < ranked[1].distanceKm);
});

test("distance handles the international date line", () => {
    assert.ok(Math.abs(distanceKm(0, 179.9, 0, -179.9) - 22.24) < .1);
});
