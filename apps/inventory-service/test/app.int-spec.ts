import {
  causedBy,
  createEvent,
  deadLetterTopic,
  EventType,
  PaymentMethod,
  retryTopic,
  ServiceName,
  Topic,
} from '@app/contracts';
import { MESSAGE_HEADERS } from '@app/messaging';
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
import { inventoryDatabaseConfig } from '../src/config/database.config.js';
import { CsvImportParser } from '../src/config/import.config.js';
import { API_DOCS, CONSUMER_NAMES } from '../src/constants.js';

const BASE = '/api/v1/products';
const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
/** Longest a test waits for the service to act on an event. */
const WAIT = { timeout: 30_000, interval: 100 };

interface ProductBody {
  id: string;
  sku: string;
  stock: { available: number; reserved: number };
}

// The whole inventory service, as main.ts starts it, on its own Postgres and
// Kafka.
describe('inventory service (Postgres and Kafka)', () => {
  let database: TestDatabase;
  let kafka: TestKafka;
  let app: INestApplication<App>;
  let recorder: TopicRecorder;

  beforeAll(async () => {
    [database, kafka] = await Promise.all([
      startTestDatabase(inventoryDatabaseConfig(), join(import.meta.dirname, '../src/migrations')),
      startTestKafka(),
    ]);
    app = await startTestApp(AppModule, API_DOCS, {
      ...database.env,
      ...kafka.env,
      // The worker file exists only in the build (dist/); these tests run the source.
      CSV_IMPORT_PARSER: CsvImportParser.MAIN_THREAD,
    });
    recorder = await kafka.record([
      Topic.PRODUCTS,
      retryTopic(ServiceName.INVENTORY),
      deadLetterTopic(ServiceName.INVENTORY),
    ]);
  });

  afterAll(async () => {
    await app.close();
    vi.unstubAllEnvs();
    await kafka.stop();
    await database.stop();
  });

  const http = () => request(app.getHttpServer());

  const createProduct = async (initialQuantity: number): Promise<ProductBody> => {
    const res = await http()
      .post(BASE)
      .send({
        sku: `INT-${randomUUID().slice(0, 8).toUpperCase()}`,
        name: 'Red T-shirt (M)',
        price: 499.5,
        initialQuantity,
      })
      .expect(201);
    return res.body as ProductBody;
  };

  const stockOf = async (productId: string) => {
    const res = await http().get(`${BASE}/${productId}`).expect(200);
    return (res.body as ProductBody).stock;
  };

  it('creates a product over HTTP and announces it on products.events, keyed by the product', async () => {
    const product = await createProduct(10);

    expect(product.stock).toEqual({ available: 10, reserved: 0 });
    const [message] = await recorder.waitFor(
      Topic.PRODUCTS,
      ({ key }) => key?.toString() === product.id,
    );
    expect(message?.headers[MESSAGE_HEADERS.EVENT_TYPE]).toBe(EventType.PRODUCT_UPDATED);
    expect(eventOf(message as NonNullable<typeof message>).payload).toEqual({
      productId: product.id,
      sku: product.sku,
      name: 'Red T-shirt (M)',
      price: 499.5,
      active: true,
    });
  });

  it('returns 409 DUPLICATE_SKU for a SKU that is taken', async () => {
    const { sku } = await createProduct(1);

    const res = await http()
      .post(BASE)
      .send({ sku, name: 'Another', price: 1, initialQuantity: 1 })
      .expect(409);

    expect((res.body as { code: string }).code).toBe('DUPLICATE_SKU');
  });

  it('reserves stock once for an OrderCreated delivered twice: one change, one processed_events row', async () => {
    const product = await createProduct(10);
    const orderId = randomUUID();
    const created = createEvent(
      EventType.ORDER_CREATED,
      {
        orderId,
        customerId: CUSTOMER_ID,
        items: [{ productId: product.id, quantity: 3, unitPrice: 499.5 }],
        totalAmount: 1498.5,
        currency: 'INR',
        paymentMethod: PaymentMethod.WALLET,
      },
      { correlationId: 'c-int-duplicate', causationId: null },
    );

    // As the relay sends an event twice when it crashes before marking it published.
    await kafka.sendEvents([created, created]);
    // Same key, same partition, read after both copies: once the stock is
    // sold, both copies have been handled.
    await kafka.sendEvents([
      createEvent(EventType.ORDER_CONFIRMED, { orderId }, causedBy(created)),
    ]);

    await vi.waitFor(async () => {
      expect(await stockOf(product.id)).toEqual({ available: 7, reserved: 0 });
    }, WAIT);
    expect(
      await database.dataSource.query(
        'SELECT consumer_name FROM processed_events WHERE event_id = $1',
        [created.eventId],
      ),
    ).toEqual([{ consumer_name: CONSUMER_NAMES.STOCK_RESERVATION }]);
    expect(
      await database.dataSource.query(
        'SELECT event_type FROM outbox_events WHERE message_key = $1',
        [orderId],
      ),
    ).toEqual([{ event_type: EventType.STOCK_RESERVED }]);
    // The copy was skipped, not failed.
    expect(recorder.of(retryTopic(ServiceName.INVENTORY))).toEqual([]);
    expect(recorder.of(deadLetterTopic(ServiceName.INVENTORY))).toEqual([]);
  });
});
