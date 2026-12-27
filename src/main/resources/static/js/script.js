import { weatherKind, weatherDescription, weatherIconMarkup, formatDay, formatClock, placeParts, formatPlace } from "./weather-utils.js";
import { drawTemperatureChart, drawRainChart } from "./charts.js";
import { fetchJson, fetchCurrentWeather, geocodeCity, searchPlaces, fetchForecast, fetchCityWeather } from "./weather-api.js";
import { loadWeatherAlerts, resetWeatherAlerts } from "./alerts.js";
import { findNearbyCities } from "./nearby-cities.js";

const $ = id => document.getElementById(id);
const indiaMapCities = [
    { name: "New Delhi", country: "India", latitude: 28.6139, longitude: 77.2090 },
    { name: "Mumbai", country: "India", latitude: 19.0760, longitude: 72.8777 },
    { name: "Bengaluru", country: "India", latitude: 12.9716, longitude: 77.5946 },
    { name: "Kolkata", country: "India", latitude: 22.5726, longitude: 88.3639 }
];

let selectedRange = "today";
let forecastData = null;
let searchedLocation = null;
let currentWeather = null;
let cityWeather = [];
let indiaMapWeather = [];
let weatherMap = null;
let markerLayer = null;
let mapTileError = false;
let searchSequence = 0;
let temperatureUnit = "C";
let savedCities = [];
let cityResults = [];
let lastSearch = null;

function readPreference(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
    catch { return fallback; }
}

function writePreference(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage may be unavailable. */ }
}

temperatureUnit = readPreference("skycast-unit", "C") === "F" ? "F" : "C";
const storedCities = readPreference("skycast-favorites", []);
savedCities = Array.isArray(storedCities) ? storedCities.filter(validLocation) : [];

function validLocation(place) {
    return place && typeof place.name === "string" && Number.isFinite(place.latitude)
        && Number.isFinite(place.longitude) && Math.abs(place.latitude) <= 90 && Math.abs(place.longitude) <= 180;
}

function displayTemperature(celsius) {
    return Math.round(temperatureUnit === "F" ? celsius * 9 / 5 + 32 : celsius);
}

function temperatureText(celsius) {
    return `${displayTemperature(celsius)}°${temperatureUnit}`;
}

function showPlace(place) {
    const label = formatPlace(place);
    $("header-location").textContent = label;
    $("header-location").title = label;
    $("details-location").textContent = label;
    const parts = placeParts(place);
    $("area-list").replaceChildren(...parts.map(name => {
        const item = document.createElement("li");
        item.textContent = name;
        return item;
    }));
    $("location-areas").hidden = parts.length === 0;
}

function setStatus(element, message, isError = false) {
    element.textContent = message;
    element.hidden = !message;
    element.classList.toggle("is-error", isError);
}

function renderForecast(data) {
    forecastData = data;
    const cards = $("forecast-cards");
    const dates = data.daily.time;
    let indexes = dates.map((_, index) => index);
    if (selectedRange === "today") indexes = indexes.slice(0, 1);
    if (selectedRange === "tomorrow") indexes = indexes.slice(1, 2);

    cards.replaceChildren();
    cards.dataset.count = String(indexes.length);
    cards.dataset.range = selectedRange;
    indexes.forEach(index => {
        const card = document.createElement("article");
        card.className = `forecast-card${index === 0 ? " is-today" : ""}`;

        const day = document.createElement("span");
        day.className = "forecast-day";
        day.textContent = formatDay(dates[index], index);

        const icon = document.createElement("span");
        icon.className = "forecast-icon";
        icon.setAttribute("aria-hidden", "true");
        icon.innerHTML = weatherIconMarkup(data.daily.weather_code[index]);

        const condition = document.createElement("span");
        condition.className = "forecast-condition";
        condition.textContent = weatherDescription(data.daily.weather_code[index]);

        const temperatures = document.createElement("span");
        temperatures.className = "forecast-temps";
        const high = document.createElement("strong");
        high.textContent = `${displayTemperature(data.daily.temperature_2m_max[index])}°`;
        const low = document.createElement("span");
        low.textContent = `${displayTemperature(data.daily.temperature_2m_min[index])}°`;
        temperatures.append(high, low);
        card.append(day, icon, condition, temperatures);
        const probability = data.daily.precipitation_probability_max?.[index];
        if (Number.isFinite(probability)) {
            const rain = document.createElement("span");
            rain.className = "forecast-rain";
            rain.textContent = `☂ Up to ${Math.round(probability)}% rain`;
            rain.title = "Highest hourly precipitation chance for this day, including snow";
            card.append(rain);
            const meter = document.createElement("meter");
            meter.className = "rain-meter";
            meter.min = 0;
            meter.max = 100;
            meter.value = probability;
            meter.setAttribute("aria-label", `Peak precipitation chance ${Math.round(probability)} percent`);
            card.append(meter);
        }
        cards.append(card);
    });
    setStatus($("forecast-status"), "");
    cards.hidden = indexes.length === 0;
    if (indexes.length === 0) {
        setStatus($("forecast-status"), "No daily forecast data is available for this location.", true);
    }
}

