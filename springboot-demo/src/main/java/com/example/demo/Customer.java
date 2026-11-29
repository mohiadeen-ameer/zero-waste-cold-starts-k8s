package com.example.demo;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;

@Entity
public class Customer {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String name;

    @Column(nullable = false, unique = true)
    private String email;

    private String region;
    private String tier;
    private long createdAt;

    protected Customer() {
    }

    public Customer(String name, String email, String region, String tier, long createdAt) {
        this.name = name;
        this.email = email;
        this.region = region;
        this.tier = tier;
        this.createdAt = createdAt;
    }

    public Long getId() { return id; }
    public String getName() { return name; }
    public String getEmail() { return email; }
    public String getRegion() { return region; }
    public String getTier() { return tier; }
    public long getCreatedAt() { return createdAt; }
}
