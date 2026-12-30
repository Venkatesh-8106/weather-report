package com.example.weather.service;

import com.example.weather.exception.WeatherException;
import com.example.weather.model.WeatherResponse;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class WeatherServiceTest {
    private static final String GEOCODE = "https://test.invalid/geocode";
    private static final String FORECAST = "https://test.invalid/forecast";
    private static final String OPEN_WEATHER = "https://test.invalid/weather";
    private static final String LOCATION = """
            {"results":[{"name":"Mumbai","country_code":"IN","latitude":19.07,"longitude":72.87}]}
            """;
    private static final String READING = """
            {"current":{"temperature_2m":29,"apparent_temperature":null,"relative_humidity_2m":67,
            "wind_speed_10m":12,"weather_code":61,"is_day":1}}
            """;

    private final HttpClient client = mock(HttpClient.class);
    private final List<String> requests = new ArrayList<>();

    @SuppressWarnings("unchecked")
    private void provider(String geocode, String forecast, int weatherStatus, String weatherBody) throws Exception {
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class))).thenAnswer(call -> {
            HttpRequest request = call.getArgument(0);
            String uri = request.uri().toString();
            requests.add(uri);
            HttpResponse<String> response = mock(HttpResponse.class);
            boolean weather = uri.startsWith(OPEN_WEATHER);
            when(response.statusCode()).thenReturn(weather ? weatherStatus : 200);
            when(response.body()).thenReturn(weather ? weatherBody : uri.startsWith(GEOCODE) ? geocode : forecast);
            return response;
        });
    }

    private WeatherService service(String key) {
        return new WeatherService(new ObjectMapper(), key, OPEN_WEATHER, client, GEOCODE, FORECAST);
    }

    @Test
    void cityWorksWithoutApiKeyAndCachesReading() throws Exception {
        provider(LOCATION, READING, 401, "{}");
        WeatherService service = service("");
        WeatherResponse result = service.getWeather("Mumbai");
        assertEquals("Open-Meteo", result.source());
        assertEquals("Mumbai", result.city());
        assertEquals("IN", result.country());
        assertEquals(29.0, result.temperature());
        assertEquals(12.0, result.windSpeed());
        assertNull(result.feelsLike());
        assertEquals(61, result.weatherCode());
        assertEquals(result, service.getWeather("mumbai"));
        assertEquals(2, requests.size());
        assertTrue(requests.get(1).contains("latitude=19.07&longitude=72.87"));
    }

    @Test
    void coordinatesUseSameLocationEvenWhenPreferredProviderFails() throws Exception {
        provider(LOCATION, READING, 401, "{}");
        WeatherResponse result = service("test").getWeather("Mumbai", 19.07, 72.87, "IN");
        assertEquals("Open-Meteo", result.source());
        assertEquals(2, requests.size());
        assertTrue(requests.get(0).contains("lat=19.07&lon=72.87"));
        assertTrue(requests.get(1).contains("latitude=19.07&longitude=72.87"));
    }

    @Test
    void optionalMeasurementsAreNeverInvented() throws Exception {
        provider(LOCATION, READING, 200, """
                {"name":"Mumbai","sys":{"country":"IN"},"main":{"temp":28},
                 "weather":[{"main":"Clear","description":"clear sky","icon":"01d"}]}
                """);
        WeatherResponse result = service("test").getWeather("Mumbai", 19.07, 72.87, "IN");
        assertEquals("OpenWeatherMap", result.source());
        assertNull(result.feelsLike());
        assertNull(result.humidity());
        assertNull(result.windSpeed());
        assertEquals(1, requests.size());
    }

    @Test
    void rejectsMissingTemperatureRatherThanReturningZero() throws Exception {
        provider(LOCATION, "{\"current\":{\"temperature_2m\":null}}", 401, "{}");
        WeatherException error = assertThrows(WeatherException.class, () -> service("").getWeather("Mumbai"));
        assertEquals(502, error.getStatus());
    }

    @Test
    void unknownCityReturns404() throws Exception {
        provider("{}", READING, 401, "{}");
        WeatherException error = assertThrows(WeatherException.class, () -> service("").getWeather("unknown"));
        assertEquals(404, error.getStatus());
        assertEquals(1, requests.size());
    }
}