function renderHourly(data) {
    const hours = data.hourly;
    const currentHour = data.current.time?.slice(0, 13);
    let start = hours.time.findIndex(time => time.slice(0, 13) === currentHour);
    if (start < 0) start = 0;
    const times = hours.time.slice(start, start + 24);
    const temperatures = hours.temperature_2m.slice(start, start + 24);
    const rain = hours.precipitation_probability?.slice(start, start + 24) || [];
    $("hourly-charts").hidden = false;
    setStatus($("chart-status"), "");
    if (!drawTemperatureChart(times, temperatures, displayTemperature, temperatureUnit)) {
        $("temperature-chart-wrap").hidden = true;
        setStatus($("chart-status"), "Hourly temperature data is unavailable for this location.", true);
    } else {
        $("temperature-chart-wrap").hidden = false;
    }
    const hasRain = drawRainChart(times, rain);
    $("rain-chart-wrap").hidden = false;
    $("rain-chart").hidden = !hasRain;
    $("rain-status").hidden = hasRain;
    $("rain-status").textContent = hasRain ? "" : "Hourly rain probability is unavailable for this location.";
}

function renderCurrent(weather, forecast) {
    currentWeather = weather;
    $("current-summary").hidden = false;
    $("current-description").textContent = weather.description;
    $("current-temperature").textContent = displayTemperature(weather.temperature);
    document.querySelector(".current-temperature small").textContent = temperatureUnit;
    $("current-feels").textContent = Number.isFinite(weather.feelsLike)
        ? `Feels like ${temperatureText(weather.feelsLike)}`
        : "";
    const hour = forecast?.current?.time?.slice(0, 13);
    const hourIndex = hour ? forecast.hourly?.time?.findIndex(time => time.slice(0, 13) === hour) : -1;
    const rainChance = hourIndex >= 0 ? forecast.hourly?.precipitation_probability?.[hourIndex] : null;
    $("current-rain").hidden = !Number.isFinite(rainChance);
    $("current-rain").textContent = Number.isFinite(rainChance)
        ? `☂ ${Math.round(rainChance)}% rain chance this hour` : "";
    $("current-source").textContent = weather.source;
    document.body.dataset.weather = weatherKind(weather.code);
    document.body.dataset.day = weather.isDay === false ? "night" : "day";
    $("current-weather-icon").innerHTML = weatherIconMarkup(weather.code, weather.isDay);
    showPlace(searchedLocation || { name: weather.city, country: weather.country });
    renderDetails(weather, forecast);
    renderInsights(weather);
}

function updateDetail(id, value, format = value => String(value)) {
    const element = $(id);
    const card = element.closest(".detail-item");
    const available = value !== undefined && value !== null
        && (typeof value === "string" ? value.length > 0 : Number.isFinite(Number(value)));
    card.hidden = !available;
    if (available) element.textContent = format(value);
    return available;
}

function renderDetails(weather, forecast) {
    const current = forecast?.current;
    const daily = forecast?.daily;
    const available = [
        updateDetail("humidity", weather.humidity ?? current?.relative_humidity_2m),
        updateDetail("wind", weather.windSpeed ?? current?.wind_speed_10m, value => Number(value).toFixed(1)),
        updateDetail("pressure", current?.pressure_msl),
        updateDetail("sunrise", daily?.sunrise?.[0], formatClock),
        updateDetail("sunset", daily?.sunset?.[0], formatClock)
    ].some(Boolean);
    $("details-grid").hidden = !available;
    setStatus($("details-status"), available ? "" : "No live measurements are available for this search.", !available);
}

function insightsFor(weather) {
    const tips = [];
    const condition = weather.condition;
    if (condition === "Thunderstorm") tips.push("Thunderstorms reported. Stay indoors and away from open areas.");
    else if (condition === "Rain" || condition === "Drizzle") tips.push("Rain is currently reported. Consider carrying an umbrella.");
    else if (condition === "Snow") tips.push("Snow is currently reported. Take care on slippery surfaces.");
    else if (["Mist", "Fog", "Haze"].includes(condition)) tips.push(`${condition} is reported. Take extra care when visibility is reduced.`);

    if (Number.isFinite(weather.feelsLike)) {
        if (weather.feelsLike >= 35) tips.push("It feels very hot. Drink water and limit time in the midday sun.");
        else if (weather.feelsLike >= 28) tips.push("It feels warm. Light clothing and hydration may help.");
        else if (weather.feelsLike <= 8) tips.push("It feels cold. Consider wearing warm layers.");
    }
    if (Number.isFinite(weather.humidity) && weather.humidity >= 75) tips.push("Humidity is high right now.");
    if (Number.isFinite(weather.windSpeed) && weather.windSpeed >= 30) tips.push("Winds are strong right now. Secure loose outdoor items.");
    return tips.length ? tips : ["No notable advisories based on the available current conditions."];
}

