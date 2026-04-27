package com.example.notificationservice.consumer;

import com.example.notificationservice.dto.OrderStatusEvent;
import com.example.notificationservice.websocket.OrderStatusBroadcaster;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

@Component
public class OrderStatusConsumer {

    private static final Logger log = LoggerFactory.getLogger(OrderStatusConsumer.class);

    private final OrderStatusBroadcaster broadcaster;
    private final boolean simulateFailureEnabled;

    public OrderStatusConsumer(
            OrderStatusBroadcaster broadcaster,
            @Value("${app.simulation.fail-on-marker-enabled:true}") boolean simulateFailureEnabled
    ) {
        this.broadcaster = broadcaster;
        this.simulateFailureEnabled = simulateFailureEnabled;
    }

    @KafkaListener(topics = "${app.kafka.order-status-topic}", containerFactory = "kafkaListenerContainerFactory")
    public void consume(OrderStatusEvent event) {
        log.info("Consumed order status event for orderId={} status={}", event.orderId(), event.status());
        if (shouldSimulateFailure(event)) {
            log.warn("Simulating notification failure for orderId={} itemName={} status={}",
                    event.orderId(), event.itemName(), event.status());
            throw new IllegalStateException("Simulated notification failure for orderId=" + event.orderId());
        }
        broadcaster.broadcast(event);
    }

    private boolean shouldSimulateFailure(OrderStatusEvent event) {
        if (!simulateFailureEnabled) {
            return false;
        }
        return containsFail(event.itemName()) || containsFail(event.status());
    }

    private boolean containsFail(String value) {
        return value != null && value.toUpperCase().contains("FAIL");
    }
}
