package com.example.orderservice.service;

import com.example.orderservice.dto.OrderStatusEvent;
import com.example.orderservice.entity.OutboxEvent;
import com.example.orderservice.entity.OutboxEventStatus;
import com.example.orderservice.repository.OutboxEventRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.concurrent.TimeUnit;

@Component
public class OutboxPublisher {

    private static final Logger log = LoggerFactory.getLogger(OutboxPublisher.class);

    private final OutboxEventRepository outboxEventRepository;
    private final KafkaTemplate<String, OrderStatusEvent> kafkaTemplate;
    private final ObjectMapper objectMapper;
    private final boolean enabled;
    private final int maxRetries;
    private final int batchSize;

    public OutboxPublisher(
            OutboxEventRepository outboxEventRepository,
            KafkaTemplate<String, OrderStatusEvent> kafkaTemplate,
            ObjectMapper objectMapper,
            @Value("${outbox.publisher.enabled:true}") boolean enabled,
            @Value("${outbox.publisher.max-retries:3}") int maxRetries,
            @Value("${outbox.publisher.batch-size:20}") int batchSize
    ) {
        this.outboxEventRepository = outboxEventRepository;
        this.kafkaTemplate = kafkaTemplate;
        this.objectMapper = objectMapper;
        this.enabled = enabled;
        this.maxRetries = maxRetries;
        this.batchSize = batchSize;
    }

    /**
     * Scheduled background job.
     * Runs every configured interval (default 5 sec) independent of request flow.
     * Polls outbox table for PENDING events and attempts Kafka publish.
     */
    @Scheduled(fixedDelayString = "${outbox.publisher.fixed-delay-ms:5000}")
    @Transactional
    public void publishPendingEvents() {

        if (!enabled) {
            log.debug("Outbox publisher disabled. Skipping execution.");
            return;
        }

        // Fetch batch of eligible events
        List<OutboxEvent> events =
                outboxEventRepository.findByStatusAndRetryCountLessThanOrderByCreatedAtAsc(
                        OutboxEventStatus.PENDING,
                        maxRetries,
                        PageRequest.of(0, batchSize)
                );

        if (events.isEmpty()) {
            log.debug("No pending outbox events found.");
            return;
        }

        log.info("Processing {} outbox events", events.size());

        for (OutboxEvent event : events) {
            publish(event);
        }
    }

    /**
     * Publishes a single outbox event to Kafka.
     * Handles success, retry, and failure marking.
     */
    private void publish(OutboxEvent event) {

        try {
            // Convert stored JSON payload into event object
            OrderStatusEvent payload =
                    objectMapper.readValue(event.getPayload(), OrderStatusEvent.class);

            log.info("Publishing event eventId={} orderId={}",
                    event.getId(), event.getOrderId());

            // Send to Kafka (blocking for ack)
            kafkaTemplate.send(event.getTopic(), event.getEventKey(), payload)
                    .get(10, TimeUnit.SECONDS);

            // Success → mark PUBLISHED
            event.setStatus(OutboxEventStatus.PUBLISHED);
            event.setPublishedAt(Instant.now());
            event.setLastError(null);

            outboxEventRepository.save(event);

            log.info("Successfully published event eventId={} orderId={}",
                    event.getId(), event.getOrderId());

        } catch (Exception ex) {

            int nextRetryCount = event.getRetryCount() + 1;

            event.setRetryCount(nextRetryCount);
            event.setLastError(trimError(ex));

            if (nextRetryCount >= maxRetries) {
                // Exhausted retries → mark FAILED (not lost, can be retried manually)
                event.setStatus(OutboxEventStatus.FAILED);

                log.error("Event permanently failed eventId={} orderId={} retries={}",
                        event.getId(), event.getOrderId(), nextRetryCount, ex);

            } else {
                // Will retry in next scheduler cycle
                log.warn("Event publish failed eventId={} orderId={} retry={}",
                        event.getId(), event.getOrderId(), nextRetryCount, ex);
            }

            outboxEventRepository.save(event);
        }
    }

    private String trimError(Exception ex) {
        String message = ex.getMessage();
        if (message == null || message.isBlank()) {
            message = ex.getClass().getSimpleName();
        }
        return message.length() > 1000 ? message.substring(0, 1000) : message;
    }
}