function renderInsights(weather) {
    const list = $("insights");
    list.replaceChildren(...insightsFor(weather).map(text => {
        const item = document.createElement("li");
        item.innerHTML = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
        const message = document.createElement("span");
        message.textContent = text;
        item.append(message);
        return item;
    }));
    setStatus($("insights-status"), "");
}

function createCityCard(city, error = "") {
    const card = document.createElement("article");
    card.className = `city-card${error ? " is-error" : ""}`;
    const identity = document.createElement("div");
    const name = document.createElement("button");
    name.className = "city-name";
    name.type = "button";
    name.textContent = city.name;
    name.addEventListener("click", () => openLocation(city));
    const country = document.createElement("span");
    country.className = "city-country";
    country.textContent = [city.country, Number.isFinite(city.distanceKm)
        ? `${Math.round(city.distanceKm)} km away` : ""].filter(Boolean).join(" · ");
    const condition = document.createElement("div");
    condition.className = "city-condition";
    condition.textContent = error || city.condition || "Loading live conditions...";
    identity.append(name, country, condition);

    const temperature = document.createElement("strong");
    temperature.className = "city-temperature";
    temperature.textContent = Number.isFinite(city.temperature) ? `${displayTemperature(city.temperature)}°` : "—";
    card.append(identity, temperature);

    if (!error && Number.isFinite(city.code)) {
        const icon = document.createElement("span");
        icon.className = "city-weather-icon";
        icon.setAttribute("aria-hidden", "true");
        icon.innerHTML = weatherIconMarkup(city.code);
        card.append(icon);
    }
    return card;
}

function renderCityCards(results) {
    cityResults = results;
    const list = $("city-list");
    list.replaceChildren(...results.map(result => createCityCard(
        result.status === "fulfilled" ? result.value : result.city,
        result.status === "rejected" ? "Conditions unavailable" : ""
    )));
    const successful = results.filter(result => result.status === "fulfilled").length;
    setStatus($("cities-status"), successful === results.length
        ? ""
        : successful ? "Some city readings could not be loaded." : "Major city conditions are unavailable.", successful === 0);
}

function mapPopup(name, description, temperature) {
    const popup = document.createElement("div");
    popup.className = "map-popup";
    const heading = document.createElement("strong");
    heading.textContent = name;
    const detail = document.createElement("span");
    detail.textContent = `${temperatureText(temperature)} · ${description}`;
    popup.append(heading, detail);
    return popup;
}

function addWeatherMarker(place, isSelected = false) {
    if (!weatherMap || !markerLayer || !Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) return;
    const icon = window.L.divIcon({
        className: "weather-marker-shell",
        html: `<span class="weather-marker${isSelected ? " is-selected" : ""}">${weatherIconMarkup(place.code, place.isDay)}</span>`,
        iconSize: [38, 38],
        iconAnchor: [19, 19]
    });
    const marker = window.L.marker([place.latitude, place.longitude], {
        icon,
        title: place.name
    }).bindPopup(mapPopup(place.name, place.description, place.temperature)).addTo(markerLayer);
    const tooltip = document.createElement("span");
    tooltip.className = `weather-tooltip${isSelected ? " weather-tooltip-selected" : ""}`;
    tooltip.textContent = `${place.name} · ${temperatureText(place.temperature)}`;
    marker.bindTooltip(tooltip, {
        permanent: isSelected,
        direction: "top",
        offset: [0, -22],
        opacity: 1
    });
}

function sameLocation(city, location) {
    return city.name.toLowerCase() === location.name.toLowerCase()
        || (Math.abs(city.latitude - location.latitude) < .25
            && Math.abs(city.longitude - location.longitude) < .25);
}

