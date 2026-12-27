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
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

@Service
public class WeatherService {
    private final HttpClient client = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .build();
    private final ObjectMapper mapper;
    private final String apiKey;
    private final String baseUrl;
    private final Map<String, CachedWeather> cache = new LinkedHashMap<>(32, .75f, true);
    private static final long CACHE_MILLIS = Duration.ofMinutes(5).toMillis();
    private record CachedWeather(WeatherResponse weather, long expiresAt) {}

    public WeatherService(ObjectMapper mapper,
                          @Value("${openweather.api-key}") String apiKey,
                          @Value("${openweather.base-url}") String baseUrl) {
        this.mapper = mapper;
        this.apiKey = apiKey.trim();
        this.baseUrl = baseUrl;
    }

    public WeatherResponse getWeather(String city) {
        if (city == null || city.isBlank()) {
            throw new WeatherException(400, "Please enter a city name.");
        }
        if (apiKey.isEmpty()) {
            throw new WeatherException(500, "The server has no OpenWeatherMap API key configured.");
        }
        String cacheKey = city.trim().toLowerCase(java.util.Locale.ROOT);
        synchronized (cache) {
            CachedWeather entry = cache.get(cacheKey);
            if (entry != null && entry.expiresAt() > System.currentTimeMillis()) return entry.weather();
            cache.remove(cacheKey);
        }
        HttpResponse<String> response = send(city.trim());
        switch (response.statusCode()) {
            case 200 -> {
                WeatherResponse weather = parse(response.body());
                synchronized (cache) {
                    cache.put(cacheKey, new CachedWeather(weather, System.currentTimeMillis() + CACHE_MILLIS));
                    while (cache.size() > 256) cache.remove(cache.keySet().iterator().next());
                }
                return weather;
            }
            case 404 -> throw new WeatherException(404, "City not found. Check the spelling and try again.");
            case 401 -> throw new WeatherException(502, "OpenWeatherMap rejected the API key. It may be wrong or not active yet.");
            case 429 -> throw new WeatherException(429, "Too many requests. Please try again in a minute.");
            default -> throw new WeatherException(502, "The weather service is having problems. Please try again later.");
        }
    }

    public boolean isConfigured() {
        return !apiKey.isBlank();
    }

    private HttpResponse<String> send(String city) {
        URI uri = URI.create(baseUrl
                + "?q=" + URLEncoder.encode(city, StandardCharsets.UTF_8)
                + "&units=metric&appid=" + URLEncoder.encode(apiKey, StandardCharsets.UTF_8));
        HttpRequest request = HttpRequest.newBuilder(uri)
                .timeout(Duration.ofSeconds(8))
                .GET()
                .build();
        try {
            return client.send(request, HttpResponse.BodyHandlers.ofString());
        } catch (HttpTimeoutException e) {
            throw new WeatherException(504, "The weather service took too long to respond. Please try again.");
        } catch (IOException e) {
            throw new WeatherException(503, "Network error: the server could not reach OpenWeatherMap.");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new WeatherException(503, "The request was interrupted. Please try again.");
        }
    }

    private WeatherResponse parse(String json) {
        try {
            JsonNode root = mapper.readTree(json);
            JsonNode main = root.path("main");
            JsonNode weather = root.path("weather").path(0);
            if (!main.path("temp").isNumber() || weather.isMissingNode()) {
                throw new WeatherException(502, "The weather service returned incomplete data.");
            }
            return new WeatherResponse(
                    root.path("name").asText(),
                    root.path("sys").path("country").asText(),
                    main.path("temp").asDouble(),
                    main.path("feels_like").asDouble(),
                    main.path("humidity").asInt(),
                    root.path("wind").path("speed").asDouble() * 3.6, // m/s -> km/h
                    weather.path("main").asText(),
                    weather.path("description").asText(),
                    weather.path("icon").asText());
        } catch (IOException e) {
            throw new WeatherException(502, "The weather service returned an unreadable response.");
        }
    }
}
