package com.example.weather.service;

import com.example.weather.exception.WeatherException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class NeighbourhoodSearchServiceTest {
    @SuppressWarnings("unchecked")
    @Test
    void filtersSubmittedQueriesAndCachesRepeatSearches() throws Exception {
        HttpClient client = mock(HttpClient.class);
        List<String> requests = new ArrayList<>();
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class))).thenAnswer(call -> {
            HttpRequest request = call.getArgument(0);
            requests.add(request.uri().toString());
            HttpResponse<String> response = mock(HttpResponse.class);
            when(response.statusCode()).thenReturn(200);
            when(response.body()).thenReturn("{\"features\":[{\"properties\":{\"name\":\"Gachibowli\"}}]}");
            return response;
        });
        var service = new NeighbourhoodSearchService(new ObjectMapper(), "https://example.test/api/", client,
                Clock.fixed(Instant.parse("2026-12-30T00:00:00Z"), ZoneOffset.UTC));
        JsonNode result = service.search("Gachibowli");
        assertEquals("Gachibowli", result.path("features").path(0).path("properties").path("name").asText());
        assertEquals(result, service.search("gachibowli"));
        assertEquals(1, requests.size());
        assertTrue(requests.get(0).contains("q=Gachibowli"));
        assertTrue(requests.get(0).contains("layer=locality"));
        assertFalse(requests.get(0).contains("layer=house"));
        assertEquals(429, assertThrows(WeatherException.class, () -> service.search("Kondapur")).getStatus());
        assertEquals(400, assertThrows(WeatherException.class, () -> service.search(" ")).getStatus());
        assertEquals(1, requests.size());
    }
}
