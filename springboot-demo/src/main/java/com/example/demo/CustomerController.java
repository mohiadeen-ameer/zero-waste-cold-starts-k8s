package com.example.demo;

import java.util.List;
import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class CustomerController {

    private final IndexService indexService;

    public CustomerController(IndexService indexService) {
        this.indexService = indexService;
    }

    @GetMapping("/")
    public String home() {
        return "ok";
    }

    @GetMapping("/customers/count")
    public Map<String, Object> count() {
        return Map.of("indexed", indexService.emailCount());
    }

    @GetMapping("/customers/by-region")
    public List<Customer> byRegion(@RequestParam("region") String region) {
        return indexService.byRegion(region);
    }
}
