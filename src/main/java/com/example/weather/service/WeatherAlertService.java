package com.example.weather.service;

import com.example.weather.exception.WeatherException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.springframework.stereotype.Service;

@Service
public class WeatherAlertService {
    public record Alert(String event, String headline, String severity, String expires, String url) {}

    private final ObjectMapper mapper;
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

    public WeatherAlertService(ObjectMapper mapper) {
        this.mapper = mapper;
    }

    public List<Alert> activeAlerts(double latitude, double longitude) {
        if (!Double.isFinite(latitude) || !Double.isFinite(longitude)
                || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
            throw new WeatherException(400, "Invalid location coordinates.");
        }
        URI uri = URI.create("https://api.weather.gov/alerts/active?point=" + latitude + "," + longitude);
        HttpRequest request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(10))
                .header("Accept", "application/geo+json")
                .header("User-Agent", "SkyCastWeatherDashboard/1.0")
                .GET().build();
        try {
            HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) throw new WeatherException(503, "Official alerts are unavailable.");
            JsonNode features = mapper.readTree(response.body()).path("features");
            if (!features.isArray()) throw new WeatherException(503, "Official alerts are unavailable.");
            List<Alert> alerts = new ArrayList<>();
            for (JsonNode feature : features) {
                JsonNode properties = feature.path("properties");
                alerts.add(new Alert(properties.path("event").asText("Weather alert"),
                        properties.path("headline").asText(""),
                        properties.path("severity").asText("Unknown"),
                        properties.path("expires").asText(""),
                        properties.path("@id").asText("")));
            }
            return alerts;
        } catch (IOException e) {
            throw new WeatherException(503, "Official alerts are unavailable.");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new WeatherException(503, "Alert request interrupted.");
        }
    }
}
