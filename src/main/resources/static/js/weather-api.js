import { openWeatherCode, weatherDescription } from "./weather-utils.js";

const requests = new Map();
const CACHE_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 200;

export function clearRequestCache() {
    requests.clear();
}

export async function fetchJson(url, provider) {
    const ttl = provider === "Provider settings" ? 60000
        : provider === "Approximate location" ? 0
        : provider === "Weather alerts" ? 60000
        : ["City search", "Neighbourhood search", "Place details"].includes(provider) ? 24 * 60 * 60 * 1000
        : CACHE_MS;
    const cached = requests.get(url);
    if (cached && (cached.pending || cached.expiresAt > Date.now())) return cached.promise;
    requests.delete(url);
    const entry = { pending: true, expiresAt: 0, promise: null };
    entry.promise = requestJson(url, provider).then(data => {
        entry.pending = false;
        entry.expiresAt = Date.now() + ttl;
        if (provider === "Forecast") data.fetchedAt = new Date().toISOString();
        if (!ttl) requests.delete(url);
        return data;
    }).catch(error => {
        if (requests.get(url) === entry) requests.delete(url);
        throw error;
    });
    requests.set(url, entry);
    while (requests.size > MAX_ENTRIES) requests.delete(requests.keys().next().value);
    return entry.promise;
}

async function requestJson(url, provider) {
    let response;
    try {
        response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    } catch (error) {
        throw new Error(error.name === "TimeoutError"
            ? `${provider} request timed out. Please try again.`
            : `${provider} could not be reached. Check your connection and try again.`);
    }

    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
        throw new Error(data?.error || data?.message || data?.reason || `${provider} returned an error.`);
    }
    return data;
}

export async function fetchCurrentWeather(location) {
    const settings = await fetchJson("/api/weather/provider", "Provider settings").catch(() => null);
    if (!settings?.openWeatherConfigured) return null;
    const params = new URLSearchParams({
        city: location.name,
        latitude: String(location.latitude),
        longitude: String(location.longitude),
        country: location.countryCode || location.country_code || location.country || ""
    });
    const query = `/api/weather?${params}`;
    const data = await fetchJson(query, "Current weather");
    if (!Number.isFinite(data.temperature)) throw new Error("Current temperature is unavailable.");
    return {
        city: data.city,
        country: data.country,
        temperature: data.temperature,
        feelsLike: data.feelsLike,
        humidity: data.humidity,
        windSpeed: data.windSpeed,
        condition: data.condition,
        description: data.description,
        code: data.source === "Open-Meteo" ? data.weatherCode : openWeatherCode(data.condition),
        isDay: !data.icon?.endsWith("n"),
        source: data.source || "OpenWeatherMap"
    };
}

export async function searchPlaces(city) {
    const params = new URLSearchParams({
        name: city,
        count: "10",
        language: "en",
        format: "json"
    });
    const data = await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?${params}`, "City search");
    return Array.isArray(data.results) ? data.results.filter(place =>
        typeof place.name === "string" && Number.isFinite(place.latitude) && Number.isFinite(place.longitude)
        && Math.abs(place.latitude) <= 90 && Math.abs(place.longitude) <= 180) : [];
}

function placeKey(value) {
    return String(value || "").normalize("NFD")
        .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
        .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function namedPlaceMatch(place, name) {
    return placeKey(place.name) === placeKey(name);
}

function matchesQualifier(place, qualifier) {
    const key = placeKey(qualifier);
    if (!key) return true;
    return [place.city, place.locality, place.admin1, place.admin2, place.admin3,
        place.region, place.country, place.country_code, ...(place.areas || [])]
        .some(value => (" " + placeKey(value) + " ").includes(" " + key + " "));
}

async function searchNeighbourhoods(name) {
    // The hosted Photon demo is used only for occasional, explicit submitted searches.
    // Do not use it for autocomplete or bulk lookup.
    const params = new URLSearchParams({ q: name, lang: "en", limit: "8" });
    for (const layer of ["locality", "district", "city", "county", "state"]) params.append("layer", layer);
    const data = await fetchJson(`https://photon.komoot.io/api/?${params}`, "Neighbourhood search");
    if (!Array.isArray(data.features)) throw new Error("Neighbourhood search returned an invalid response.");
    return data.features.flatMap(feature => {
        const properties = feature?.properties;
        const coords = feature?.geometry?.coordinates;
        if (!properties || feature.geometry?.type !== "Point" || !Array.isArray(coords)) return [];
        const [longitude, latitude] = coords;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
            Math.abs(latitude) > 90 || Math.abs(longitude) > 180 ||
            typeof properties.name !== "string" || !properties.name.trim() ||
            !["locality", "district", "city", "county", "state"].includes(properties.type) ||
            !["place", "boundary"].includes(properties.osm_key)) return [];
        const locality = ["locality", "district"].includes(properties.type) ? properties.name : "";
        return [{
            name: properties.name, locality,
            city: properties.city || (properties.type === "city" ? properties.name : ""),
            admin1: properties.state || "",
            admin2: properties.county || "",
            admin3: properties.district || "",
            areas: [properties.district, properties.county].filter(Boolean),
            country: properties.country || "",
            country_code: properties.countrycode || "",
            latitude, longitude, geocodingSource: "Photon"
        }];
    });
}

