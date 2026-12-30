import { formatHour } from "./weather-utils.js";
const $ = id => document.getElementById(id);
const svgNamespace = "http://www.w3.org/2000/svg";

export function createSvgElement(name, attributes = {}) {
    const element = document.createElementNS(svgNamespace, name);
    Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
    return element;
}

export function setSvgLabel(svg, label, height) {
    const measured = svg.parentElement?.getBoundingClientRect?.().width || 640;
    const width = Math.max(260, Math.round(measured));
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.replaceChildren();
    const title = createSvgElement("title");
    title.textContent = label;
    svg.append(title);
    return width;
}

export function addChartGrid(svg, chart, labels) {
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

export function drawTemperatureChart(times, values, displayTemperature, temperatureUnit) {
    const svg = $("temperature-chart");
    const width = setSvgLabel(svg, `Temperature over the next 24 hours in degrees ${temperatureUnit}`, 120);
    const valid = values.filter(Number.isFinite);
    if (valid.length < 2) return false;

    const chart = { width, height: 120, left: 32, right: 14, top: 10, bottom: 24 };
    const { plotWidth, plotHeight } = addChartGrid(svg, chart, [
        { label: `${displayTemperature(Math.max(...valid))}°`, value: 0 },
        { label: `${displayTemperature((Math.max(...valid) + Math.min(...valid)) / 2)}°`, value: .5 },
        { label: `${displayTemperature(Math.min(...valid))}°`, value: 1 }
    ]);
    const min = Math.min(...valid);
    const range = Math.max(1, Math.max(...valid) - min);
    const points = values.map((value, index) => {
        if (!Number.isFinite(value)) return null;
        return {
            x: chart.left + plotWidth * index / Math.max(1, values.length - 1),
            y: chart.top + plotHeight * (1 - (value - min) / range)
        };
    });
    const segments = [];
    let segment = [];
    for (const point of points) {
        if (point) segment.push(point);
        else if (segment.length) { segments.push(segment); segment = []; }
    }
    if (segment.length) segments.push(segment);
    const line = points => points.map((point, index) => `${index ? "L" : "M"}${point.x},${point.y}`).join(" ");
    const path = segments.map(line).join(" ");
    const defs = createSvgElement("defs");
    const gradient = createSvgElement("linearGradient", { id: "temperature-area", x1: "0", x2: "0", y1: "0", y2: "1" });
    gradient.append(
        createSvgElement("stop", { offset: "0%", "stop-color": "#a9d8d2", "stop-opacity": ".28" }),
        createSvgElement("stop", { offset: "100%", "stop-color": "#a9d8d2", "stop-opacity": "0" })
    );
    defs.append(gradient);
    svg.append(defs);
    segments.forEach(segment => {
        if (segment.length < 2) return;
        const first = segment[0], last = segment.at(-1);
        svg.append(createSvgElement("path", {
            d: `${line(segment)} L${last.x},${chart.height - chart.bottom} L${first.x},${chart.height - chart.bottom} Z`,
            class: "chart-area"
        }));
    });
    svg.append(createSvgElement("path", { d: path, class: "chart-line" }));

    points.forEach((point, index) => {
        if (!point) return;
        if (index % 6 === 0 || index === points.length - 1) {
            const circle = createSvgElement("circle", { cx: point.x, cy: point.y, r: 3.2, class: "chart-point" });
            const title = createSvgElement("title");
            title.textContent = `${formatHour(times[index])}: ${(displayTemperature(values[index]) + "°" + temperatureUnit)}`;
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

export function drawRainChart(times, values) {
    const svg = $("rain-chart");
    const width = setSvgLabel(svg, "Chance of rain over the next 24 hours", 100);
    const valid = values.some(Number.isFinite);
    if (!valid) return false;

    const chart = { width, height: 100, left: 32, right: 14, top: 8, bottom: 24 };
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

