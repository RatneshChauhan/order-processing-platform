package com.example.orderservice.security;

public record JwtClaims(
        String username,
        String tenantId,
        String role
) {
}
