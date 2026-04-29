package com.example.orderservice.security;

public record AuthenticatedUser(
        String username,
        String tenantId,
        String role
) {
}
