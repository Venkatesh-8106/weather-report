const $ = id => document.getElementById(id);
const svgNamespace = "http://www.w3.org/2000/svg";
const majorCities = [
    { name: "New York", country: "United States", latitude: 40.7128, longitude: -74.0060 },
    { name: "London", country: "United Kingdom", latitude: 51.5072, longitude: -0.1276 },
    { name: "Tokyo", country: "Japan", latitude: 35.6762, longitude: 139.6503 },
    { name: "Sydney", country: "Australia", latitude: -33.8688, longitude: 151.2093 }
];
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

function setStatus(element, message, isError = false) {
    element.textContent = message;
    element.hidden = !message;
    element.classList.toggle("is-error", isError);
}

async function fetchJson(url, provider) {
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

async function fetchCurrentWeather(city) {
    const query = `/api/weather?city=${encodeURIComponent(city)}`;
    const data = await fetchJson(query, "OpenWeatherMap");
    return {
        city: data.city,
        country: data.country,
        temperature: data.temperature,
        feelsLike: data.feelsLike,
        humidity: data.humidity,
        windSpeed: data.windSpeed,
        condition: data.condition,
        description: data.description,
        code: openWeatherCode(data.condition),
        isDay: !data.icon.endsWith("n"),
        source: "OpenWeatherMap"
    };
}

async function geocodeCity(city) {
    const params = new URLSearchParams({
        name: city,
        count: "1",
        language: "en",
        format: "json"
    });
    const data = await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?${params}`, "City search");
    const location = data.results?.[0];
    if (!location) {
        throw new Error(`Couldn't find coordinates for "${city}". Check the spelling and try again.`);
    }
    return location;
}

async function fetchForecast(location) {
    const params = new URLSearchParams({
        latitude: String(location.latitude),
        longitude: String(location.longitude),
        current: "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m,pressure_msl",
        hourly: "temperature_2m,precipitation_probability,precipitation,weather_code",
        daily: "weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset",
        timezone: "auto",
        forecast_days: "7"
    });
    const data = await fetchJson(`https://api.open-meteo.com/v1/forecast?${params}`, "Forecast");
    if (!data.current || !data.hourly?.time?.length || !data.hourly?.temperature_2m?.length
        || !data.daily?.time?.length || !data.daily?.temperature_2m_max?.length
        || !data.daily?.temperature_2m_min?.length || !data.daily?.weather_code?.length) {
        throw new Error("The forecast provider returned incomplete weather data.");
    }
    return data;
}

