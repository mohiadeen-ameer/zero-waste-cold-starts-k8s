package com.example.demo;

import java.util.ArrayList;
import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.stereotype.Component;

/**
 * Realistic startup initialization: loads a reference dataset into the database
 * (the equivalent of a migration + seed step) and then warms the in-memory index.
 * This runs before the readiness state flips to ACCEPTING_TRAFFIC, so time-to-ready
 * includes the full boot.
 */
@Component
public class DataSeeder implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(DataSeeder.class);

    private final CustomerRepository repository;
    private final IndexService indexService;

    @Value("${demo.seed.customers:50000}")
    private int customerCount;

    public DataSeeder(CustomerRepository repository, IndexService indexService) {
        this.repository = repository;
        this.indexService = indexService;
    }

    @Override
    public void run(String... args) {
        long t0 = System.currentTimeMillis();
        int cpus = Runtime.getRuntime().availableProcessors();
        log.info("seed start: customers={} availableProcessors={}", customerCount, cpus);

        String[] regions = {"us-east", "us-west", "eu-west", "ap-south"};
        String[] tiers = {"free", "pro", "enterprise"};

        List<Customer> batch = new ArrayList<>(1000);
        for (int i = 0; i < customerCount; i++) {
            batch.add(new Customer(
                    "Customer " + i,
                    "user" + i + "@example.com",
                    regions[i % regions.length],
                    tiers[i % tiers.length],
                    System.currentTimeMillis()));
            if (batch.size() >= 1000) {
                repository.saveAll(batch);
                batch.clear();
            }
        }
        if (!batch.isEmpty()) {
            repository.saveAll(batch);
        }
        log.info("seed done: {} rows in {} ms", customerCount, System.currentTimeMillis() - t0);

        int indexed = indexService.rebuild();
        log.info("boot complete: {} indexed; total {} ms", indexed, System.currentTimeMillis() - t0);
    }
}
