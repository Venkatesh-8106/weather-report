package com.example.weather.controller;

import com.example.weather.service.NeighbourhoodSearchService;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class PlaceSearchController {
    private final NeighbourhoodSearchService neighbourhoods;

    public PlaceSearchController(NeighbourhoodSearchService neighbourhoods) {
        this.neighbourhoods = neighbourhoods;
    }

    @GetMapping("/api/places/neighbourhood")
    public JsonNode neighbourhood(@RequestParam("name") String name) {
        return neighbourhoods.search(name);
    }
}