function updateMapMarkers() {
    if (!weatherMap || !markerLayer) return;
    markerLayer.clearLayers();
    let markerCount = 0;
    const allCities = [...cityWeather, ...indiaMapWeather];
    const uniqueCities = allCities.filter((city, index) =>
        allCities.findIndex(candidate => sameLocation(candidate, city)) === index);
    const otherCities = searchedLocation
        ? uniqueCities.filter(city => !sameLocation(city, searchedLocation))
        : uniqueCities;
    otherCities.forEach(place => addWeatherMarker(place));
    markerCount += otherCities.length;
    if (searchedLocation) {
        if (currentWeather) {
            addWeatherMarker({
                name: [searchedLocation.name, searchedLocation.country].filter(Boolean).join(", "),
                latitude: searchedLocation.latitude,
                longitude: searchedLocation.longitude,
                temperature: currentWeather.temperature,
                code: currentWeather.code,
                isDay: currentWeather.isDay,
                description: currentWeather.description
            }, true);
            markerCount += 1;
        }
        weatherMap.setView([searchedLocation.latitude, searchedLocation.longitude], 8);
    }
    window.setTimeout(() => weatherMap.invalidateSize(), 100);
    if (markerCount === 0) {
        setStatus($("map-status"), "No live weather markers are available.", true);
    } else if (!searchedLocation && indiaMapWeather.length === 0) {
        setStatus($("map-status"), "Live weather markers for India are unavailable. Search a city to add its current conditions.", true);
    } else if (!mapTileError) {
        setStatus($("map-status"), "");
    }
}

function fitIndiaMap() {
    if (!weatherMap) return;
    const indiaBounds = window.L.latLngBounds([[6.5, 68.1], [37.2, 97.4]]);
    weatherMap.fitBounds(indiaBounds, {
        padding: [24, 24],
        maxZoom: 5,
        animate: false
    });
}

function initializeMap() {
    if (!window.L) {
        setStatus($("map-status"), "The map library did not load. Check your connection and refresh.", true);
        return;
    }
    try {
        weatherMap = window.L.map("weather-map", {
            attributionControl: false,
            scrollWheelZoom: false,
            worldCopyJump: true,
            minZoom: 2,
            maxZoom: 10
        }).setView([22, 82], 4);
        markerLayer = window.L.layerGroup().addTo(weatherMap);
        const tiles = window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
            maxZoom: 10,
            minZoom: 2,
            attribution: ""
        }).addTo(weatherMap);
        tiles.once("tileerror", () => {
            mapTileError = true;
            setStatus($("map-status"), "OpenStreetMap tiles could not be loaded. Weather data is still available.", true);
        });
        window.setTimeout(() => {
            weatherMap.invalidateSize();
            fitIndiaMap();
        }, 150);
    } catch (error) {
        setStatus($("map-status"), `Map unavailable: ${error.message}`, true);
    }
}

async function loadNearbyCities(location, sequence) {
    const list = $("city-list");
    list.replaceChildren();
    $("nearby-location").textContent = `Weather near ${location.name || "your location"}`;
    setStatus($("cities-status"), "Finding nearby cities...");
    try {
        const cities = await findNearbyCities(location);
        if (sequence !== searchSequence) return;
        if (!Array.isArray(cities)) throw new Error("Nearby cities could not be loaded.");
        if (!cities.length) {
            setStatus($("cities-status"), "No cities in the available dataset within 300 km.");
            return;
        }
        list.replaceChildren(...cities.map(city => createCityCard(city)));
        const results = await Promise.allSettled(cities.map(city => fetchCityWeather(city)));
        if (sequence !== searchSequence) return;
        const normalized = results.map((result, index) => result.status === "fulfilled"
            ? result
            : { status: "rejected", reason: result.reason, city: cities[index] });
        cityWeather = normalized
            .filter(result => result.status === "fulfilled")
            .map(result => result.value);
        renderCityCards(normalized);
        updateMapMarkers();
    } catch (error) {
        if (sequence === searchSequence) setStatus($("cities-status"), error.message || "Nearby cities are unavailable.", true);
    }
}

async function loadIndiaMapCities() {
    const results = await Promise.allSettled(indiaMapCities.map(city => fetchCityWeather(city)));
    indiaMapWeather = results
        .filter(result => result.status === "fulfilled")
        .map(result => result.value);
    updateMapMarkers();
}

function renderFallbackCurrent(location, forecast) {
    const current = forecast.current;
    return {
        city: location.name,
        country: location.country,
        temperature: current.temperature_2m,
        feelsLike: current.apparent_temperature,
        humidity: current.relative_humidity_2m,
        windSpeed: current.wind_speed_10m,
        condition: weatherDescription(current.weather_code),
        description: weatherDescription(current.weather_code),
        code: current.weather_code,
        isDay: current.is_day === 1,
        source: "Open-Meteo"
    };
}

