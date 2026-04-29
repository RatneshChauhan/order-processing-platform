# Order Processing Platform

A working prototype of a microservices-based order processing platform using Java 17, Spring Boot 3, Maven, PostgreSQL, Kafka, React, Vite, WebSocket, Docker Compose, an order-service outbox, and a notification-service DLQ.

## Architecture

```mermaid
flowchart LR
    User["User"] --> UI["React + Vite UI"]
    UI -->|"POST /orders<br/>GET /orders/{id}"| OrderService["Order Service"]
    OrderService -->|"same DB transaction"| OrderDB[("Order DB<br/>orders table")]
    OrderService -->|"same DB transaction"| Outbox[("Order DB<br/>outbox_events table")]
    Publisher["Scheduled Outbox Publisher<br/>every 5 seconds"] -->|"reads PENDING events"| Outbox
    Publisher -->|"publishes order status event"| KafkaTopic["Kafka topic<br/>order-status-events"]
    KafkaTopic -->|"consume with retry"| NotificationService["Notification Service"]
    NotificationService -->|"failed after retries"| DLQ["Kafka topic<br/>order-status-events-dlq"]
    NotificationService -->|"STOMP WebSocket<br/>/topic/order-status"| UI
```

## Service Behavior

### Order Service

- Runs on `http://localhost:8080`
- `POST /orders` validates and creates an order.
- `GET /orders/{id}` returns an order by UUID.
- Persists the order and an outbox event in the same PostgreSQL transaction.
- Does not publish to Kafka from the request thread.
- A scheduled background publisher reads pending outbox events and publishes to Kafka topic `order-status-events`.
- Includes Spring Boot Actuator.

Outbox publisher configuration:

```yaml
outbox.publisher.enabled: true
outbox.publisher.fixed-delay-ms: 5000
outbox.publisher.max-retries: 3
outbox.publisher.batch-size: 20
```

### Notification Service

- Runs on `http://localhost:8081`
- Consumes Kafka topic `order-status-events`.
- Retries consumer failures with Spring Kafka error handling.
- Sends messages to `order-status-events-dlq` after retry attempts are exhausted.
- Broadcasts successful events to connected WebSocket clients on `/topic/order-status`.
- Logs consumed events, retry attempts, and DLQ movement.
- Includes Spring Boot Actuator.

Failure simulation is enabled by default. If `itemName` or `status` contains `FAIL`, the consumer throws an exception so the message can be retried and then sent to the DLQ.

### Frontend

- Runs on `http://localhost:5173`
- Creates orders through the Order Service.
- Shows the latest created order ID and status.
- Listens for WebSocket updates and displays real-time order status events.

## Reliability Design

### Producer-side Reliability: Outbox Pattern

The Order Service writes both the order row and the outbox event row in one database transaction. If the request succeeds, the event is safely stored even if Kafka is temporarily unavailable. The background publisher later retries pending events until they are published or marked failed.

Outbox status flow:

```text
PENDING -> PUBLISHED
PENDING -> FAILED after max retry attempts
```

On publish failure, the publisher increments `retryCount`, stores `lastError`, and tries again on the next scheduled run. This keeps the HTTP request fast and avoids losing events between PostgreSQL and Kafka.

### Consumer-side Reliability: DLQ

The Notification Service retries processing failures. If the same Kafka message continues to fail, Spring Kafka publishes it to `order-status-events-dlq`. The WebSocket broadcast logic stays unchanged for successful events.

The DLQ gives operators a place to inspect poison messages without blocking the consumer group forever.

### Other Resilience Concepts

- Idempotency: For production, add an `Idempotency-Key` header to `POST /orders` and store it with a unique constraint.
- Retry strategy: The outbox publisher and Kafka consumer use bounded retries; production systems should use backoff and alerting.
- Circuit breaker: Useful around calls to external services to fail fast during dependency outages.
- Outbox pattern: Used here to make database writes and event publishing reliable without a distributed transaction.

## Run Locally

Prerequisites:

- Docker and Docker Compose
- Optional for non-Docker runs: Java 17, Maven, Node.js 20+
- Optional for command-line API testing: `jq`

Start the full stack:

```bash
docker compose up --build
```

Open:

- Frontend: `http://localhost:5173`
- Order Service health: `http://localhost:8080/actuator/health`
- Notification Service health: `http://localhost:8081/actuator/health`

Stop the stack:

```bash
docker compose down
```

Remove persisted PostgreSQL data:

```bash
docker compose down -v
```

