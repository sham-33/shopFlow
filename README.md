# ShopFlow

An event-driven e-commerce backend: three NestJS services (Order, Inventory, Payment) that talk to each other only through Apache Kafka. The full design and build plan is in [docs/plan.md](docs/plan.md).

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

Every charged payment gets a PDF invoice: the order, its lines, the discount and the total. A worker thread draws it a moment after the payment and writes it to `INVOICE_DIR` (`var/invoices` under the working folder outside production; production must set it). `hasInvoice` on a payment turns true once it can be downloaded; until then the download answers 404 `INVOICE_NOT_FOUND` with reason `NOT_GENERATED_YET`, and a failed payment has none (`NOT_PAID`). An invoice that was not written, because the service stopped first, is drawn when the service starts again.

```bash
curl -X POST localhost:3003/api/v1/wallets/11111111-1111-4111-8111-111111111111/top-up \
  -H 'content-type: application/json' -d '{"amount":2000}'
```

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

`npm run test:e2e` builds the three services and plays the scenarios of [docs/plan.md, section 9.3](docs/plan.md#93-end-to-end-saga-tests). Like the integration tests it needs only Docker. It starts a Postgres per service and one Kafka in containers, runs each built service (`dist/apps/<service>/main.js`) as its own process, and talks to them through their public APIs only. It takes about 40 seconds.

1. **Happy path:** the order is CONFIRMED, 2 of 5 units are sold, the wallet is charged, and the invoice PDF can be downloaded.
2. **Payment fails** (wallet too low): the order is CANCELLED for `PAYMENT_FAILED` and the stock is back to 5.
3. **Out of stock** (6 of 5): the order FAILED, the stock is unchanged, and there is no payment.
4. **Customer cancels after paying:** the order ends REFUNDED, the stock is back and the wallet is restored.
5. **Payment service down:** the suite stops the payment service with SIGTERM, the order waits in AWAITING_PAYMENT, and once the service is started again the order is CONFIRMED.

Each service logs to `var/e2e/<service>.log`. Every scenario sends its own correlation ID (`saga-e2e-<run>-<scenario>`), so searching the logs for it shows that scenario's whole journey across the three services.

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
| `npm run test:e2e`                | Build, then the 5 Saga scenarios against the three built services; needs Docker   |
| `npm run bench:import`            | Benchmark the CSV import and API latency against the running inventory service    |
| `npm run dlt:replay -- <service>` | List a service's dead letters; add `--event-id <id>` or `--all` to retry them     |
| `npm run infra:down`              | Stop the Docker stack (data is kept)                                              |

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
│   └── migrations/
└── test/              same folders as src/, e.g. test/services/products.service.spec.ts
```

Code shared by every service lives in `libs/common` (imported as `@app/common`), with its tests in `libs/common/test/`. The events the services exchange are defined once in `libs/contracts` (imported as `@app/contracts`): topic names, the event envelope, a payload class with validation rules for each event, and `createEvent()` and `parseEvent()` to write and read them. How services send and handle events (outbox, relay, idempotent consumer, dispatcher) lives in `libs/messaging` (`@app/messaging`).

## Stack notes

NestJS 12 packages are ESM only, so this repo is ESM too:

- Relative imports end in `.js` (`import { AppModule } from './app.module.js'`).
- Use `import.meta.dirname` instead of `__dirname`.
- Tests run on Vitest, whose API matches Jest's: use `vi.fn()` and `vi.spyOn()` where Jest would use `jest.fn()` and `jest.spyOn()`.
