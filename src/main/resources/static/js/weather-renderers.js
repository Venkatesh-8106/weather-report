import { weatherDescription, weatherIconMarkup, formatDay } from "./weather-utils.js";
import { drawTemperatureChart, drawRainChart } from "./charts.js";

const $ = id => document.getElementById(id);
export function renderForecastCards(data, selectedRange, displayTemperature, setStatus) {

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
        high.textContent = `${Number.isFinite(data.daily.temperature_2m_max[index]) ? displayTemperature(data.daily.temperature_2m_max[index]) + "°" : "—"}`;
        const low = document.createElement("span");
        low.textContent = `${Number.isFinite(data.daily.temperature_2m_min[index]) ? displayTemperature(data.daily.temperature_2m_min[index]) + "°" : "—"}`;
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

export function renderHourlyCharts(data, displayTemperature, temperatureUnit, setStatus) {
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

export function insightsFor(weather) {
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
    if (!tips.length && !Number.isFinite(weather.temperature)) {
        return ["Current temperature is unavailable. Weather insights may be incomplete."];
    }
    return tips.length ? tips : ["No notable advisories based on the available current conditions."];
}

export function renderInsights(weather, setStatus) {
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
