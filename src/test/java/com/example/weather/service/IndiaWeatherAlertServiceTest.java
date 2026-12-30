package com.example.weather.service;

import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class IndiaWeatherAlertServiceTest {
    private final String cap = """
            <cap:alert xmlns:cap="urn:oasis:names:tc:emergency:cap:1.2">
              <cap:status>Actual</cap:status><cap:msgType>Update</cap:msgType><cap:scope>Public</cap:scope>
              <cap:info><cap:language>en-IN</cap:language><cap:category>Met</cap:category>
                <cap:event>Heavy Rain</cap:event><cap:severity>Moderate</cap:severity>
                <cap:effective>2026-12-28T00:00:00+05:30</cap:effective>
                <cap:expires>2026-12-29T00:00:00+05:30</cap:expires>
                <cap:headline>Heavy rain in Pune and Mumbai.</cap:headline>
              </cap:info>
            </cap:alert>
            """;
    private final Instant now = Instant.parse("2026-12-28T00:00:00Z");

    @Test
    void matchesOnlyActivePublicWeatherWarningsByAreaName() throws Exception {
        var alert = IndiaWeatherAlertService.parse(cap, "https://example.test", List.of("Pune"), now);
        assertNotNull(alert);
        assertEquals("Heavy Rain", alert.event());
        assertNull(IndiaWeatherAlertService.parse(cap, "", List.of("Pune"), Instant.parse("2026-12-29T00:00:00Z")));
        assertNull(IndiaWeatherAlertService.parse(cap, "", List.of("Pune"), Instant.parse("2026-12-27T00:00:00Z")));
        assertNull(IndiaWeatherAlertService.parse(cap.replace("Actual", "Test"), "", List.of("Pune"), now));
        assertNull(IndiaWeatherAlertService.parse(cap.replace("Update", "Cancel"), "", List.of("Pune"), now));
        assertNull(IndiaWeatherAlertService.parse(cap, "", List.of("Pun"), now));
    }

    @Test
    void matchesWholeAreaNamesIgnoringPunctuation() {
        assertTrue(IndiaWeatherAlertService.matches("Rain over Khairthal-Tijara", List.of("Khairthal Tijara")));
        assertFalse(IndiaWeatherAlertService.matches("Rain over Pune", List.of("Pun")));
        assertTrue(IndiaWeatherAlertService.matches("Rain over Kakinada", List.of("Kākināda")));
    }
}
