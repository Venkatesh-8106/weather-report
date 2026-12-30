export function deviceAccuracy(location) {
    return location?.positionSource === "device" && Number.isFinite(location.accuracyMeters)
        && location.accuracyMeters > 0 ? location.accuracyMeters : null;
}

export function accuracyLabel(location) {
    const accuracy = deviceAccuracy(location);
    if (accuracy === null) return "accuracy unavailable";
    return accuracy >= 1000 ? `±${(accuracy / 1000).toFixed(1)} km` : `±${Math.max(1, Math.round(accuracy))} m`;
}

export function focusWeatherMap(map, leaflet, location, reducedMotion = false) {
    if (!map || !Number.isFinite(location?.latitude) || !Number.isFinite(location?.longitude)) return;
    const target = [location.latitude, location.longitude];
    const accuracy = deviceAccuracy(location);
    let zoom = location.positionSource === "device" ? 13 : 11;
    if (accuracy !== null) {
        const bounds = leaflet.latLng(target).toBounds(2 * accuracy);
        const fitZoom = map.getBoundsZoom(bounds, false, leaflet.point(50, 50));
        if (!Number.isNaN(fitZoom)) zoom = Math.max(2, Math.min(17, fitZoom));
    }

    map.stop();
    map.invalidateSize({ pan: false, animate: false });
    if (reducedMotion || typeof map.flyTo !== "function") {
        map.setView(target, zoom, { animate: false });
    } else {
        map.flyTo(target, zoom, { duration: 1.4 });
    }
}