async function searchCity(city, selectedLocation = null) {
    const sequence = ++searchSequence;
    lastSearch = { city, selectedLocation };
    $("error").hidden = true;
    $("submit").disabled = true;
    $("submit").textContent = "Loading";
    $("header-location").textContent = `Searching for ${city}...`;
    $("current-summary").hidden = true;
    $("location-areas").hidden = true;
    $("last-updated").hidden = true;
    resetWeatherAlerts();
    $("search-progress").hidden = false;
    $("search-progress").value = 25;
    $("retry-search").hidden = true;
    $("details-grid").hidden = true;
    $("forecast-cards").hidden = true;
    $("hourly-charts").hidden = true;
    $("insights").replaceChildren();
    forecastData = null;
    searchedLocation = null;
    currentWeather = null;
    cityWeather = [];
    cityResults = [];
    $("city-list").replaceChildren();
    $("nearby-location").textContent = "Weather near your location";
    setStatus($("cities-status"), "Waiting for the selected location...");
    document.body.removeAttribute("data-weather");
    updateFavoriteButton();
    setStatus($("air-quality-status"), "Loading air quality...");
    $("air-quality-result").hidden = true;
    setStatus($("forecast-status"), "Loading 7-day forecast...");
    setStatus($("chart-status"), "Loading hourly data...");
    setStatus($("details-status"), "Loading current measurements...");
    setStatus($("insights-status"), "Loading current insights...");
    updateMapMarkers();

    const locationPromise = selectedLocation ? Promise.resolve(selectedLocation) : geocodeCity(city);
    const forecastPromise = locationPromise.then(location => {
        if (sequence === searchSequence) $("search-progress").value = 60;
        return fetchForecast(location);
    });
    const [currentResult, locationResult, forecastResult] = await Promise.allSettled([
        selectedLocation ? Promise.reject(new Error("Using selected coordinates.")) : fetchCurrentWeather(city),
        locationPromise,
        forecastPromise
    ]);
    if (sequence !== searchSequence) return;

    const location = locationResult.status === "fulfilled" ? locationResult.value : null;
    searchedLocation = location ? {
        name: location.name,
        country: location.country,
        locality: location.locality || "",
        city: location.city || "",
        region: location.region || location.admin1 || "",
        countryCode: location.countryCode || location.country_code || "",
        areas: Array.isArray(location.areas) ? location.areas : [
            location.admin4, location.admin3, location.admin2
        ].filter(Boolean),
        latitude: location.latitude,
        longitude: location.longitude
    } : null;
    updateFavoriteButton();
    if (location) {
        loadAirQuality(location, sequence);
        loadNearbyCities(location, sequence);
        loadWeatherAlerts(searchedLocation, () => sequence === searchSequence);
    } else {
        setStatus($("air-quality-status"), "Air quality is unavailable without coordinates.", true);
        setStatus($("cities-status"), "Nearby cities require a location.", true);
    }

    if (location) {
        showPlace(location);
    } else if (currentResult.status === "fulfilled" && currentResult.value) {
        $("header-location").textContent = [currentResult.value.city, currentResult.value.country].filter(Boolean).join(", ");
    } else {
        $("header-location").textContent = "Location unavailable";
    }

    const forecast = forecastResult?.status === "fulfilled" ? forecastResult.value : null;
    if (forecast) {
        renderForecast(forecast);
        renderHourly(forecast);
        if (forecast.fetchedAt) {
            $("last-updated").textContent = "Forecast fetched " + new Date(forecast.fetchedAt).toLocaleString();
            $("last-updated").hidden = false;
        }
    } else {
        $("retry-search").hidden = false;
        setStatus($("forecast-status"), locationResult.status === "rejected"
            ? locationResult.reason.message
            : forecastResult?.reason?.message || "Forecast data is unavailable.", true);
        $("forecast-cards").hidden = true;
        $("hourly-charts").hidden = true;
        setStatus($("chart-status"), forecastResult?.reason?.message || "Hourly forecast is unavailable.", true);
    }

    if (locationResult.status === "rejected") {
        $("details-location").textContent = "Current city";
    }
    if (currentResult.status === "fulfilled" && currentResult.value) {
        currentWeather = currentResult.value;
        renderCurrent(currentWeather, forecast);
        setStatus($("error"), "");
    } else if (forecast) {
        currentWeather = renderFallbackCurrent(location, forecast);
        renderCurrent(currentWeather, forecast);
        if (selectedLocation || currentResult.status === "fulfilled") {
            setStatus($("error"), "");
        } else {
            setStatus($("error"), `OpenWeatherMap current data is unavailable: ${currentResult.reason.message} Showing current conditions from Open-Meteo.`, true);
        }
    } else {
        currentWeather = null;
        $("current-summary").hidden = true;
        $("details-grid").hidden = true;
        const failure = selectedLocation || currentResult.status === "fulfilled"
            ? forecastResult?.reason?.message || "Weather could not be loaded for this location."
            : currentResult.reason.message;
        setStatus($("details-status"), failure, true);
        $("insights").replaceChildren();
        setStatus($("insights-status"), "Insights are unavailable without current weather data.", true);
        if (locationResult.status === "rejected") {
            setStatus($("error"), `${currentResult.reason?.message || ""} ${locationResult.reason.message}`.trim(), true);
        } else {
            setStatus($("error"), failure, true);
        }
    }

    updateMapMarkers();
    $("search-progress").hidden = true;
    $("submit").disabled = false;
    $("submit").textContent = "Search";
}

