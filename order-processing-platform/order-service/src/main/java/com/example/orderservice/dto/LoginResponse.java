package com.example.orderservice.dto;

public record LoginResponse(
        String token,
        String username,
        String tenantId,
        String role
) {
}
