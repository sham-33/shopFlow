import {
  causedBy,
  createEvent,
  deadLetterTopic,
  type EventEnvelope,
  EventType,
  ServiceName,
  Topic,
} from '@app/contracts';
import { FAILURE_HEADERS, MESSAGE_HEADERS, type ReceivedMessage } from '@app/messaging';
import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { startTestApp } from '../../../libs/common/test/helpers/test-app.js';
import {
  startTestDatabase,
  type TestDatabase,
} from '../../../libs/common/test/helpers/test-database.js';
import {
  eventOf,
  startTestKafka,
  type TestKafka,
  type TopicRecorder,
} from '../../../libs/messaging/test/helpers/test-kafka.js';
import { AppModule } from '../src/app.module.js';
import { orderDatabaseConfig } from '../src/config/database.config.js';
import { API_DOCS } from '../src/constants.js';

const BASE = '/api/v1/orders';
const SHIRT_ID = 'a1000000-0000-4000-8000-000000000001';
const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
/** Longest a test waits for the service to act on an event. */
const WAIT = { timeout: 30_000, interval: 100 };

interface OrderBody {
  id: string;
  status: string;
}

interface ErrorBody {
  code: string;
  details?: { fields?: { field: string }[] };
}

// The whole order service, as main.ts starts it, on its own Postgres and
// Kafka: requests go through the real HTTP stack, and events really cross
// Kafka in both directions.
describe('order service (Postgres and Kafka)', () => {
  let database: TestDatabase;
  let kafka: TestKafka;
  let app: INestApplication<App>;
  let recorder: TopicRecorder;

  beforeAll(async () => {
    [database, kafka] = await Promise.all([
      startTestDatabase(orderDatabaseConfig(), join(import.meta.dirname, '../src/migrations')),
      startTestKafka(),
    ]);
    app = await startTestApp(AppModule, API_DOCS, {
      ...database.env,
      ...kafka.env,
    });
    recorder = await kafka.record([Topic.ORDERS, deadLetterTopic(ServiceName.ORDER)]);

    // Orders are priced from the service's copy of the catalog, which it
    // fills from the inventory service's ProductUpdated events.
    await kafka.sendEvents([
      createEvent(
        EventType.PRODUCT_UPDATED,
        {
          productId: SHIRT_ID,
          sku: 'TSHIRT-RED-M',
          name: 'Red T-shirt (M)',
          price: 499.5,
          active: true,
        },
        { correlationId: 'c-catalog', causationId: null },
      ),
    ]);
    await vi.waitFor(async () => {
      const rows: unknown[] = await database.dataSource.query(
        'SELECT 1 FROM product_catalog WHERE product_id = $1',
        [SHIRT_ID],
      );
      expect(rows).toHaveLength(1);
    }, WAIT);
  });

  afterAll(async () => {
    await app.close();
    vi.unstubAllEnvs();
    await kafka.stop();
    await database.stop();
  });

  const http = () => request(app.getHttpServer());

  const placeOrder = async (correlationId: string = randomUUID()): Promise<OrderBody> => {
    const res = await http()
      .post(BASE)
      .set('Idempotency-Key', randomUUID())
      .set('X-Correlation-Id', correlationId)
      .send({
        customerId: CUSTOMER_ID,
        paymentMethod: 'WALLET',
        items: [{ productId: SHIRT_ID, quantity: 2 }],
      })
      .expect(201);
    return res.body as OrderBody;
  };

  const isEvent =
    (orderId: string, eventType: EventType) =>
    ({ key, headers }: ReceivedMessage): boolean =>
      key?.toString() === orderId && headers[MESSAGE_HEADERS.EVENT_TYPE] === eventType;

  /** The OrderCreated the service sent to Kafka for an order. */
  const orderCreatedOf = async (orderId: string) => {
    const [message] = await recorder.waitFor(
      Topic.ORDERS,
      isEvent(orderId, EventType.ORDER_CREATED),
    );
    return eventOf(message as ReceivedMessage) as EventEnvelope<EventType.ORDER_CREATED>;
  };

  const waitForStatus = (orderId: string, status: string) =>
    vi.waitFor(async () => {
      const res = await http().get(`${BASE}/${orderId}`).expect(200);
      expect((res.body as OrderBody).status).toBe(status);
    }, WAIT);

  /** What the inventory service answers when it cannot hold the stock. */
  const outOfStock = (created: EventEnvelope<EventType.ORDER_CREATED>) =>
    createEvent(
      EventType.STOCK_RESERVATION_FAILED,
      {
        orderId: created.payload.orderId,
        unavailableItems: [{ productId: SHIRT_ID, requested: 2, available: 1 }],
      },
      causedBy(created),
    );

  describe('HTTP API', () => {
    it('places an order priced from the synced catalog and returns 201', async () => {
      const res = await http()
        .post(BASE)
        .set('Idempotency-Key', randomUUID())
        .send({
          customerId: CUSTOMER_ID,
          paymentMethod: 'WALLET',
          items: [{ productId: SHIRT_ID, quantity: 2 }],
        })
        .expect(201);

      expect(res.body).toMatchObject({
        customerId: CUSTOMER_ID,
        status: 'PENDING',
        subtotal: 999,
        total: 999,
        items: [
          {
            productId: SHIRT_ID,
            sku: 'TSHIRT-RED-M',
            name: 'Red T-shirt (M)',
            quantity: 2,
            unitPrice: 499.5,
          },
        ],
      });
      const { id } = res.body as OrderBody;
      await http().get(`${BASE}/${id}`).expect(200);
    });

    it('returns 400 VALIDATION_FAILED naming every missing field', async () => {
      const res = await http().post(BASE).set('Idempotency-Key', randomUUID()).send({}).expect(400);

      const body = res.body as ErrorBody;
      expect(body.code).toBe('VALIDATION_FAILED');
      expect(body.details?.fields?.map(({ field }) => field).sort()).toEqual([
        'customerId',
        'items',
        'paymentMethod',
      ]);
    });

    it('returns 404 ORDER_NOT_FOUND for an order that does not exist', async () => {
      const res = await http().get(`${BASE}/${randomUUID()}`).expect(404);

      expect((res.body as ErrorBody).code).toBe('ORDER_NOT_FOUND');
      expect(res.get('X-Error-Code')).toBe('ORDER_NOT_FOUND');
    });

    it('returns 409 INVALID_ORDER_STATE when cancelling an order that failed', async () => {
      const order = await placeOrder();
      await kafka.sendEvents([outOfStock(await orderCreatedOf(order.id))]);
      await waitForStatus(order.id, 'FAILED');

      const res = await http().post(`${BASE}/${order.id}/cancel`).expect(409);

      expect((res.body as ErrorBody).code).toBe('INVALID_ORDER_STATE');
    });
  });

  describe('events', () => {
    it("sends OrderCreated through the outbox, keyed by the order, with the request's correlation ID", async () => {
      const order = await placeOrder('c-int-order');

      const [message] = await recorder.waitFor(
        Topic.ORDERS,
        isEvent(order.id, EventType.ORDER_CREATED),
      );
      const event = eventOf(message as ReceivedMessage);
      expect(event).toMatchObject({
        eventType: EventType.ORDER_CREATED,
        eventVersion: 1,
        aggregateId: order.id,
        correlationId: 'c-int-order',
        causationId: null,
        producer: ServiceName.ORDER,
        payload: {
          orderId: order.id,
          customerId: CUSTOMER_ID,
          items: [{ productId: SHIRT_ID, quantity: 2, unitPrice: 499.5 }],
          totalAmount: 999,
          currency: 'INR',
          paymentMethod: 'WALLET',
        },
      });
      expect(message?.headers).toEqual({
        [MESSAGE_HEADERS.EVENT_ID]: event.eventId,
        [MESSAGE_HEADERS.EVENT_TYPE]: EventType.ORDER_CREATED,
        [MESSAGE_HEADERS.CORRELATION_ID]: 'c-int-order',
      });
    });

    it('asks for payment once the stock is reserved, carrying the journey on', async () => {
      const order = await placeOrder('c-int-reserved');
      const created = await orderCreatedOf(order.id);
      const reserved = createEvent(
        EventType.STOCK_RESERVED,
        { orderId: order.id, reservationIds: [randomUUID()] },
        causedBy(created),
      );

      await kafka.sendEvents([reserved]);

      await waitForStatus(order.id, 'AWAITING_PAYMENT');
      const [message] = await recorder.waitFor(
        Topic.ORDERS,
        isEvent(order.id, EventType.ORDER_PAYMENT_REQUESTED),
      );
      expect(eventOf(message as ReceivedMessage)).toMatchObject({
        correlationId: 'c-int-reserved',
        causationId: reserved.eventId,
        payload: { orderId: order.id, amount: 999, paymentMethod: 'WALLET' },
      });
    });

    it('moves a message that breaks the contract to order-service.dlt, then handles the next one', async () => {
      const order = await placeOrder();
      const created = await orderCreatedOf(order.id);
      const broken = '{"eventType":"StockReserved","payload":';

      await kafka.send(Topic.INVENTORY, [{ key: order.id, value: broken }]);
      await kafka.sendEvents([outOfStock(created)]);

      const [dead] = await recorder.waitFor(
        deadLetterTopic(ServiceName.ORDER),
        ({ key }) => key?.toString() === order.id,
      );
      expect(dead?.value?.toString()).toBe(broken);
      expect(dead?.headers).toMatchObject({
        [FAILURE_HEADERS.ORIGINAL_TOPIC]: Topic.INVENTORY,
        [FAILURE_HEADERS.ATTEMPT]: '0',
        [FAILURE_HEADERS.ERROR]: 'The message is not valid JSON',
      });
      // The same partition carried on: the valid answer behind it was handled.
      await waitForStatus(order.id, 'FAILED');
    });
  });
});
