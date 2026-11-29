package com.example.demo;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.springframework.stereotype.Service;

/**
 * Realistic "reference-data cache": loads the persisted dataset and builds
 * in-memory indexes (by email and by region) that the REST API serves. Building
 * these indexes on every startup is CPU-bound work representative of services
 * that warm a cache or rehydrate an index during boot.
 */
@Service
public class IndexService {

    private final CustomerRepository repository;

    private volatile Map<String, Customer> byEmail = Map.of();
    private volatile Map<String, List<Customer>> byRegion = Map.of();

    public IndexService(CustomerRepository repository) {
        this.repository = repository;
    }

    public int rebuild() {
        List<Customer> all = repository.findAll();
        Map<String, Customer> emailIndex = new HashMap<>(all.size() * 2);
        Map<String, List<Customer>> regionIndex = new HashMap<>();
        for (Customer c : all) {
            emailIndex.put(c.getEmail(), c);
            regionIndex.computeIfAbsent(c.getRegion(), k -> new ArrayList<>()).add(c);
        }
        this.byEmail = Map.copyOf(emailIndex);
        this.byRegion = Map.copyOf(regionIndex);
        return all.size();
    }

    public int emailCount() {
        return byEmail.size();
    }

    public List<Customer> byRegion(String region) {
        return byRegion.getOrDefault(region, List.of());
    }
}
