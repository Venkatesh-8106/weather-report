package com.example.weather.service;

import com.example.weather.exception.WeatherException;
import com.example.weather.model.WeatherResponse;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

@Service
public class WeatherService {
    private final HttpClient client;
    private final ObjectMapper mapper;
    private final String apiKey;
    private final String baseUrl;
    private final String geocodingUrl;
    private final String forecastUrl;
    private final Map<String, CachedWeather> cache = new LinkedHashMap<>(32, .75f, true);
    private static final long CACHE_MILLIS = Duration.ofMinutes(5).toMillis();
    private record CachedWeather(WeatherResponse weather, long expiresAt) {}
    private record Location(String name, String country, double latitude, double longitude) {}

    @Autowired
    public WeatherService(ObjectMapper mapper,
                          @Value("${openweather.api-key}") String apiKey,
                          @Value("${openweather.base-url}") String baseUrl) {
        this(mapper, apiKey, baseUrl, HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5)).build(),
                "https://geocoding-api.open-meteo.com/v1/search",
                "https://api.open-meteo.com/v1/forecast");
    }

    WeatherService(ObjectMapper mapper, String apiKey, String baseUrl, HttpClient client,
                   String geocodingUrl, String forecastUrl) {
        this.mapper = mapper;
        this.apiKey = apiKey.trim();
        this.baseUrl = baseUrl;
        this.client = client;
        this.geocodingUrl = geocodingUrl;
        this.forecastUrl = forecastUrl;
    }

    public WeatherResponse getWeather(String city) {
        return getWeather(city, null, null, null);
    }

    public WeatherResponse getWeather(String city, Double latitude, Double longitude, String country) {
        if (city == null || city.isBlank()) {
            throw new WeatherException(400, "Please enter a city name.");
        }
        boolean coordinates = latitude != null || longitude != null;
        if (coordinates && (latitude == null || longitude == null
                || !Double.isFinite(latitude) || !Double.isFinite(longitude)
                || Math.abs(latitude) > 90 || Math.abs(longitude) > 180)) {
            throw new WeatherException(400, "Please provide valid latitude and longitude.");
        }
        String name = city.trim();
        String countryName = country == null ? "" : country.trim();
        String cacheKey = name.toLowerCase(Locale.ROOT) + "|" + countryName + "|" + latitude + "|" + longitude;
        synchronized (cache) {
            CachedWeather entry = cache.get(cacheKey);
            if (entry != null && entry.expiresAt() > System.currentTimeMillis()) return entry.weather();
            cache.remove(cacheKey);
        }

        Location location = coordinates ? new Location(name, countryName, latitude, longitude) : null;
        WeatherResponse weather = null;
        if (isConfigured()) {
            try {
                String query = location == null ? "q=" + encode(name) : coordinateQuery(location);
                weather = parseOpenWeather(getJson(baseUrl + "?" + query
                        + "&units=metric&appid=" + encode(apiKey), "OpenWeatherMap"));
            } catch (WeatherException error) {
                if (Thread.currentThread().isInterrupted()) throw error;
                // A missing/expired key, provider outage or invalid reading should not prevent fallback.
            }
        }
        if (weather == null) {
            if (location == null) location = geocode(name);
            weather = fetchOpenMeteo(location);
        }
        synchronized (cache) {
            cache.put(cacheKey, new CachedWeather(weather, System.currentTimeMillis() + CACHE_MILLIS));
            while (cache.size() > 256) cache.remove(cache.keySet().iterator().next());
        }
        return weather;
    }

    public boolean isConfigured() {
        return !apiKey.isBlank();
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    private static String coordinateQuery(Location location) {
        return "lat=" + location.latitude() + "&lon=" + location.longitude();
    }

    private JsonNode getJson(String url, String provider) {
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(8)).GET().build();
        try {
            HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
            switch (response.statusCode()) {
                case 200 -> {
                    JsonNode data = mapper.readTree(response.body());
                    if (data == null || !data.isObject()) throw new WeatherException(502, provider + " returned incomplete data.");
                    return data;
                }
                case 404 -> throw new WeatherException(404, "City not found. Check the spelling and try again.");
                case 429 -> throw new WeatherException(429, "Too many requests. Please try again in a minute.");
                default -> throw new WeatherException(502, provider + " is unavailable. Please try again later.");
            }
        } catch (HttpTimeoutException e) {
            throw new WeatherException(504, provider + " took too long to respond. Please try again.");
        } catch (IOException e) {
            throw new WeatherException(503, provider + " could not be reached or returned an unreadable response.");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new WeatherException(503, "The request was interrupted. Please try again.");
        }
    }

    private Location geocode(String city) {
        JsonNode place = getJson(geocodingUrl + "?name=" + encode(city)
                + "&count=1&language=en&format=json", "City search").path("results").path(0);
        if (place.isMissingNode()) throw new WeatherException(404, "City not found. Check the spelling and try again.");
        if (!place.path("latitude").isNumber() || !place.path("longitude").isNumber()) {
            throw new WeatherException(502, "City search returned incomplete coordinates.");
        }
        return new Location(place.path("name").asText(city), place.path("country_code").asText(),
                place.path("latitude").asDouble(), place.path("longitude").asDouble());
    }

    private WeatherResponse fetchOpenMeteo(Location place) {
        JsonNode current = getJson(forecastUrl + "?latitude=" + place.latitude()
                + "&longitude=" + place.longitude()
                + "&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day"
                + "&timezone=auto", "Open-Meteo").path("current");
        Double temp = number(current, "temperature_2m");
        if (temp == null) throw new WeatherException(502, "Open-Meteo returned no current temperature.");
        Integer code = integer(current, "weather_code");
        String condition = condition(code);
        String icon = icon(condition) + (current.path("is_day").asInt(1) == 0 ? "n" : "d");
        return new WeatherResponse(place.name(), place.country(), temp, number(current, "apparent_temperature"),
                integer(current, "relative_humidity_2m"), number(current, "wind_speed_10m"),
                condition, condition, icon, "Open-Meteo", code);
    }

    private WeatherResponse parseOpenWeather(JsonNode root) {
        JsonNode main = root.path("main");
        JsonNode weather = root.path("weather").path(0);
        Double temp = number(main, "temp");
        if (temp == null || !weather.path("main").isTextual()) {
            throw new WeatherException(502, "OpenWeatherMap returned incomplete data.");
        }
        Double wind = number(root.path("wind"), "speed");
        return new WeatherResponse(root.path("name").asText(), root.path("sys").path("country").asText(),
                temp, number(main, "feels_like"), integer(main, "humidity"), wind == null ? null : wind * 3.6,
                weather.path("main").asText(), weather.path("description").asText(),
                weather.path("icon").asText(), "OpenWeatherMap", null);
    }

    private static Double number(JsonNode root, String key) {
        JsonNode value = root.path(key);
        return value.isNumber() && Double.isFinite(value.asDouble()) ? value.asDouble() : null;
    }

    private static Integer integer(JsonNode root, String key) {
        JsonNode value = root.path(key);
        return value.isIntegralNumber() && value.canConvertToInt() ? value.asInt() : null;
    }

    private static String condition(Integer code) {
        if (code == null) return "Conditions unavailable";
        return switch (code) {
            case 0 -> "Clear";
            case 1, 2, 3 -> "Clouds";
            case 45, 48 -> "Fog";
            case 51, 53, 55, 56, 57 -> "Drizzle";
            case 61, 63, 65, 66, 67, 80, 81, 82 -> "Rain";
            case 71, 73, 75, 77, 85, 86 -> "Snow";
            case 95, 96, 99 -> "Thunderstorm";
            default -> "Conditions unavailable";
        };
    }

    private static String icon(String condition) {
        return switch (condition) {
            case "Clear" -> "01";
            case "Clouds" -> "03";
            case "Drizzle" -> "09";
            case "Rain" -> "10";
            case "Snow" -> "13";
            case "Thunderstorm" -> "11";
            case "Fog" -> "50";
            default -> "03";
        };
    }
}