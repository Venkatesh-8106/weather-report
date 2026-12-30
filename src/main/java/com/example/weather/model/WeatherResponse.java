package com.example.weather.model;

public record WeatherResponse(
        String city,
        String country,
        double temperature,
        Double feelsLike,
        Integer humidity,
        Double windSpeed,
        String condition,
        String description,
        String icon,
        String source,
        Integer weatherCode) {
}