## Test Normal Flow

Login first and capture a JWT:

```bash
TOKEN=$(curl -s -X POST http://localhost:8080/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"admin123","tenantId":"tenant-a"}' | jq -r .token)
```

Create a normal order:

```bash
curl -X POST http://localhost:8080/orders \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"customerName":"Ada Lovelace","itemName":"Mechanical Keyboard","quantity":1}'
```

Expected result:

- The order is saved in PostgreSQL.
- The order is stored with tenant `tenant-a`.
- A row is created in `outbox_events` with status `PENDING`.
- Within about 5 seconds, the outbox publisher sends the event to Kafka.
- The outbox row becomes `PUBLISHED`.
- The Notification Service consumes the event.
- The UI receives and displays the WebSocket update.

## Test DLQ Flow

Create an order whose item name contains `FAIL`:

```bash
curl -X POST http://localhost:8080/orders \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"customerName":"Grace Hopper","itemName":"FAIL Keyboard","quantity":1}'
```

Expected result:

- The Order Service still saves the order and publishes the event through the outbox.
- The Notification Service receives the message and intentionally throws an exception.
- Spring Kafka retries the message.
- After retries are exhausted, the message is published to `order-status-events-dlq`.

Inspect the DLQ:

```bash
docker compose exec kafka kafka-console-consumer \
  --bootstrap-server kafka:29092 \
  --topic order-status-events-dlq \
  --from-beginning
```

You should see the failed order status event in the DLQ topic.

## Test Kafka Outage and Outbox Recovery

Start the stack, then stop Kafka briefly:

```bash
docker compose stop kafka
```

Create an order while Kafka is stopped:

```bash
curl -X POST http://localhost:8080/orders \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"customerName":"Linus Torvalds","itemName":"Laptop","quantity":1}'
```

Expected result:

- The HTTP request can still persist the order and outbox event if PostgreSQL is available.
- The outbox event remains `PENDING` or eventually becomes `FAILED` if Kafka stays unavailable past the configured retry limit.
- The request thread does not block on Kafka publish.

Restart Kafka:

```bash
docker compose start kafka
```

If the event is still `PENDING`, the scheduled outbox publisher will publish it on a later run. If it has reached `FAILED`, reset it manually for local testing or increase `OUTBOX_PUBLISHER_MAX_RETRIES`.

Check outbox rows:

```bash
docker compose exec postgres psql -U orders_user -d orders_db \
  -c "select id, order_id, status, retry_count, last_error from outbox_events order by created_at desc limit 10;"
```

## Security

This prototype includes a minimal JWT login flow for demo purposes. The frontend shows a login screen before the order screen.

Demo credentials:

```text
username: admin
password: admin123
tenantId: tenant-a or tenant-b
```

Login endpoint:

```bash
curl -X POST http://localhost:8080/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"admin123","tenantId":"tenant-a"}'
```

Security behavior:

- `tenant-a` and `tenant-b` are available in the frontend tenant dropdown.
- The JWT contains `username`, `tenantId`, and `role`.
- `POST /orders` and `GET /orders/{id}` require `Authorization: Bearer <token>`.
- The Order Service saves `tenantId` on each order.
- `GET /orders/{id}` only returns an order when the JWT tenant matches the order tenant.
- `POST /auth/login` and `/actuator/health` are public.
- Notification Service is not JWT-secured in this prototype because it consumes Kafka events, not user HTTP requests.

Production extensions:

- OAuth2/OIDC with an external identity provider
- Refresh tokens
- HTTPS/TLS everywhere
- Secrets management for JWT signing keys
- Role-based access control
- Audit logging for security-sensitive actions

## Observability

- Metrics: Spring Boot Actuator exposes health and metrics under `/actuator`.
- Logging: Services log order IDs, outbox event IDs, retry attempts, publish failures, and DLQ movement.
- Tracing: In production, add OpenTelemetry and propagate trace IDs through HTTP and Kafka headers.

## Project Structure

```text
order-processing-platform/
  order-service/
    src/main/java/com/example/orderservice/
      config/
      controller/
      dto/
      entity/
      repository/
      service/
  notification-service/
    src/main/java/com/example/notificationservice/
      config/
      consumer/
      dto/
      websocket/
  frontend/
  docker-compose.yml
  README.md
```
## How to Run
# Clone the repository
git clone https://github.com/RatneshChauhan/order-processing-platform.git

# Navigate to project directory
cd order-processing-platform/order-processing-platform

# Start all services
docker compose up --build
