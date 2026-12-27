package com.example.weather.controller;

import com.example.weather.service.WeatherAlertService;
import com.example.weather.service.IndiaWeatherAlertService;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class WeatherAlertController {
    private final WeatherAlertService alerts;
    private final IndiaWeatherAlertService indiaAlerts;

    public WeatherAlertController(WeatherAlertService alerts, IndiaWeatherAlertService indiaAlerts) {
        this.alerts = alerts;
        this.indiaAlerts = indiaAlerts;
    }

    @GetMapping("/api/weather/alerts")
    public List<WeatherAlertService.Alert> activeAlerts(@RequestParam double latitude, @RequestParam double longitude) {
        return alerts.activeAlerts(latitude, longitude);
    }

    @GetMapping("/api/weather/alerts/india")
    public List<WeatherAlertService.Alert> indiaAlerts(@RequestParam List<String> area) {
        return indiaAlerts.activeAlerts(area);
    }
}