document.querySelectorAll(".forecast-tab").forEach(button => {
    button.addEventListener("click", () => {
        selectedRange = button.dataset.range;
        document.querySelectorAll(".forecast-tab").forEach(tab => {
            tab.setAttribute("aria-selected", String(tab === button));
        });
        if (forecastData) renderForecast(forecastData);
    });
});

$("search").addEventListener("submit", event => {
    event.preventDefault();
    if ($("submit").disabled) return;
    const city = $("city").value.trim();
    if (!city) {
        setStatus($("error"), "Please enter a city name.", true);
        return;
    }
    searchCity(city).catch(error => {
        $("search-progress").hidden = true;
        $("retry-search").hidden = false;
        setStatus($("error"), error.message || "Weather search failed. Please try again.", true);
        setStatus($("forecast-status"), "Forecast could not be loaded.", true);
        setStatus($("chart-status"), "Hourly data could not be loaded.", true);
        setStatus($("details-status"), "Current measurements could not be loaded.", true);
        setStatus($("insights-status"), "Insights could not be loaded.", true);
        $("submit").disabled = false;
        $("submit").textContent = "Search";
    });
});

$("retry-search").addEventListener("click", () => {
    if (!lastSearch) return;
    const { city, selectedLocation } = lastSearch;
    searchCity(city, selectedLocation).catch(error => {
        $("search-progress").hidden = true;
        $("retry-search").hidden = false;
        $("submit").disabled = false;
        $("submit").textContent = "Search";
        setStatus($("error"), error.message || "Weather search failed.", true);
    });
});

$("theme-toggle").addEventListener("click", event => {
    const button = event.currentTarget;
    const light = document.body.dataset.theme !== "light";
    document.body.dataset.theme = light ? "light" : "dark";
    button.setAttribute("aria-pressed", String(light));
    button.setAttribute("aria-label", `Switch to ${light ? "dark" : "light"} theme`);
    $("theme-label").textContent = light ? "Dark" : "Light";
    document.querySelector(".sun-icon").hidden = light;
    document.querySelector(".moon-icon").hidden = !light;
});

$("map-india").addEventListener("click", () => {
    fitIndiaMap();
});

function sameCoordinates(first, second) {
    return Math.abs(first.latitude - second.latitude) < .001
        && Math.abs(first.longitude - second.longitude) < .001;
}

function updateFavoriteButton() {
    const button = $("favorite-toggle");
    const saved = searchedLocation && savedCities.some(city => sameCoordinates(city, searchedLocation));
    button.disabled = !searchedLocation;
    button.textContent = saved ? "★ Saved" : "☆ Save city";
    button.setAttribute("aria-pressed", String(Boolean(saved)));
}

function renderFavorites() {
    const list = $("favorites");
    list.replaceChildren(...savedCities.map(city => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "quiet-button favorite-city";
        button.textContent = formatPlace(city);
        button.addEventListener("click", () => openLocation(city));
        return button;
    }));
    updateFavoriteButton();
}

function openLocation(location) {
    closeSuggestions();
    $("city").value = location.name;
    setStatus($("location-status"), "");
    searchCity(location.name, location).catch(error => {
        setStatus($("error"), error.message || "Weather search failed.", true);
        $("submit").disabled = false;
        $("submit").textContent = "Search";
    });
}

$("favorite-toggle").addEventListener("click", () => {
    if (!searchedLocation) return;
    const index = savedCities.findIndex(city => sameCoordinates(city, searchedLocation));
    if (index >= 0) savedCities.splice(index, 1);
    else savedCities.push({ ...searchedLocation });
    writePreference("skycast-favorites", savedCities);
    renderFavorites();
});

function updateUnit() {
    $("unit-toggle").textContent = `°${temperatureUnit} · Switch`;
    $("unit-toggle").setAttribute("aria-label", `Switch to degrees ${temperatureUnit === "C" ? "Fahrenheit" : "Celsius"}`);
    $("chart-unit").textContent = `°${temperatureUnit}`;
}

$("unit-toggle").addEventListener("click", () => {
    temperatureUnit = temperatureUnit === "C" ? "F" : "C";
    writePreference("skycast-unit", temperatureUnit);
    updateUnit();
    if (currentWeather) renderCurrent(currentWeather, forecastData);
    if (forecastData) {
        renderForecast(forecastData);
        renderHourly(forecastData);
    }
    if (cityResults.length) renderCityCards(cityResults);
    updateMapMarkers();
});

