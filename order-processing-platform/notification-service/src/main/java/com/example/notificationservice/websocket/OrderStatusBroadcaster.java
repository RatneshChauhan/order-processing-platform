package com.example.notificationservice.websocket;

import com.example.notificationservice.dto.OrderStatusEvent;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;

@Component
public class OrderStatusBroadcaster {

    private final SimpMessagingTemplate messagingTemplate;

    public OrderStatusBroadcaster(SimpMessagingTemplate messagingTemplate) {
        this.messagingTemplate = messagingTemplate;
    }

    public void broadcast(OrderStatusEvent event) {
        messagingTemplate.convertAndSend("/topic/order-status", event);
    }
}
