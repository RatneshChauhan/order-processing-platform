package com.example.orderservice.dto;

import com.example.orderservice.entity.OrderStatus;

import java.time.Instant;
import java.util.UUID;

public record OrderStatusEvent(
        UUID orderId,
        OrderStatus status,
        String customerName,
        String itemName,
        Integer quantity,
        String tenantId,
        Instant occurredAt
) {
}
