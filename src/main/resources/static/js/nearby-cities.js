let dataset;

export function distanceKm(lat1, lon1, lat2, lon2) {
    const radians = degrees => degrees * Math.PI / 180;
    const a = Math.sin(radians(lat2 - lat1) / 2) ** 2
        + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(radians(lon2 - lon1) / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(Math.min(1, a)));
}

export function parseCities(text) {
    const countries = new Intl.DisplayNames(["en"], { type: "region" });
    return text.split(/\r?\n/).filter(line => line && !line.startsWith("#")).map(line => {
        const [, name, lat, lon, code, population] = line.split("\t");
        return { name, latitude: Number(lat), longitude: Number(lon),
            country: code ? countries.of(code) : "", population: Number(population) };
    }).filter(city => city.name && Number.isFinite(city.latitude) && Number.isFinite(city.longitude));
}

export function rankNearbyCities(cities, location) {
    const { latitude, longitude } = location;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return [];
    const distances = cities.map(city => ({ ...city,
        distanceKm: distanceKm(latitude, longitude, city.latitude, city.longitude) }));
    const name = (location.name || "").trim().toLowerCase();
    const inNamedCity = distances.some(city => city.name.toLowerCase() === name && city.distanceKm <= 25);
    return distances.filter(city => city.distanceKm > (inNamedCity ? 10 : 1) && city.distanceKm <= 300
        && !(city.name.toLowerCase() === name && city.distanceKm <= 25))
        .sort((a, b) => a.distanceKm - b.distanceKm || b.population - a.population).slice(0, 4);
}

export async function findNearbyCities(location) {
    if (!dataset) {
        dataset = fetch("/data/geonames-cities.tsv", { signal: AbortSignal.timeout(12000) })
            .then(response => {
                if (!response.ok) throw new Error("Nearby city data could not be loaded.");
                return response.text();
            }).then(parseCities).then(cities => {
                if (!cities.length) throw new Error("Nearby city data is empty.");
                return cities;
            }).catch(error => { dataset = null; throw error; });
    }
    return rankNearbyCities(await dataset, location);
}
