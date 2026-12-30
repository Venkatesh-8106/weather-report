import test from "node:test";
import assert from "node:assert/strict";
import { clearRequestCache, fetchJson, fetchCurrentWeather, searchPlaces, fetchForecast } from "../src/main/resources/static/js/weather-api.js";
import { formatPlace, summaryPlaceParts, weatherDescription, weatherKind } from "../src/main/resources/static/js/weather-utils.js";

function mockFetch(t, handler) {
    const original = globalThis.fetch;
    clearRequestCache();
    globalThis.fetch = async url => handler(String(url));
    t.after(() => { globalThis.fetch = original; clearRequestCache(); });
}

const response = data => ({ ok: true, json: async () => data });

test("unconfigured OpenWeatherMap falls back without requesting current weather", async t => {
    const calls = [];
    mockFetch(t, url => { calls.push(url); return response({ openWeatherConfigured: false }); });
    assert.equal(await fetchCurrentWeather({ name: "London", latitude: 51.5, longitude: -0.1 }), null);
    assert.deepEqual(calls, ["/api/weather/provider"]);
});

test("identical requests are shared and failures can be retried", async t => {
    let calls = 0;
    mockFetch(t, () => {
        calls++;
        if (calls === 1) throw Error("offline");
        return response({ value: 42 });
    });
    await assert.rejects(fetchJson("/test", "Test"));
    const [first, second] = await Promise.all([fetchJson("/test", "Test"), fetchJson("/test", "Test")]);
    assert.equal(first.value, 42);
    assert.deepEqual(first, second);
    assert.equal(calls, 2);
});

test("place search requests multiple matches and preserves area names", async t => {
    mockFetch(t, url => {
        assert.equal(new URL(url).searchParams.get("count"), "10");
        return response({ results: [{ name: "Town", latitude: 1, longitude: 2, admin1: "Region" }] });
    });
    assert.equal((await searchPlaces("Town"))[0].name, "Town");
    assert.equal(formatPlace({ locality: "Village", name: "Village", city: "Town", areas: ["District"], region: "Region", country: "Country" }),
        "Village, Town, District, Region, Country");
});

test("forecast includes rain probabilities and records fetch time", async t => {
    mockFetch(t, url => {
        const params = new URL(url).searchParams;
        assert.match(params.get("daily"), /precipitation_probability_max/);
        return response({ current: {}, hourly: { time: ["now"], temperature_2m: [20] },
            daily: { time: ["today"], temperature_2m_max: [22], temperature_2m_min: [15], weather_code: [0] } });
    });
    const data = await fetchForecast({ latitude: 1, longitude: 2 });
    assert.ok(Number.isFinite(Date.parse(data.fetchedAt)));
    assert.equal(weatherKind(61), "rain");
    assert.equal(weatherDescription(0), "Clear sky");
});

test("configured current weather uses selected coordinates, not a second city search", async t => {
    mockFetch(t, url => {
        if (url.includes("/provider")) return response({ openWeatherConfigured: true });
        const params = new URL(url, "http://localhost").searchParams;
        assert.equal(params.get("latitude"), "19.07");
        assert.equal(params.get("longitude"), "72.87");
        assert.equal(params.get("country"), "IN");
        return response({ temperature: 29, condition: "Rain", icon: "10d", source: "Open-Meteo", weatherCode: 61 });
    });
    const current = await fetchCurrentWeather({ name: "Mumbai", country_code: "IN", latitude: 19.07, longitude: 72.87 });
    assert.equal(current.temperature, 29);
    assert.equal(current.source, "Open-Meteo");
    assert.equal(current.code, 61);
});

test("current weather rejects missing temperature rather than reporting zero", async t => {
    mockFetch(t, url => response(url.includes("/provider")
        ? { openWeatherConfigured: true }
        : { temperature: null, source: "OpenWeatherMap" }));
    await assert.rejects(fetchCurrentWeather({ name: "Mumbai", latitude: 19.07, longitude: 72.87 }), /temperature is unavailable/);
});

test("location summary keeps locality, city, state and country without administrative clutter", () => {
    const place = {
        locality: "Serilingampally", name: "Serilingampally", city: "Hyderabad",
        region: "Telangana", country: "India",
        areas: ["Ward 105 Gachibowli", "Serilingampally Mandal", "Ranga Reddy district", "Hyderabad Metropolitan Region"]
    };
    assert.deepEqual(summaryPlaceParts(place), ["Serilingampally", "Hyderabad", "Telangana", "India"]);
    assert.match(formatPlace(place), /Ward 105 Gachibowli/);
    assert.equal(place.areas.length, 4);
    assert.deepEqual(summaryPlaceParts({ name: "Kākināda", city: "Kakinada", admin1: "Andhra Pradesh", country: "India", admin3: "Kakinada Urban" }),
        ["Kākināda", "Andhra Pradesh", "India"]);
    assert.deepEqual(summaryPlaceParts({ name: "Current location" }), ["Current location"]);
});
