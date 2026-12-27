package com.example.weather;

import com.example.weather.exception.WeatherException;
import com.example.weather.service.WeatherAlertService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class WeatherAlertServiceTest {
    @Test
    void rejectsInvalidCoordinatesBeforeRequestingAlerts() {
        WeatherAlertService service = new WeatherAlertService(new ObjectMapper());
        WeatherException error = assertThrows(WeatherException.class, () -> service.activeAlerts(91, 0));
        assertEquals(400, error.getStatus());
        assertThrows(WeatherException.class, () -> service.activeAlerts(Double.NaN, 0));
    }
}
