package com.example.orderservice.service;

import com.example.orderservice.dto.CreateOrderRequest;
import com.example.orderservice.dto.OrderResponse;
import com.example.orderservice.dto.OrderStatusEvent;
import com.example.orderservice.entity.Order;
import com.example.orderservice.entity.OrderStatus;
import com.example.orderservice.entity.OutboxEvent;
import com.example.orderservice.entity.OutboxEventStatus;
import com.example.orderservice.repository.OrderRepository;
import com.example.orderservice.repository.OutboxEventRepository;
import com.example.orderservice.security.AuthenticatedUser;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.UUID;

@Service
public class OrderService {

    private final OrderRepository orderRepository;
    private final OutboxEventRepository outboxEventRepository;
    private final ObjectMapper objectMapper;
    private final String orderStatusTopic;

    public OrderService(
            OrderRepository orderRepository,
            OutboxEventRepository outboxEventRepository,
            ObjectMapper objectMapper,
            @Value("${app.kafka.order-status-topic}") String orderStatusTopic
    ) {
        this.orderRepository = orderRepository;
        this.outboxEventRepository = outboxEventRepository;
        this.objectMapper = objectMapper;
        this.orderStatusTopic = orderStatusTopic;
    }

    @Transactional
    public OrderResponse createOrder(CreateOrderRequest request) {
        Order order = new Order();
        order.setCustomerName(request.getCustomerName().trim());
        order.setItemName(request.getItemName().trim());
        order.setQuantity(request.getQuantity());
        order.setTenantId(currentTenantId());
        order.setStatus(OrderStatus.CREATED);

        Order savedOrder = orderRepository.save(order);
        saveOutboxEvent(savedOrder);

        return OrderResponse.from(savedOrder);
    }

    @Transactional(readOnly = true)
    public OrderResponse getOrder(UUID id) {
        return orderRepository.findByIdAndTenantId(id, currentTenantId())
                .map(OrderResponse::from)
                .orElseThrow(() -> new OrderNotFoundException(id));
    }

    private void saveOutboxEvent(Order order) {
        OrderStatusEvent event = new OrderStatusEvent(
                order.getId(),
                order.getStatus(),
                order.getCustomerName(),
                order.getItemName(),
                order.getQuantity(),
                order.getTenantId(),
                Instant.now()
        );

        try {
            OutboxEvent outboxEvent = new OutboxEvent();
            outboxEvent.setOrderId(order.getId());
            outboxEvent.setTopic(orderStatusTopic);
            outboxEvent.setEventKey(order.getId().toString());
            outboxEvent.setPayload(objectMapper.writeValueAsString(event));
            outboxEvent.setStatus(OutboxEventStatus.PENDING);
            outboxEventRepository.save(outboxEvent);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Failed to serialize order status event", ex);
        }
    }

    private String currentTenantId() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.getPrincipal() instanceof AuthenticatedUser user) {
            return user.tenantId();
        }
        throw new IllegalStateException("Authenticated tenant is missing");
    }
}
