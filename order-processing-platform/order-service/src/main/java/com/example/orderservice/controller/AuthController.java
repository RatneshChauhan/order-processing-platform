package com.example.orderservice.controller;

import com.example.orderservice.dto.LoginRequest;
import com.example.orderservice.dto.LoginResponse;
import com.example.orderservice.security.JwtService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.Set;

@RestController
@RequestMapping("/auth")
public class AuthController {

    private static final String DEMO_USERNAME = "admin";
    private static final String DEMO_PASSWORD = "admin123";
    private static final String DEMO_ROLE = "ADMIN";
    private static final Set<String> ALLOWED_TENANTS = Set.of("tenant-a", "tenant-b");

    private final JwtService jwtService;

    public AuthController(JwtService jwtService) {
        this.jwtService = jwtService;
    }

    @PostMapping("/login")
    @ResponseStatus(HttpStatus.OK)
    public LoginResponse login(@Valid @RequestBody LoginRequest request) {
        String username = request.getUsername().trim();
        String tenantId = request.getTenantId().trim();

        if (!DEMO_USERNAME.equals(username)
                || !DEMO_PASSWORD.equals(request.getPassword())
                || !ALLOWED_TENANTS.contains(tenantId)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid demo credentials");
        }

        return new LoginResponse(
                jwtService.generateToken(username, tenantId, DEMO_ROLE),
                username,
                tenantId,
                DEMO_ROLE
        );
    }
}
