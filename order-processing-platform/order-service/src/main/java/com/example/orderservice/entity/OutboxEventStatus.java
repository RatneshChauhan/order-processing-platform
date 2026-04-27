package com.example.orderservice.entity;

public enum OutboxEventStatus {
    PENDING,
    PUBLISHED,
    FAILED
}
