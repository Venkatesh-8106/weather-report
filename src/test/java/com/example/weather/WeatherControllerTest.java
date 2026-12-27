package com.example.weather;

import com.example.weather.controller.WeatherController;
import com.example.weather.exception.GlobalExceptionHandler;
import com.example.weather.exception.WeatherException;
import com.example.weather.service.WeatherService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class WeatherControllerTest {
    private final WeatherService service = new WeatherService(new ObjectMapper(), "", "https://example.invalid");
    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(new WeatherController(service))
            .setControllerAdvice(new GlobalExceptionHandler()).build();

    @Test
    void reportsUnconfiguredProvider() throws Exception {
        assertFalse(service.isConfigured());
        mvc.perform(get("/api/weather/provider")).andExpect(status().isOk())
                .andExpect(jsonPath("$.openWeatherConfigured").value(false));
    }

    @Test
    void rejectsMissingAndBlankCity() throws Exception {
        mvc.perform(get("/api/weather")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/weather").param("city", " ")).andExpect(status().isBadRequest());
    }

    @Test
    void reportsMissingKeyWithoutCallingProvider() {
        WeatherException error = assertThrows(WeatherException.class, () -> service.getWeather("London"));
        assertEquals(500, error.getStatus());
    }
}
