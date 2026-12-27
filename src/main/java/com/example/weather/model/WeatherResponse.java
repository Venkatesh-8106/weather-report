package com.example.weather.model;

public record WeatherResponse(
        String city,
        String country,
        double temperature,
        double feelsLike,
        int humidity,
        double windSpeed,
        String condition,
        String description,
        String icon) {
}