let suggestionTimer;
let suggestionSequence = 0;
let suggestions = [];
let activeSuggestion = -1;

function closeSuggestions() {
    clearTimeout(suggestionTimer);
    suggestionSequence++;
    suggestions = [];
    activeSuggestion = -1;
    $("city-suggestions").hidden = true;
    $("city-suggestions").replaceChildren();
    $("city").setAttribute("aria-expanded", "false");
    $("city").removeAttribute("aria-activedescendant");
}

function showSuggestions(locations) {
    suggestions = locations.filter(validLocation);
    activeSuggestion = -1;
    const list = $("city-suggestions");
    list.replaceChildren(...suggestions.map((location, index) => {
        const item = document.createElement("li");
        item.id = `city-option-${index}`;
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", "false");
        item.textContent = formatPlace(location);
        item.addEventListener("pointerdown", event => {
            event.preventDefault();
            openLocation(location);
        });
        return item;
    }));
    list.hidden = suggestions.length === 0;
    $("city").setAttribute("aria-expanded", String(!list.hidden));
}

$("city").addEventListener("input", () => {
    closeSuggestions();
    const query = $("city").value.trim();
    if (query.length < 2) return;
    const sequence = suggestionSequence;
    suggestionTimer = setTimeout(async () => {
        try {
            const places = await searchPlaces(query);
            if (sequence === suggestionSequence) {
                const saved = savedCities.filter(place => formatPlace(place).toLowerCase().includes(query.toLowerCase()));
                const combined = [...saved, ...places].filter(validLocation);
                showSuggestions(combined.filter((place, index) =>
                    combined.findIndex(other => sameCoordinates(place, other)) === index).slice(0, 10));
            }
        } catch { /* A normal city search remains available. */ }
    }, 250);
});

$("city").addEventListener("keydown", event => {
    if (event.key === "Escape") { closeSuggestions(); return; }
    if (!suggestions.length) return;
    if (event.key === "Enter" && activeSuggestion >= 0) {
        event.preventDefault();
        openLocation(suggestions[activeSuggestion]);
        return;
    }
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    activeSuggestion = event.key === "ArrowDown"
        ? (activeSuggestion + 1) % suggestions.length
        : (activeSuggestion <= 0 ? suggestions.length - 1 : activeSuggestion - 1);
    [...$("city-suggestions").children].forEach((item, index) => {
        item.setAttribute("aria-selected", String(index === activeSuggestion));
    });
    $("city").setAttribute("aria-activedescendant", `city-option-${activeSuggestion}`);
});
$("city").addEventListener("blur", closeSuggestions);
$("search").addEventListener("submit", closeSuggestions);

let locationRequest = 0;

