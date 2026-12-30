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
        : provider === "Weather alerts" ? 60000 : CACHE_MS;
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

export async function geocodeCity(city) {
    const results = await searchPlaces(city);
    const location = results[0];
    if (!location) {
        throw new Error(`Couldn't find coordinates for "${city}". Check the spelling and try again.`);
    }
    return location;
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

