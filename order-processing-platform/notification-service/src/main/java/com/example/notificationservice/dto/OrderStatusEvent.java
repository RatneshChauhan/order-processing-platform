package com.example.notificationservice.dto;

import java.time.Instant;
import java.util.UUID;

public record OrderStatusEvent(
        UUID orderId,
        String status,
        String customerName,
        String itemName,
        Integer quantity,
        String tenantId,
        Instant occurredAt
) {
}
