# ShopFlow

An event-driven e-commerce backend: three NestJS services (Order, Inventory, Payment) that talk to each other only through Apache Kafka, and complete each order with a choreographed Saga. The full design and build plan is in [docs/plan.md](docs/plan.md).

- **No lost events:** each service writes its events to an outbox table in the same transaction as its change; a relay sends them to Kafka with an idempotent producer.
- **No double processing:** every handler records the event in `processed_events` in its own transaction, so a redelivered event changes nothing.
- **No overselling:** stock is reserved with one conditional `UPDATE` per item, in a savepoint, with rows locked in a fixed order. A test fires 20 orders at the last 10 units at the same moment and sells exactly 10.
- **Failures handled:** retry topics with backoff, a dead-letter topic per service, a replay command, and a guard against late events for cancelled orders.
- **Heavy work off the event loop:** CSV import and invoice PDFs run on worker-thread pools (Piscina), with the measured effect on API latency below.
- **Tested at every level:** 1,200 unit tests (99% line coverage, gated), integration tests on real Postgres and Kafka (Testcontainers), and the five Saga scenarios end to end against the built services.
- **Usable by AI apps:** an MCP server lets Claude Code search products, place and cancel orders, and restock the shop ([docs/mcp-server.md](docs/mcp-server.md)). The customer comes from a signed token, never from the AI.
- **Shipped with GitOps:** one multi-stage Dockerfile, GitHub Actions building amd64 and arm64 images, Helm charts with probes and migration Jobs, and Argo CD deploying to a kind cluster running Strimzi Kafka.

## Architecture

```mermaid
flowchart LR
    client([Client]) -->|REST| order[Order Service]
    client -->|REST| inventory[Inventory Service]
    client -->|REST| payment[Payment Service]

    order --- orders_db[(orders_db)]
    inventory --- inventory_db[(inventory_db)]
    payment --- payment_db[(payment_db)]

    subgraph kafka[Kafka]
        orders_t[[orders.events]]
        inventory_t[[inventory.events]]
        payments_t[[payments.events]]
        products_t[[products.events]]
    end

    order -->|outbox| orders_t
    inventory -->|outbox| inventory_t
    inventory -->|outbox| products_t
    payment -->|outbox| payments_t

    orders_t --> inventory
    orders_t --> payment
    inventory_t --> order
    payments_t --> order
    products_t --> order
```

Each service owns its database and never calls another service: everything between them is an event. Each also has a `<service>.retry` and a `<service>.dlt` topic for messages it could not handle.

## The order Saga

```mermaid
sequenceDiagram
    autonumber
    actor Customer
    participant O as Order Service
    participant I as Inventory Service
    participant P as Payment Service

    Customer->>O: POST /api/v1/orders
    O-->>Customer: 201 PENDING
    O->>I: OrderCreated
    I->>I: reserve every item, or none
    I->>O: StockReserved
    O->>O: AWAITING_PAYMENT
    O->>P: OrderPaymentRequested
    P->>P: charge by WALLET, CARD or UPI
    P->>O: PaymentCompleted
    O->>O: CONFIRMED
    O->>I: OrderConfirmed
    I->>I: reserved stock is sold
```

When a step fails, the services undo what came before:

| What happens                       | Order ends as                    | Undone by                                                                 |
| ---------------------------------- | -------------------------------- | ------------------------------------------------------------------------- |
| Not enough stock                   | `FAILED`                         | Nothing to undo: no item was reserved                                     |
| Payment declined                   | `CANCELLED` (`PAYMENT_FAILED`)   | `OrderCancelled`: inventory releases the reserved stock (`StockReleased`) |
| Customer cancels before paying     | `CANCELLED` (`CUSTOMER_REQUEST`) | `OrderCancelled`: stock released, and payment never charges the order     |
| Customer cancels a confirmed order | `CANCELLED`, then `REFUNDED`     | `OrderCancelled`: sold stock returns, payment refunds (`PaymentRefunded`) |

## Event catalog

Every event has the same envelope (`eventId`, `eventType`, `eventVersion`, `occurredAt`, `aggregateId`, `correlationId`, `causationId`, `producer`, `payload`) and is defined once, in [libs/contracts](libs/contracts/src/event-definitions.ts). Events of one order share its ID as their Kafka key, so they stay in order.