async function enrichNeighbourhood(place) {
    if (place.city && place.country) return place;
    if (!place.locality) return place;
    try {
        const params = new URLSearchParams({
            latitude: String(place.latitude), longitude: String(place.longitude), localityLanguage: "en"
        });
        const data = await fetchJson(`https://api.bigdatacloud.net/data/reverse-geocode-client?${params}`, "Place details");
        if (data.lookupSource && data.lookupSource !== "coordinates") return place;
        if (data.countryCode && place.country_code && data.countryCode.toUpperCase() !== place.country_code.toUpperCase()) return place;
        const administrative = Array.isArray(data.localityInfo?.administrative)
            ? data.localityInfo.administrative.map(area => area?.name).filter(name => typeof name === "string" && name.trim())
            : [];
        return {
            ...place,
            city: place.city || data.city || "",
            admin1: place.admin1 || data.principalSubdivision || "",
            country: place.country || data.countryName || "",
            country_code: place.country_code || data.countryCode || "",
            areas: [...new Set([...place.areas, ...administrative])]
        };
    } catch {
        // A failed parent-city lookup must not discard the valid neighbourhood coordinates.
        return place;
    }
}

export async function geocodeCity(city) {
    const query = String(city || "").trim();
    if (query.length < 2 || query.length > 120) throw new Error("Enter a place name between 2 and 120 characters.");
    const [name, ...qualifiers] = query.split(",").map(value => value.trim()).filter(Boolean);
    if (!name) throw new Error("Enter a city or neighbourhood name.");
    let results = [];
    let primaryError;
    try {
        results = await searchPlaces(query);
        const exact = results.find(place => namedPlaceMatch(place, name));
        if (exact) return exact;
        // GeoNames also supports postal codes, which may resolve to a differently named city.
        const postal = results.find(place => Array.isArray(place.postcodes) &&
            place.postcodes.some(code => placeKey(code) === placeKey(name)));
        if (postal) return postal;
        if (results.length && /^\d{3,10}(?:-\d{3,5})?$/.test(name)) return results[0];
    } catch (error) {
        primaryError = error;
    }
    let fallback;
    try {
        fallback = await searchNeighbourhoods(name);
    } catch {
        if (results.length && !qualifiers.length) return results[0];
        throw new Error("Neighbourhood search could not be checked. Please try again.");
    }
    const exactMatches = fallback.filter(place => namedPlaceMatch(place, name));
    if (exactMatches.length) {
        // Check the qualifier against the returned metadata before using any coordinates.
        const qualified = exactMatches.find(place => qualifiers.every(q => matchesQualifier(place, q)));
        if (qualified) return enrichNeighbourhood(qualified);
        // Some OSM suburbs lack a city name. Resolve one candidate's parent city to verify a qualifier.
        const enriched = await enrichNeighbourhood(exactMatches[0]);
        if (qualifiers.every(q => matchesQualifier(enriched, q))) return enriched;
    }
    if (results.length && !qualifiers.length) return results[0];
    if (primaryError && !fallback.length) {
        throw new Error("City search could not be checked. Please try again.");
    }
    throw new Error(`Couldn't find coordinates for "${query}". Try the neighbourhood name, city or postal code.`);
}

export async function fetchForecast(location) {
    const params = new URLSearchParams({
        latitude: String(location.latitude),
        longitude: String(location.longitude),
        current: "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m,pressure_msl",
        hourly: "temperature_2m,precipitation_probability,precipitation,weather_code",
        daily: "weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max",
        timezone: "auto",
        forecast_days: "7"
    });
    const url = `https://api.open-meteo.com/v1/forecast?${params}`;
    const data = await fetchJson(url, "Forecast");
    if (!data.current || !data.hourly?.time?.length || !data.hourly?.temperature_2m?.length
        || !data.daily?.time?.length || !data.daily?.temperature_2m_max?.length
        || !data.daily?.temperature_2m_min?.length || !data.daily?.weather_code?.length) {
        requests.delete(url);
        throw new Error("The forecast provider returned incomplete weather data.");
    }
    return data;
}

export async function fetchCityWeather(city) {
    const params = new URLSearchParams({
        latitude: String(city.latitude),
        longitude: String(city.longitude),
        current: "temperature_2m,weather_code",
        timezone: "auto"
    });
    const data = await fetchJson(`https://api.open-meteo.com/v1/forecast?${params}`, "City weather");
    if (!data.current || !Number.isFinite(data.current.temperature_2m)) {
        throw new Error("The provider returned no current city conditions.");
    }
    return {
        ...city,
        temperature: data.current.temperature_2m,
        code: data.current.weather_code,
        condition: weatherDescription(data.current.weather_code),
        description: weatherDescription(data.current.weather_code)
    };
}