async function resolveDeviceCity(latitude, longitude) {
    try {
        const params = new URLSearchParams({
            latitude: String(latitude),
            longitude: String(longitude),
            localityLanguage: "en"
        });
        const response = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?${params}`, {
            signal: AbortSignal.timeout(5000)
        });
        if (!response.ok) return null;
        const data = await response.json();
        if (data.lookupSource && data.lookupSource !== "coordinates") return null;
        const locality = data.locality?.trim() || "";
        const city = data.city?.trim() || "";
        const administrative = Array.isArray(data.localityInfo?.administrative)
            ? [...data.localityInfo.administrative].reverse() : [];
        const areas = administrative.map(area => area?.name).filter(name => typeof name === "string" && name.trim());
        const name = locality || city || areas[0] || "";
        return name ? {
            name,
            locality,
            city,
            areas,
            region: data.principalSubdivision?.trim() || "",
            countryCode: data.countryCode || "",
            country: data.countryName?.trim() || ""
        } : null;
    } catch {
        return null;
    }
}

function locationFailure(message, automatic) {
    if (automatic) return;
    setStatus($("location-status"), message + " You can also find an approximate city using your IP address.", true);
    $("approximate-location").hidden = false;
}

function locateUser(automatic = false) {
    const request = ++locationRequest;
    const startingSearch = searchSequence;
    const button = $("locate");
    $("approximate-location").hidden = true;
    if (window.isSecureContext === false) {
        locationFailure("Device location requires HTTPS or localhost.", automatic);
        return;
    }
    if (!navigator.geolocation) {
        locationFailure("This browser does not provide device location.", automatic);
        return;
    }
    if (!automatic) {
        setStatus($("location-status"), "Waiting for browser location permission...");
        button.disabled = true;
    }
    const finish = () => { if (request === locationRequest) button.disabled = false; };
    navigator.geolocation.getCurrentPosition(async position => {
        if (request !== locationRequest || startingSearch !== searchSequence) {
            finish();
            return;
        }
        if (!automatic) setStatus($("location-status"), "Finding your city name...");
        const { latitude, longitude } = position.coords;
        const place = await resolveDeviceCity(latitude, longitude);
        finish();
        if (request !== locationRequest || startingSearch !== searchSequence) return;
        openLocation({
            name: place?.name || "Current location",
            country: place?.country || "",
            countryCode: place?.countryCode || "",
            locality: place?.locality || "",
            city: place?.city || "",
            region: place?.region || "",
            areas: place?.areas || [],
            latitude,
            longitude
        });
    }, error => {
        finish();
        if (request !== locationRequest || startingSearch !== searchSequence) return;
        const messages = {
            1: "Location permission was denied. Allow location for this site in your browser settings.",
            2: "Your device could not determine its location. Check your device location settings.",
            3: "Location lookup timed out. Try again."
        };
        locationFailure(messages[error.code] || "Device location is unavailable.", automatic);
    }, { timeout: 15000, maximumAge: 0, enableHighAccuracy: false });
}
$("locate").addEventListener("click", () => {
    writePreference("skycast-location-enabled", true);
    locateUser();
});

$("approximate-location").addEventListener("click", async () => {
    const button = $("approximate-location");
    const request = ++locationRequest;
    const startingSearch = searchSequence;
    button.disabled = true;
    setStatus($("location-status"), "Looking up your approximate city using your IP address...");
    try {
        const data = await fetchJson("https://ipwho.is/?fields=success,city,country,latitude,longitude", "Approximate location");
        const location = {
            name: data.city || "Approximate location",
            country: data.country || "",
            latitude: data.latitude,
            longitude: data.longitude
        };
        if (data.success === false || !validLocation(location)) throw new Error("Approximate location is unavailable.");
        if (request !== locationRequest || startingSearch !== searchSequence) return;
        openLocation(location);
        setStatus($("location-status"), "Showing an approximate location based on your IP address.");
        button.hidden = true;
    } catch (error) {
        if (request === locationRequest && startingSearch === searchSequence) {
            setStatus($("location-status"), (error.message || "Approximate location failed.") + " Search for your city instead.", true);
        }
    } finally {
        button.disabled = false;
    }
});

async function loadAirQuality(location, sequence) {
    try {
        const params = new URLSearchParams({
            latitude: String(location.latitude),
            longitude: String(location.longitude),
            current: "us_aqi,pm2_5,pm10"
        });
        const data = await fetchJson(`https://air-quality-api.open-meteo.com/v1/air-quality?${params}`, "Air quality");
        if (sequence !== searchSequence) return;
        const current = data.current;
        if (!Number.isFinite(current?.us_aqi)) throw new Error("Air quality data is unavailable.");
        const aqi = Math.round(current.us_aqi);
        const bands = [[50, "Good"], [100, "Moderate"], [150, "Unhealthy for sensitive groups"],
            [200, "Unhealthy"], [300, "Very unhealthy"], [Infinity, "Hazardous"]];
        const [limit, label] = bands.find(([maximum]) => aqi <= maximum);
        const result = $("air-quality-result");
        const heading = document.createElement("strong");
        heading.textContent = `${aqi} · ${label}`;
        const particles = document.createElement("span");
        particles.textContent = [
            Number.isFinite(current.pm2_5) ? `PM2.5 ${current.pm2_5.toFixed(1)} µg/m³` : "",
            Number.isFinite(current.pm10) ? `PM10 ${current.pm10.toFixed(1)} µg/m³` : ""
        ].filter(Boolean).join(" · ");
        result.dataset.band = String(limit);
        result.replaceChildren(heading, particles);
        result.hidden = false;
        setStatus($("air-quality-status"), "");
    } catch (error) {
        if (sequence === searchSequence) setStatus($("air-quality-status"), error.message || "Air quality is unavailable.", true);
    }
}

renderFavorites();
updateUnit();
let chartResizeTimer;
window.addEventListener?.("resize", () => {
    clearTimeout(chartResizeTimer);
    chartResizeTimer = setTimeout(() => {
        if (forecastData) renderHourly(forecastData);
    }, 120);
});
if (readPreference("skycast-location-enabled", false) && navigator.permissions && navigator.geolocation) {
    navigator.permissions.query({ name: "geolocation" }).then(permission => {
        if (permission.state === "granted" && searchSequence === 0) locateUser(true);
    }).catch(() => {});
}

initializeMap();
loadIndiaMapCities().catch(error => {
    setStatus($("map-status"), error.message || "Live India city markers could not be loaded.", true);
});