async function fetchCityWeather(city) {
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

function weatherKind(code) {
    if (code === 0) return "clear";
    if (code === 1 || code === 2) return "partly";
    if (code === 3) return "cloud";
    if (code === 45 || code === 48) return "fog";
    if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return "rain";
    if ([71, 73, 75, 77, 85, 86].includes(code)) return "snow";
    if ([95, 96, 99].includes(code)) return "storm";
    return "cloud";
}

function weatherDescription(code) {
    if (code === 0) return "Clear sky";
    if (code === 1) return "Mainly clear";
    if (code === 2) return "Partly cloudy";
    if (code === 3) return "Overcast";
    if (code === 45 || code === 48) return "Fog";
    if ([51, 53, 55, 56, 57].includes(code)) return "Drizzle";
    if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return "Rain";
    if ([71, 73, 75, 77, 85, 86].includes(code)) return "Snow";
    if ([95, 96, 99].includes(code)) return "Thunderstorm";
    return "Weather conditions";
}

function openWeatherCode(condition) {
    if (condition === "Clear") return 0;
    if (condition === "Clouds") return 3;
    if (condition === "Drizzle") return 51;
    if (condition === "Rain") return 61;
    if (condition === "Snow") return 71;
    if (condition === "Thunderstorm") return 95;
    if (["Mist", "Smoke", "Haze", "Dust", "Fog", "Sand", "Ash"].includes(condition)) return 45;
    return 3;
}

function weatherIconMarkup(code, isDay = true) {
    const kind = weatherKind(code);
    const sun = isDay
        ? '<circle cx="23" cy="21" r="8" fill="currentColor" opacity=".92"/><path d="M23 7v3m0 22v3m14-14h-3M12 21H9m24-10-2 2m-16 16-2 2m20 0-2-2m-16-16-2-2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
        : '<path d="M30 8a13 13 0 0 0 14 17A16 16 0 1 1 30 8Z" fill="currentColor" opacity=".9"/><circle cx="13" cy="13" r="1" fill="currentColor"/><circle cx="19" cy="8" r="1" fill="currentColor"/>';
    const cloud = '<path d="M15 33h23a8 8 0 0 0 .4-16A13 13 0 0 0 14 20a6.5 6.5 0 0 0 1 13Z" fill="#8498a7" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>';
    let detail = "";
    if (kind === "clear") detail = sun;
    if (kind === "partly") detail = `${sun}${cloud}`;
    if (kind === "cloud" || kind === "fog") detail = cloud;
    if (kind === "rain") detail = `${cloud}<path d="m21 38-2 4m11-4-2 4m11-4-2 4" stroke="#8fd3e3" stroke-width="2.5" stroke-linecap="round"/>`;
    if (kind === "snow") detail = `${cloud}<path d="M20 39v5m-2.2-3.8 4.4 2.6m0-2.6-4.4 2.6m13-2.3v5m-2.2-3.8 4.4 2.6m0-2.6-4.4 2.6" stroke="#d7eef6" stroke-width="1.8" stroke-linecap="round"/>`;
    if (kind === "storm") detail = `${cloud}<path d="m28 35-5 8h5l-2 6 8-10h-5l2-4" fill="#e8c66c" stroke="#e8c66c" stroke-linejoin="round"/>`;
    if (kind === "fog") detail += '<path d="M13 39h27m-23 5h20" stroke="#b3c0c6" stroke-width="2" stroke-linecap="round"/>';
    return `<svg viewBox="0 0 52 52" fill="none" xmlns="${svgNamespace}">${detail}</svg>`;
}

function createSvgElement(name, attributes = {}) {
    const element = document.createElementNS(svgNamespace, name);
    Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
    return element;
}

function setSvgLabel(svg, label) {
    svg.setAttribute("viewBox", "0 0 640 160");
    svg.replaceChildren();
    const title = createSvgElement("title");
    title.textContent = label;
    svg.append(title);
}

function addChartGrid(svg, chart, labels) {
    const { left, right, top, bottom, width, height } = chart;
    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;
    for (let index = 0; index <= 2; index += 1) {
        const y = top + plotHeight * index / 2;
        svg.append(createSvgElement("line", { x1: left, y1: y, x2: width - right, y2: y, class: "chart-grid" }));
    }
    labels.forEach(({ label, value }) => {
        const y = top + plotHeight * value;
        const text = createSvgElement("text", { x: 2, y: y + 3, class: "chart-axis-label" });
        text.textContent = label;
        svg.append(text);
    });
    return { plotWidth, plotHeight };
}

function drawTemperatureChart(times, values) {
    const svg = $("temperature-chart");
    setSvgLabel(svg, "Temperature over the next 24 hours in degrees Celsius");
    const valid = values.filter(Number.isFinite);
    if (valid.length < 2) return false;

    const chart = { width: 640, height: 160, left: 34, right: 8, top: 10, bottom: 26 };
    const { plotWidth, plotHeight } = addChartGrid(svg, chart, [
        { label: `${Math.round(Math.max(...valid))}°`, value: 0 },
        { label: `${Math.round((Math.max(...valid) + Math.min(...valid)) / 2)}°`, value: .5 },
        { label: `${Math.round(Math.min(...valid))}°`, value: 1 }
    ]);
    const min = Math.min(...valid) - 1;
    const range = Math.max(1, Math.max(...valid) - min);
    const points = values.map((value, index) => {
        if (!Number.isFinite(value)) return null;
        return {
            x: chart.left + plotWidth * index / Math.max(1, values.length - 1),
            y: chart.top + plotHeight * (1 - (value - min) / range)
        };
    });
    const path = points.filter(Boolean).map((point, index) => `${index === 0 ? "M" : "L"}${point.x},${point.y}`).join(" ");
    const defs = createSvgElement("defs");
    const gradient = createSvgElement("linearGradient", { id: "temperature-area", x1: "0", x2: "0", y1: "0", y2: "1" });
    gradient.append(
        createSvgElement("stop", { offset: "0%", "stop-color": "#a9d8d2", "stop-opacity": ".28" }),
        createSvgElement("stop", { offset: "100%", "stop-color": "#a9d8d2", "stop-opacity": "0" })
    );
    defs.append(gradient);
    svg.append(defs);
    const first = points.find(Boolean);
    const last = points.slice().reverse().find(Boolean);
    svg.append(createSvgElement("path", {
        d: `${path} L${last.x},${chart.height - chart.bottom} L${first.x},${chart.height - chart.bottom} Z`,
        class: "chart-area"
    }));
    svg.append(createSvgElement("path", { d: path, class: "chart-line" }));

    points.forEach((point, index) => {
        if (!point) return;
        if (index % 6 === 0 || index === points.length - 1) {
            const circle = createSvgElement("circle", { cx: point.x, cy: point.y, r: 3.2, class: "chart-point" });
            const title = createSvgElement("title");
            title.textContent = `${formatHour(times[index])}: ${Math.round(values[index])}°C`;
            circle.append(title);
            svg.append(circle);
            const label = createSvgElement("text", {
                x: point.x,
                y: chart.height - 5,
                "text-anchor": "middle",
                class: "chart-axis-label"
            });
            label.textContent = formatHour(times[index]);
            svg.append(label);
        }
    });
    return true;
}

function drawRainChart(times, values) {
    const svg = $("rain-chart");
    setSvgLabel(svg, "Chance of rain over the next 24 hours");
    const valid = values.some(Number.isFinite);
    if (!valid) return false;

    const chart = { width: 640, height: 130, left: 34, right: 8, top: 8, bottom: 25 };
    const { plotWidth, plotHeight } = addChartGrid(svg, chart, [
        { label: "100%", value: 0 },
        { label: "50%", value: .5 },
        { label: "0%", value: 1 }
    ]);
    const step = plotWidth / values.length;
    const barWidth = Math.max(4, step * .55);
    values.forEach((value, index) => {
        if (!Number.isFinite(value)) return;
        const barHeight = plotHeight * Math.max(0, Math.min(100, value)) / 100;
        const x = chart.left + step * index + (step - barWidth) / 2;
        const y = chart.top + plotHeight - barHeight;
        const bar = createSvgElement("rect", {
            x, y, width: barWidth, height: Math.max(1, barHeight), class: "rain-bar"
        });
        const title = createSvgElement("title");
        title.textContent = `${formatHour(times[index])}: ${Math.round(value)}% chance`;
        bar.append(title);
        svg.append(bar);
        if (index % 6 === 0 || index === values.length - 1) {
            const label = createSvgElement("text", {
                x: chart.left + step * index + step / 2,
                y: chart.height - 5,
                "text-anchor": "middle",
                class: "chart-axis-label"
            });
            label.textContent = formatHour(times[index]);
            svg.append(label);
        }
    });
    return true;
}

function formatHour(value) {
    const match = /T(\d{2}):/.exec(value);
    if (!match) return "";
    const hour = Number(match[1]);
    return `${hour % 12 || 12}${hour < 12 ? "AM" : "PM"}`;
}

function formatDay(value, index) {
    if (index === 0) return "Today";
    if (index === 1) return "Tomorrow";
    return new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" });
}

function formatClock(value) {
    const match = /T(\d{2}):(\d{2})/.exec(value || "");
    if (!match) return "";
    const date = new Date(Date.UTC(2020, 0, 1, Number(match[1]), Number(match[2])));
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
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
        high.textContent = `${Math.round(data.daily.temperature_2m_max[index])}°`;
        const low = document.createElement("span");
        low.textContent = `${Math.round(data.daily.temperature_2m_min[index])}°`;
        temperatures.append(high, low);
        card.append(day, icon, condition, temperatures);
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
    if (!drawTemperatureChart(times, temperatures)) {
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
    $("current-temperature").textContent = Math.round(weather.temperature);
    $("current-feels").textContent = Number.isFinite(weather.feelsLike)
        ? `Feels like ${Math.round(weather.feelsLike)}°C`
        : "";
    $("current-source").textContent = weather.source;
    $("current-weather-icon").innerHTML = weatherIconMarkup(weather.code, weather.isDay);
    const locationName = [weather.city, weather.country].filter(Boolean).join(", ");
    $("header-location").textContent = locationName;
    $("details-location").textContent = locationName;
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
    const name = document.createElement("div");
    name.className = "city-name";
    name.textContent = city.name;
    const country = document.createElement("span");
    country.className = "city-country";
    country.textContent = city.country;
    const condition = document.createElement("div");
    condition.className = "city-condition";
    condition.textContent = error || city.condition || "Loading live conditions...";
    identity.append(name, country, condition);

    const temperature = document.createElement("strong");
    temperature.className = "city-temperature";
    temperature.textContent = Number.isFinite(city.temperature) ? `${Math.round(city.temperature)}°` : "—";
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
    detail.textContent = `${Math.round(temperature)}°C · ${description}`;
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
    tooltip.textContent = `${place.name} · ${Math.round(place.temperature)}°C`;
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

async function loadMajorCities() {
    const list = $("city-list");
    list.replaceChildren(...majorCities.map(city => createCityCard(city)));
    const results = await Promise.allSettled(majorCities.map(city => fetchCityWeather(city)));
    const normalized = results.map((result, index) => result.status === "fulfilled"
        ? result
        : { status: "rejected", reason: result.reason, city: majorCities[index] });
    cityWeather = normalized
        .filter(result => result.status === "fulfilled")
        .map(result => result.value);
    renderCityCards(normalized);
    updateMapMarkers();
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

async function searchCity(city) {
    const sequence = ++searchSequence;
    $("error").hidden = true;
    $("submit").disabled = true;
    $("submit").textContent = "Loading";
    $("header-location").textContent = `Searching for ${city}...`;
    $("current-summary").hidden = true;
    $("details-grid").hidden = true;
    $("forecast-cards").hidden = true;
    $("hourly-charts").hidden = true;
    $("insights").replaceChildren();
    forecastData = null;
    searchedLocation = null;
    currentWeather = null;
    setStatus($("forecast-status"), "Loading 7-day forecast...");
    setStatus($("chart-status"), "Loading hourly data...");
    setStatus($("details-status"), "Loading current measurements...");
    setStatus($("insights-status"), "Loading current insights...");
    updateMapMarkers();

    const [currentResult, locationResult] = await Promise.allSettled([
        fetchCurrentWeather(city),
        geocodeCity(city)
    ]);
    if (sequence !== searchSequence) return;

    const location = locationResult.status === "fulfilled" ? locationResult.value : null;
    searchedLocation = location ? {
        name: location.name,
        country: location.country,
        latitude: location.latitude,
        longitude: location.longitude
    } : null;

    let forecastResult = null;
    if (location) {
        forecastResult = await Promise.allSettled([fetchForecast(location)]).then(results => results[0]);
    }
    if (sequence !== searchSequence) return;

    if (location) {
        $("header-location").textContent = [location.name, location.country].filter(Boolean).join(", ");
    } else if (currentResult.status === "fulfilled") {
        $("header-location").textContent = [currentResult.value.city, currentResult.value.country].filter(Boolean).join(", ");
    } else {
        $("header-location").textContent = "Location unavailable";
    }

    const forecast = forecastResult?.status === "fulfilled" ? forecastResult.value : null;
    if (forecast) {
        renderForecast(forecast);
        renderHourly(forecast);
    } else {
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
    if (currentResult.status === "fulfilled") {
        currentWeather = currentResult.value;
        renderCurrent(currentWeather, forecast);
        setStatus($("error"), "");
    } else if (forecast) {
        currentWeather = renderFallbackCurrent(location, forecast);
        renderCurrent(currentWeather, forecast);
        if (currentResult.reason.message === "The server has no OpenWeatherMap API key configured.") {
            setStatus($("error"), "");
        } else {
            setStatus($("error"), `OpenWeatherMap current data is unavailable: ${currentResult.reason.message} Showing current conditions from Open-Meteo.`, true);
        }
    } else {
        currentWeather = null;
        $("current-summary").hidden = true;
        $("details-grid").hidden = true;
        setStatus($("details-status"), currentResult.reason.message, true);
        $("insights").replaceChildren();
        setStatus($("insights-status"), "Insights are unavailable without current weather data.", true);
        if (locationResult.status === "rejected") {
            setStatus($("error"), `${currentResult.reason.message} ${locationResult.reason.message}`, true);
        } else {
            setStatus($("error"), currentResult.reason.message, true);
        }
    }

    updateMapMarkers();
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
        setStatus($("error"), error.message || "Weather search failed. Please try again.", true);
        setStatus($("forecast-status"), "Forecast could not be loaded.", true);
        setStatus($("chart-status"), "Hourly data could not be loaded.", true);
        setStatus($("details-status"), "Current measurements could not be loaded.", true);
        setStatus($("insights-status"), "Insights could not be loaded.", true);
        $("submit").disabled = false;
        $("submit").textContent = "Search";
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

initializeMap();
loadMajorCities().catch(error => {
    setStatus($("cities-status"), error.message || "City conditions could not be loaded.", true);
});
loadIndiaMapCities().catch(error => {
    setStatus($("map-status"), error.message || "Live India city markers could not be loaded.", true);
});
