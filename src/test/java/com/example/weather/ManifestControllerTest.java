package com.example.weather;

import com.example.weather.controller.ManifestController;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class ManifestControllerTest {
    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(new ManifestController()).build();

    @Test
    void servesInstallableManifestWithCorrectMediaType() throws Exception {
        mvc.perform(get("/manifest.webmanifest"))
                .andExpect(status().isOk())
                .andExpect(content().contentType("application/manifest+json"))
                .andExpect(jsonPath("$.display").value("standalone"))
                .andExpect(jsonPath("$.short_name").value("SkyCast"));
    }
}
