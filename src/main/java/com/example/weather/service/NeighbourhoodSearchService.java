package com.example.weather.service;

import com.example.weather.exception.WeatherException;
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
import java.time.Clock;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

@Service
public class NeighbourhoodSearchService {
    private static final long TTL = Duration.ofHours(24).toMillis();
    private static final long MIN_REQUEST_INTERVAL = 1000;
    private final HttpClient client;
    private final ObjectMapper mapper;
    private final String baseUrl;
    private final Clock clock;
    private final Map<String, CachedResult> cache = new LinkedHashMap<>(32, .75f, true);
    private long nextRequestTime;
    private record CachedResult(JsonNode result, long expiresAt) {}

    @Autowired
    public NeighbourhoodSearchService(ObjectMapper mapper,
            @Value("${photon.base-url:https://photon.komoot.io/api/}") String baseUrl) {
        this(mapper, baseUrl, HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build(), Clock.systemUTC());
    }

    NeighbourhoodSearchService(ObjectMapper mapper, String baseUrl, HttpClient client, Clock clock) {
        this.mapper = mapper;
        this.baseUrl = baseUrl;
        this.client = client;
        this.clock = clock;
    }

    // This endpoint is used only for explicit, occasional place searches, never autocomplete.
    public synchronized JsonNode search(String name) {
        if (name == null || name.isBlank() || name.trim().length() < 2 || name.trim().length() > 120) {
            throw new WeatherException(400, "Enter a place name between 2 and 120 characters.");
        }
        String query = name.trim();
        String key = query.toLowerCase(Locale.ROOT);
        long now = clock.millis();
        CachedResult existing = cache.get(key);
        if (existing != null && existing.expiresAt() > now) return existing.result();
        cache.remove(key);
        if (now < nextRequestTime) throw new WeatherException(429, "Please wait a moment before searching another neighbourhood.");
        nextRequestTime = now + MIN_REQUEST_INTERVAL;

        String url = baseUrl + "?q=" + URLEncoder.encode(query, StandardCharsets.UTF_8)
                + "&lang=en&limit=8&layer=locality&layer=district&layer=city&layer=county&layer=state";
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(8))
                .header("User-Agent", "SkyCastWeatherDashboard/1.0 (https://github.com/Venkatesh-8106/weather-report)")
                .header("Accept", "application/json")
                .GET().build();
        try {
            HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() == 429) throw new WeatherException(429, "Neighbourhood provider is busy. Please try again later.");
            if (response.statusCode() != 200) throw new WeatherException(502, "Neighbourhood provider is unavailable.");
            JsonNode data = mapper.readTree(response.body());
            if (data == null || !data.path("features").isArray()) {
                throw new WeatherException(502, "Neighbourhood provider returned an invalid response.");
            }
            cache.put(key, new CachedResult(data, clock.millis() + TTL));
            while (cache.size() > 256) cache.remove(cache.keySet().iterator().next());
            return data;
        } catch (HttpTimeoutException e) {
            throw new WeatherException(504, "Neighbourhood search timed out.");
        } catch (IOException e) {
            throw new WeatherException(503, "Neighbourhood provider could not be reached.");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new WeatherException(503, "Neighbourhood search was interrupted.");
        }
    }
}