| Event                    | Topic              | Producer  | Consumers          | Means                                                   |
| ------------------------ | ------------------ | --------- | ------------------ | ------------------------------------------------------- |
| `OrderCreated`           | `orders.events`    | Order     | Inventory          | A new order: reserve its items                          |
| `OrderPaymentRequested`  | `orders.events`    | Order     | Payment            | Stock is held: charge the order (lines for the invoice) |
| `OrderConfirmed`         | `orders.events`    | Order     | Inventory          | Paid: the reserved stock is sold                        |
| `OrderCancelled`         | `orders.events`    | Order     | Inventory, Payment | Undo: release or return the stock, refund if charged    |
| `StockReserved`          | `inventory.events` | Inventory | Order              | Every item is reserved                                  |
| `StockReservationFailed` | `inventory.events` | Inventory | Order              | Not enough stock; lists what is short                   |
| `StockReleased`          | `inventory.events` | Inventory | none               | Stock went back to available, for the record            |
| `PaymentCompleted`       | `payments.events`  | Payment   | Order              | The order is paid                                       |
| `PaymentFailed`          | `payments.events`  | Payment   | Order              | The charge was declined, with the reason                |
| `PaymentRefunded`        | `payments.events`  | Payment   | Order              | A cancelled paid order got its money back               |
| `ProductUpdated`         | `products.events`  | Inventory | Order              | A product's full state; the topic is compacted          |

## Running it

| How                                   | Command                                      | Use it for                                                         |
| ------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------ |
| Services on the host, infra in Docker | `npm run infra:up`, then `npm run start:dev` | Development, with watch mode ([Getting started](#getting-started)) |
| Everything in Docker Compose          | `npm run stack:up`                           | Trying the built images ([Docker images](#docker-images))          |
| Kubernetes, deployed by Argo CD       | `npm run cluster:up`                         | The GitOps deployment ([Kubernetes](#kubernetes-and-argo-cd))      |

## Requirements

- Node.js 24 (`nvm use` picks it up from `.nvmrc`)
- Docker with Compose v2

## Getting started

```bash
npm install          # also installs the Git pre-commit hook
npm run infra:up     # Postgres, Kafka, topic creation, AKHQ
npm run migration:run:inventory
npm run migration:run:order
npm run migration:run:payment
npm run start:dev    # inventory-service in watch mode
```

Start another service with `npm run start:dev -- order-service` (or `payment-service`).

## Local infrastructure

| What      | Where                 | Notes                                                                             |
| --------- | --------------------- | --------------------------------------------------------------------------------- |
| Postgres  | `localhost:5433`      | User and password `shopflow`; databases `orders_db`, `inventory_db`, `payment_db` |
| Kafka     | `localhost:9092`      | Single KRaft node; other containers use `kafka:19092`                             |
| AKHQ      | http://localhost:8080 | Browse topics, messages and consumer groups                                       |
| Order     | `localhost:3001`      |                                                                                   |
| Inventory | `localhost:3002`      |                                                                                   |
| Payment   | `localhost:3003`      |                                                                                   |

Copy `.env.example` to `.env` to change ports or credentials.

Topics are created by the `kafka-init` container from [docker/kafka/create-topics.sh](docker/kafka/create-topics.sh). Auto-creation is turned off in the broker, so add new topics to that script. The databases are created by [docker/postgres/init](docker/postgres/init) on the first start only; run `docker compose down -v` to wipe all data and start fresh.

## Inventory API

All routes are under `/api/v1`. Prices are in rupees (at most 2 decimals); stock is in units.

| Method and path                             | What it does                                      |
| ------------------------------------------- | ------------------------------------------------- |
| `POST /api/v1/products`                     | Create a product with its starting stock          |
| `GET /api/v1/products?search=&page=&limit=` | List products, searching name and SKU             |
| `GET /api/v1/products/:id`                  | One product with its available and reserved stock |
| `PATCH /api/v1/products/:id`                | Change name, price or the active flag             |
| `POST /api/v1/products/:id/restock`         | Add units to the available stock                  |
| `POST /api/v1/products/bulk-import`         | Import products from a CSV file (202 with a job)  |
| `GET /api/v1/imports/:jobId`                | Progress of an import, with the refused rows      |

```bash
curl -X POST localhost:3002/api/v1/products \
  -H 'content-type: application/json' \
  -d '{"sku":"TSHIRT-RED-M","name":"Red T-shirt","price":499.5,"initialQuantity":10}'
```

### Bulk import

Upload a CSV of up to 100,000 products (10 MB). The first line must be `sku,name,price,quantity`, then one product per line; a name with a comma goes in double quotes. The answer is immediate: a job to follow while worker threads check each row against the same rules as `POST /api/v1/products` and the valid rows are added in batches, each with its `ProductUpdated`. A row with a SKU that is already taken is refused, not overwritten.

```bash
printf 'sku,name,price,quantity\nTEE-RED-M,"Tee, red",499.50,10\nMUG-1,Mug,199,5\n' > products.csv
curl -F file=@products.csv localhost:3002/api/v1/products/bulk-import   # 202 {"id": "<jobId>", "status": "RUNNING", ...}
curl localhost:3002/api/v1/imports/<jobId>                              # COMPLETED, with successRows, failedRows and errors
```

`errors` lists the first 1,000 refused rows with their line in the file and the reason; `failedRows` counts them all. A file with a wrong header, no rows or more than 100,000 rows is refused at once with 400 `INVALID_IMPORT_FILE` (the reason is in `details.problem`); a file over 10 MB gets 413.

Errors always come back in the same shape: `statusCode`, `code` (a stable code such as `DUPLICATE_SKU`), `error` (the HTTP status text), `message`, `details` (for example the invalid fields), `path`, `timestamp` and `correlationId`. The code is also sent in an `X-Error-Code` header. Every code a service can return is listed in its `src/constants/errors.ts`.

## API docs and health checks

| What         | Where                             | Notes                                                                                              |
| ------------ | --------------------------------- | -------------------------------------------------------------------------------------------------- |
| Swagger UI   | http://localhost:3002/docs        | Try every endpoint in the browser; error codes are listed per endpoint. Order: 3001, payment: 3003 |
| OpenAPI JSON | http://localhost:3002/docs-json   | Import into Postman: File → Import → paste the URL                                                 |
| Liveness     | `GET localhost:3002/health/live`  | 200 while the process runs                                                                         |
| Readiness    | `GET localhost:3002/health/ready` | 200 when the database answers, 503 when it does not. Order: 3001, payment: 3003                    |

Swagger is on outside production. Set `SWAGGER_ENABLED=true` or `false` to override that.

## Order API

Runs on port 3001 (`npm run start:dev -- order-service`). Prices come from the order service's own product catalog, never from the client.

| Method and path                                       | What it does                                                |
| ----------------------------------------------------- | ----------------------------------------------------------- |
| `POST /api/v1/orders`                                 | Place an order. Needs an `Idempotency-Key` header           |
| `GET /api/v1/orders?customerId=&status=&page=&limit=` | List orders, newest first                                   |
| `GET /api/v1/orders/:id`                              | One order with its lines and status history                 |
| `POST /api/v1/orders/:id/cancel`                      | Cancel a PENDING, AWAITING_PAYMENT or CONFIRMED order (202) |
| `POST /api/v1/coupons`                                | Create a discount code (admin)                              |

Send a new `Idempotency-Key` (for example a UUID) with each order. Keys belong to the customer, so two customers can use the same one. Repeating a request with the same key returns the first order with an `Idempotent-Replayed: true` header; using the key for a different order of the same customer returns 409 `IDEMPOTENCY_KEY_REUSED`.

Orders take an optional `couponCode`, matched without regard to case. Three coupon types exist:

| Type         | Create with                                             | Discount                                              |
| ------------ | ------------------------------------------------------- | ----------------------------------------------------- |
| `PERCENTAGE` | `{"code":"SAVE10","type":"PERCENTAGE","percentOff":10}` | That percentage of the subtotal, to the nearest paisa |
| `FLAT`       | `{"code":"FLAT100","type":"FLAT","amountOff":100}`      | That many rupees, never more than the subtotal        |
| `BOGO`       | `{"code":"BOGO","type":"BOGO"}`                         | Every second unit of each line is free                |

Any coupon can also take `minOrderAmount` (rupees) and `expiresAt`. A coupon that does not exist, is inactive, has expired or is below its minimum returns 422 `INVALID_COUPON`, with the cause in `details.reason`.

The order service's `product_catalog` is filled from Kafka: the inventory service sends a `ProductUpdated` event whenever a product is created or changed, so run both services. A product created before this existed has no event yet; `PATCH` it with an empty body (`{}`) to send one. To add a product by hand instead (`docker compose exec postgres psql -U shopflow -d orders_db`):

```sql
INSERT INTO product_catalog (product_id, sku, name, price, active)
VALUES ('a1000000-0000-4000-8000-000000000001', 'TSHIRT-RED-M', 'Red T-shirt (M)', 499.50, true);
```

```bash
curl -X POST localhost:3001/api/v1/orders \
  -H 'content-type: application/json' \
  -H "Idempotency-Key: $(uuidgen)" \
  -d '{"customerId":"11111111-1111-4111-8111-111111111111","paymentMethod":"WALLET","items":[{"productId":"a1000000-0000-4000-8000-000000000001","quantity":2}]}'
```

Placing an order also sends `OrderCreated`. The inventory service then reserves every line of the order or none of them, and answers with `StockReserved` or `StockReservationFailed` (which lists the short items). `GET /api/v1/products/:id` on port 3002 shows the units moving from `available` to `reserved`, and the `stock_reservations` table in `inventory_db` shows which order holds them. The order then moves on by itself: to AWAITING_PAYMENT (and sends `OrderPaymentRequested`) or to FAILED. The payment service charges it and answers `PaymentCompleted`, which confirms the order and sells the reserved stock, or `PaymentFailed`, which cancels the order. `GET /api/v1/orders/:id` shows each move in `history`; for a WALLET order, top up the customer's wallet first (see [Payment API](#payment-api)).

Every cancellation, by the customer or for a failed payment, sends `OrderCancelled`, and the other services undo their part. The inventory service gives the stock back (`StockReleased`), whether it was still reserved or already sold. If the order was paid, the payment service refunds it through the same gateway (`PaymentRefunded`) and the order ends REFUNDED.

## Payment API

Runs on port 3003 (`npm run start:dev -- payment-service`). Payments are not created through the API. When an order asks to be paid (`OrderPaymentRequested`), the service charges it through the gateway for its method, stores the payment as COMPLETED or FAILED, and answers `PaymentCompleted` or `PaymentFailed`, all in one transaction. An order is charged at most once. A free order (₹0, a 100% coupon) completes without a gateway.

| Method and path                              | What it does                                                 |
| -------------------------------------------- | ------------------------------------------------------------ |
| `POST /api/v1/wallets/:customerId/top-up`    | Add money to a test wallet; the first top-up creates it      |
| `GET /api/v1/wallets/:customerId`            | The wallet balance, or 404 `WALLET_NOT_FOUND`                |
| `GET /api/v1/payments?orderId=&page=&limit=` | Payments, newest first; with `orderId`, that order's payment |
| `GET /api/v1/payments/:id`                   | One payment                                                  |
| `GET /api/v1/payments/:id/invoice`           | Download the invoice PDF of a paid payment                   |

A top-up is between ₹0.01 and ₹1,00,000, with at most 2 decimals. A wallet holds at most ₹10,00,000: a top-up past that returns 422 `WALLET_BALANCE_LIMIT_EXCEEDED`.

There is no real payment provider. Each method is a fake gateway with fixed rules, so every outcome can be tried on purpose:

| Method   | Declines when                                      | Reason                 |
| -------- | -------------------------------------------------- | ---------------------- |
| `WALLET` | The wallet balance is lower than the amount        | `INSUFFICIENT_BALANCE` |
| `CARD`   | The amount is above ₹1,00,000                      | `LIMIT_EXCEEDED`       |
| `UPI`    | At random, `UPI_FAILURE_RATE` of the time (0 to 1) | `DECLINED`             |

`UPI_FAILURE_RATE` defaults to `0.1` outside production; set it to `0` or `1` to make UPI always pass or always fail.

Every charged payment gets a PDF invoice: the order, its lines, the discount and the total. A worker thread draws it a moment after the payment and writes it to `INVOICE_DIR` (`var/invoices` under the working folder outside production; production must set it). `hasInvoice` on a payment turns true once it can be downloaded; until then the download answers 404 `INVOICE_NOT_FOUND` with reason `NOT_GENERATED_YET`, and a failed payment has none (`NOT_PAID`). An invoice that was not written, because the service stopped first, is drawn when the service starts again. In Kubernetes each pod has its own folder; a pod asked for an invoice another pod drew draws it again for that download, which takes milliseconds.

```bash
curl -X POST localhost:3003/api/v1/wallets/11111111-1111-4111-8111-111111111111/top-up \
  -H 'content-type: application/json' -d '{"amount":2000}'
```

## Using ShopFlow from an AI app

`apps/mcp-service` offers ShopFlow's actions as MCP tools, so an AI app such as Claude Code can shop: "top up my wallet with 5000 and order 2 blue kettles". With ShopFlow running (`npm run stack:up`):

```bash
npm run mcp:token -- --admin    # prints a token and the `claude mcp add` command to paste
```

The tools, the setup and the safety rules are in [docs/mcp-server.md](docs/mcp-server.md).

## Following one order

Every request gets a correlation ID: send your own in `X-Correlation-Id`, or read the one the response returns. The events the request causes carry it in their envelope and in an `x-correlation-id` header, and every log line written for it, in any service, has it as `correlationId`.

```bash
curl -X POST localhost:3001/api/v1/orders -H 'X-Correlation-Id: journey-1' ...   # place an order
grep journey-1 order.log inventory.log payment.log   # logs saved from each service, e.g. npm run start:dev -- order-service | tee order.log
```

In AKHQ (http://localhost:8080), open the `orders.events`, `inventory.events` and `payments.events` topics, go to Data, and search by header value `journey-1`, or by key (the order ID). An order's events all share its ID as key, so they sit in one partition, in order. Each event's `causationId` names the event that caused it: `OrderCreated`, then `StockReserved`, `OrderPaymentRequested`, `PaymentCompleted` and `OrderConfirmed`.

## Integration tests

`npm run test:int` needs only Docker: each test file starts its own Postgres (with the service's real migrations) and, where it needs one, its own Kafka (the `apache/kafka` image of docker-compose, with every ShopFlow topic). The whole suite takes about 25 seconds.

- **Whole services:** the order and inventory services start as `main.ts` starts them, consumers and outbox relay included, and are called over HTTP. They cover the API answers (201, 400 with the fields at fault, 404, 409), `OrderCreated` reaching Kafka through the outbox with its key, envelope and correlation ID, the replies coming back, an `OrderCreated` delivered twice reserving stock once, and a broken message going to the dead-letter topic while the one behind it is still handled.
- **No overselling:** 20 orders for the same product reach the stock row at the same moment; with 10 units, exactly 10 are reserved and the other 10 are refused. With 10 shirts and 5 mugs, exactly 5 orders for both succeed, and the ones that fail hold nothing, not even the shirt they could have had.
- **Outbox relay:** one run sends the waiting events and marks them published; an event the broker refuses as too large is parked and the others still go, in order.
- **Repositories:** pagination, filters and search, unique constraints, the order's version check, and counters changed by many requests at once.

## Checking the Saga end to end

`npm run test:e2e` builds the services and plays the scenarios of [docs/plan.md, section 9.3](docs/plan.md#93-end-to-end-saga-tests). Like the integration tests it needs only Docker. It starts a Postgres per service and one Kafka in containers, runs each built service (`dist/apps/<service>/main.js`) as its own process, and talks to them through their public APIs only.

1. **Happy path:** the order is CONFIRMED, 2 of 5 units are sold, the wallet is charged, and the invoice PDF can be downloaded.
2. **Payment fails** (wallet too low): the order is CANCELLED for `PAYMENT_FAILED` and the stock is back to 5.
3. **Out of stock** (6 of 5): the order FAILED, the stock is unchanged, and there is no payment.
4. **Customer cancels after paying:** the order ends REFUNDED, the stock is back and the wallet is restored.
5. **Payment service down:** the suite stops the payment service with SIGTERM, the order waits in AWAITING_PAYMENT, and once the service is started again the order is CONFIRMED.

A second suite, `e2e/mcp.e2e-spec.ts`, shops through the MCP server in the same way: order, cancel and refund, out of stock and restock, another customer's order, and a service that is down.

Each service logs to `var/e2e/<suite>/<service>.log`. Every Saga scenario sends its own correlation ID (`saga-e2e-<run>-<scenario>`), so searching the logs for it shows that scenario's whole journey across the three services.

## Retries and dead letters

When an event handler fails, for example on a lock conflict or a database timeout, the message is not lost and does not hold up the ones behind it. It is copied to the service's retry topic (`order-service.retry`, `inventory-service.retry`, `payment-service.retry`) and tried again after 1 s, 5 s and 25 s (`RETRY_BACKOFF=fixed` waits 5 s each time). If the third retry fails too, or the message breaks the event contract, it goes to the service's dead-letter topic (`<service>.dlt`), with the reason in its `x-error` header. Both are visible in AKHQ.

After fixing the cause, send dead letters back for another try:

```bash
npm run dlt:replay -- inventory-service                  # list them; sends nothing
npm run dlt:replay -- inventory-service --event-id <id>  # retry one
npm run dlt:replay -- inventory-service --all            # retry all
```

Retries can change the order in which one order's events are handled, so the inventory and payment services remember cancelled orders (`cancelled_orders`) and skip a reservation or charge that arrives after the cancellation.

## Benchmarks

Real numbers from `npm run bench:import`: a 50,000-row CSV imported into a running inventory service, while `GET /api/v1/products?limit=20` is called back to back, first for 3 s with the service idle, then for the whole import. "Main thread" is the same import with `CSV_IMPORT_PARSER=main-thread`, which parses each 2,000-row chunk on the event loop instead of in a worker thread. Each mode ran twice, alternating; the ranges cover both runs.

Machine: Apple M4 (10 cores), 24 GB RAM, Node 24.22.3. Postgres and Kafka ran in Docker on the same machine; only the inventory service was running. Idle, `GET /products` answers in 14–16 ms at p50.

**First version: one outbox insert per product**

| Parsing     | Import time | During the import: p50 | p95      | p99      | max        |
| ----------- | ----------- | ---------------------- | -------- | -------- | ---------- |
| Workers     | 17.0–20.0 s | 24–26 ms               | 35–36 ms | 41–48 ms | 59–61 ms   |
| Main thread | 17.1–20.6 s | 21–30 ms               | 34–50 ms | 55–80 ms | 109–165 ms |

**Now: one outbox insert per 500-product batch** (`OutboxService.addMany`)

| Parsing     | Import time | During the import: p50 | p95      | p99      | max        |
| ----------- | ----------- | ---------------------- | -------- | -------- | ---------- |
| Workers     | 5.0–5.2 s   | 32 ms                  | 48–50 ms | 61–76 ms | 96–104 ms  |
| Main thread | 5.4–5.5 s   | 32–35 ms               | 65–67 ms | 85–87 ms | 120–124 ms |

What the numbers say:

- The import was bound by database writes, not parsing: one outbox insert per product made it take 17–20 s whichever thread parsed. Writing each batch's 500 events with one insert cut it to about 5 s, 3.5× faster.
- Parsing and validating 50,000 rows costs about 540 ms of CPU (22 ms per 2,000-row chunk). On the main thread, every chunk holds up the event loop: the slowest `GET /products` calls reached 109–165 ms, against about 60 ms with worker threads. In the faster import, worker threads keep p95 and p99 about 25% lower.
- The rest of the slowdown during an import is main-thread work that worker threads do not take: building and validating the 50,000 `ProductUpdated` events (also about 540 ms of CPU) and relaying them to Kafka. Moving event creation off the main thread is the next step if that matters.

To run it yourself: start the infrastructure and the inventory service (`CSV_IMPORT_PARSER=main-thread` for the comparison), then `npm run bench:import -- --rows 50000 --label workers`. It creates products named `BENCH-…`.

## Docker images

One multi-stage [Dockerfile](Dockerfile) builds every service: `docker build --build-arg SERVICE=order-service .`. The build stage compiles the TypeScript on the builder's own platform; the final stage is `node:24-alpine` with the production dependencies and the service's bundle (`dist/main.js`, `dist/migrate.js` and any worker files), running as the `node` user with a `HEALTHCHECK` on `/health/live`. Images listen on port 3000.

`npm run stack:up` builds the images of the three services and the MCP server and runs them in Docker Compose next to the infrastructure, each service after a one-shot container that runs its migrations (`node dist/migrate.js`), on the same host ports as `npm run start:dev`. `npm run stack:down` stops everything.

## Kubernetes and Argo CD

A local cluster that is deployed only from Git ([docs/plan.md, section 10](docs/plan.md#10-devops-docker-kubernetes-github-actions-argocd-akhq)):

| Part       | What runs                                                                    | Defined in                                                                        |
| ---------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Cluster    | kind: one control plane, two workers                                         | [deploy/kind/cluster.yaml](deploy/kind/cluster.yaml)                              |
| Kafka      | Strimzi operator; one KRaft node; every topic as a `KafkaTopic`              | [deploy/infra/kafka](deploy/infra/kafka)                                          |
| Postgres   | `postgres:16`, a database per service                                        | [deploy/infra/postgres](deploy/infra/postgres)                                    |
| AKHQ       | The Kafka UI, pointed at the Strimzi Kafka                                   | [deploy/infra/akhq](deploy/infra/akhq/values.yaml)                                |
| Services   | Two pods each, spread over the nodes; probes, limits, a disruption budget    | [deploy/charts/shopflow-service](deploy/charts/shopflow-service)                  |
| Migrations | A Job per service before every rollout (a PreSync hook)                      | [migration-job.yaml](deploy/charts/shopflow-service/templates/migration-job.yaml) |
| Argo CD    | An app of apps; every Application syncs automatically, self-heals and prunes | [deploy/argocd](deploy/argocd)                                                    |

```bash
npm run images:build   # optional: images tagged `local`, so the cluster runs before CI has pushed any
npm run cluster:up     # kind cluster, Argo CD, and the root Application (deploy/kind/bootstrap.sh)
kubectl --context kind-shopflow -n argocd get applications
```

Argo CD then deploys, in sync waves, the Strimzi operator, Kafka and Postgres, AKHQ, and the three services. Every command names the `kind-shopflow` context, so no other cluster in your kubeconfig is touched. The cluster needs about 4.5 GB of Docker's memory; `npm run cluster:down` deletes it.

| Open      | Port-forward                                                                         | Then                                |
| --------- | ------------------------------------------------------------------------------------ | ----------------------------------- |
| Argo CD   | `kubectl --context kind-shopflow -n argocd port-forward svc/argocd-server 8443:80`   | http://localhost:8443, user `admin` |
| AKHQ      | `kubectl --context kind-shopflow -n kafka port-forward svc/akhq 8081:80`             | http://localhost:8081               |
| A service | `kubectl --context kind-shopflow -n shopflow port-forward svc/order-service 4001:80` | http://localhost:4001/docs          |

The Argo CD password: `kubectl --context kind-shopflow -n argocd get secret argocd-initial-admin-secret -o jsonpath='{.data.password}' | base64 -d`.

### From a merge to a running pod

1. A pull request runs [CI](.github/workflows/ci.yml): format, lint, types, unit tests with the coverage gate, build, integration and end-to-end tests.
2. On `main`, CI also builds the three images for amd64 and arm64, pushes them to GitHub Container Registry tagged with the commit SHA, and commits the new tags to [deploy/environments/local](deploy/environments/local).
3. Argo CD sees that commit within a minute: each service's migration Job runs, then the pods roll over one at a time (a new pod must be ready before an old one stops).
4. **Rollback:** `git revert` the tag commit and push. Argo CD rolls the old images back the same way. A push that changes only `deploy/environments/` starts no CI run, so nothing builds and redeploys over the rollback.

### Watching a rebalance

Each service's two pods share its Kafka consumer group, so each pod reads some of the partitions. Delete one and watch the group in AKHQ (Consumer Groups, `inventory-service`) or on the command line:

```bash
POD=$(kubectl --context kind-shopflow -n shopflow get pods -o name \
  -l app.kubernetes.io/name=inventory-service,app.kubernetes.io/component=server | head -1)
kubectl --context kind-shopflow -n shopflow delete "$POD" --wait=false
kubectl --context kind-shopflow -n kafka exec shopflow-dual-role-0 -- \
  /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group inventory-service --members --verbose
```

The pod leaves the group cleanly on SIGTERM, the replacement joins, and Kafka moves the partitions within seconds: for example `orders.events:1` on one pod and `0,2` on the other become `0,2` and `1` on the new pair, without waiting for a session timeout.

## Database migrations

The schema changes only through TypeORM migrations; `synchronize` is off. Each service's migrations live in `apps/<service>/src/migrations/`.

```bash
npm run migration:run:inventory       # apply pending migrations (also :order)
npm run migration:revert:inventory    # undo the last one (also :order)

# after changing an entity, generate a migration from the difference:
npm run migration:generate:inventory -- apps/inventory-service/src/migrations/AddSomething
```

Services reach Kafka through `KAFKA_BROKERS` (default `localhost:9092` outside production). Events are written to an `outbox_events` table in the same transaction as the change, and a relay inside each service sends them (see `libs/messaging`).

If Kafka refuses an event for good (for example `MESSAGE_TOO_LARGE`), the relay parks it so the events behind it keep flowing, and logs an error. Parked events stay in the table with `parked_at` and `park_reason` set. To send one again after fixing the cause, clear `parked_at`:

```sql
SELECT id, event_type, park_reason FROM outbox_events WHERE parked_at IS NOT NULL;
UPDATE outbox_events SET parked_at = NULL WHERE id = '<event id>';
```

Services connect with `TYPEORM_HOST`, `TYPEORM_PORT`, `TYPEORM_USERNAME`, `TYPEORM_PASSWORD` and `TYPEORM_DATABASE`. Outside production each one defaults to the local Docker Postgres; in production the service refuses to start if any is missing.

## Scripts

| Script                            | What it does                                                                      |
| --------------------------------- | --------------------------------------------------------------------------------- |
| `npm run build`                   | Build every app into `dist/apps/<service>`                                        |
| `npm run lint`                    | ESLint with type-aware rules                                                      |
| `npm run format`                  | Prettier on the whole repo                                                        |
| `npm run typecheck`               | `tsc` over all apps, libs and tests                                               |
| `npm test`                        | Unit tests (`*.spec.ts`)                                                          |
| `npm run test:cov`                | Unit tests; fails below 80% lines and statements, 70% branches or 75% functions   |
| `npm run test:int`                | Integration tests (`*.int-spec.ts`) on throwaway Postgres and Kafka; needs Docker |
| `npm run test:e2e`                | Build, then the Saga and MCP scenarios against the built services; needs Docker   |
| `npm run bench:import`            | Benchmark the CSV import and API latency against the running inventory service    |
| `npm run dlt:replay -- <service>` | List a service's dead letters; add `--event-id <id>` or `--all` to retry them     |
| `npm run mcp:token`               | Create an access token for the MCP server; add `--admin` for the admin tools      |
| `npm run infra:down`              | Stop the Docker stack (data is kept)                                              |
| `npm run stack:up`                | Build the images and run them in Docker Compose with the infrastructure           |
| `npm run stack:down`              | Stop the Compose stack, services included (data is kept)                          |
| `npm run images:build`            | Build the three images, tagged `ghcr.io/sham-33/shopflow-<service>:local`         |
| `npm run cluster:up`              | Create the kind cluster, install Argo CD and the root Application                 |
| `npm run cluster:down`            | Delete the kind cluster                                                           |

The pre-commit hook runs ESLint and Prettier on staged files, then `typecheck`.

## Project layout

Each app is organised by layer, and its tests live in a `test/` folder that mirrors `src/`:

```
apps/<service>/
├── src/
│   ├── main.ts, app.module.ts
│   ├── config/        database settings; data-source.ts for the migration CLI
│   ├── controllers/   HTTP only
│   ├── services/      business rules
│   ├── repository/    database access behind an interface
│   ├── entities/      TypeORM tables
│   ├── dto/           request and response shapes
│   ├── modules/       database.module.ts and one module per feature
│   ├── migrations/
│   └── migrate.ts     entry point of the migration Job (dist/migrate.js)
└── test/              same folders as src/, e.g. test/services/products.service.spec.ts
```

Around the apps:

```
Dockerfile             one multi-stage image build for every service (--build-arg SERVICE=...)
docker-compose.yml     the local infrastructure; the services too with --profile apps
e2e/                   the Saga scenarios against the three built services
deploy/
├── kind/              the cluster and its bootstrap script
├── infra/             Kafka (Strimzi), Postgres and AKHQ for the cluster
├── charts/            the Helm chart every service is deployed with
├── environments/      each service's values per environment; CI sets the image tags
└── argocd/            Argo CD's values, the root Application and one Application per component
.github/workflows/     CI, image builds and the GitOps tag update
```

Code shared by every service lives in `libs/common` (imported as `@app/common`), with its tests in `libs/common/test/`. The events the services exchange are defined once in `libs/contracts` (imported as `@app/contracts`): topic names, the event envelope, a payload class with validation rules for each event, and `createEvent()` and `parseEvent()` to write and read them. How services send and handle events (outbox, relay, idempotent consumer, dispatcher) lives in `libs/messaging` (`@app/messaging`).

## Stack notes

NestJS 12 packages are ESM only, so this repo is ESM too:

- Relative imports end in `.js` (`import { AppModule } from './app.module.js'`).
- Use `import.meta.dirname` instead of `__dirname`.
- Tests run on Vitest, whose API matches Jest's: use `vi.fn()` and `vi.spyOn()` where Jest would use `jest.fn()` and `jest.spyOn()`.
