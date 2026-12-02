import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inventoryDatabaseConfig } from '../apps/inventory-service/src/config/database.config.js';
import { orderDatabaseConfig } from '../apps/order-service/src/config/database.config.js';
import { paymentDatabaseConfig } from '../apps/payment-service/src/config/database.config.js';
import { startTestDatabase, type TestDatabase } from '../libs/common/test/helpers/test-database.js';
import { startTestKafka, type TestKafka } from '../libs/messaging/test/helpers/test-kafka.js';
import { ServiceProcess } from './helpers/service-process.js';
import { type Order, ShopFlowApi } from './helpers/shopflow-api.js';

const PRICE = 500;
const STOCK = 5;
/** Longest a scenario waits for the services to settle. */
const WAIT = { timeout: 30_000, interval: 250 };
/** How long nothing may happen, before a check that something never did. */
const QUIET_PERIOD_MS = 2000;

const migrationsOf = (service: string) =>
  join(import.meta.dirname, `../apps/${service}/src/migrations`);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const path = ({ history }: Order): string => history.map(({ to }) => to).join(' > ');
const run = randomUUID().slice(0, 6);
/** One correlation ID per scenario: grep it in var/e2e/*.log to follow the scenario. */
const correlationId = (scenario: number): string => `saga-e2e-${run}-${scenario}`;

// The Saga scenarios of docs/plan.md, section 9.3. The three built services
// run as separate processes, each with its own Postgres, around one Kafka,
// and the suite talks to them through their public HTTP APIs only.
describe('order Saga, end to end', () => {
  const databases: TestDatabase[] = [];
  const services: ServiceProcess[] = [];
  let kafka: TestKafka;
  let payment: ServiceProcess;
  let api: ShopFlowApi;
  let invoiceDir: string;

  beforeAll(async () => {
    const [orderDb, inventoryDb, paymentDb, startedKafka] = await Promise.all([
      startTestDatabase(orderDatabaseConfig(), migrationsOf('order-service')),
      startTestDatabase(inventoryDatabaseConfig(), migrationsOf('inventory-service')),
      startTestDatabase(paymentDatabaseConfig(), migrationsOf('payment-service')),
      startTestKafka(),
    ]);
    databases.push(orderDb, inventoryDb, paymentDb);
    kafka = startedKafka;
    invoiceDir = mkdtempSync(join(tmpdir(), 'shopflow-invoices-'));

    const [order, inventory, startedPayment] = await Promise.all([
      ServiceProcess.start('order-service', { ...orderDb.env, ...kafka.env }),
      ServiceProcess.start('inventory-service', {
        ...inventoryDb.env,
        ...kafka.env,
      }),
      ServiceProcess.start('payment-service', {
        ...paymentDb.env,
        ...kafka.env,
        INVOICE_DIR: invoiceDir,
      }),
    ]);
    services.push(order, inventory, startedPayment);
    payment = startedPayment;
    api = new ShopFlowApi({
      order: order.url,
      inventory: inventory.url,
      payment: payment.url,
    });
  });

  afterAll(async () => {
    await Promise.all(services.map((service) => service.stop()));
    await kafka.stop();
    await Promise.all(databases.map((database) => database.stop()));
    rmSync(invoiceDir, { recursive: true, force: true });
  });

  /** The order, once it reaches one of `statuses`. */
  const orderOnceIn = (id: string, statuses: string[]) =>
    vi.waitFor(async () => {
      const order = await api.order(id);
      if (!statuses.includes(order.status)) {
        throw new Error(`Order ${id} is still ${order.status}`);
      }
      return order;
    }, WAIT);

  const stockSettlesAt = (productId: string, available: number, reserved: number) =>
    vi.waitFor(async () => {
      expect(await api.stock(productId)).toEqual({ available, reserved });
    }, WAIT);

  it('1. happy path: the order is CONFIRMED, 2 of 5 are sold, the wallet pays and the invoice downloads', async () => {
    const product = await api.createProduct('happy', PRICE, STOCK);
    const customerId = randomUUID();
    await api.topUp(customerId, 2000);

    const placed = await api.placeOrder({
      customerId,
      productId: product,
      quantity: 2,
      paymentMethod: 'WALLET',
      correlationId: correlationId(1),
    });

    const order = await orderOnceIn(placed.id, ['CONFIRMED', 'CANCELLED', 'FAILED']);
    expect(path(order)).toBe('PENDING > AWAITING_PAYMENT > CONFIRMED');
    await stockSettlesAt(product, 3, 0);
    const [paid, ...others] = await api.payments(placed.id);
    expect(others).toEqual([]);
    expect(paid).toMatchObject({ status: 'COMPLETED', amount: 1000 });
    expect(await api.balance(customerId)).toBe(1000);
    const invoice = await api.invoice(paid?.id ?? '');
    expect(invoice).toMatchObject({
      status: 200,
      contentType: 'application/pdf',
    });
    expect(invoice.content.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('2. payment fails: a wallet too low cancels the order for PAYMENT_FAILED and puts the stock back', async () => {
    const product = await api.createProduct('poor', PRICE, STOCK);
    const customerId = randomUUID();
    await api.topUp(customerId, 100);

    const placed = await api.placeOrder({
      customerId,
      productId: product,
      quantity: 2,
      paymentMethod: 'WALLET',
      correlationId: correlationId(2),
    });

    const order = await orderOnceIn(placed.id, ['CANCELLED', 'CONFIRMED', 'FAILED']);
    expect(path(order)).toBe('PENDING > AWAITING_PAYMENT > CANCELLED');
    expect(order.cancelReason).toBe('PAYMENT_FAILED');
    await stockSettlesAt(product, STOCK, 0);
    expect(await api.payments(placed.id)).toMatchObject([{ status: 'FAILED', amount: 1000 }]);
    expect(await api.balance(customerId)).toBe(100);
  });

  it('3. out of stock: an order for 6 of 5 FAILS, with the stock unchanged and no payment', async () => {
    const product = await api.createProduct('short', PRICE, STOCK);
    const customerId = randomUUID();
    await api.topUp(customerId, 5000);

    const placed = await api.placeOrder({
      customerId,
      productId: product,
      quantity: 6,
      paymentMethod: 'WALLET',
      correlationId: correlationId(3),
    });

    const order = await orderOnceIn(placed.id, ['FAILED', 'CONFIRMED', 'CANCELLED']);
    expect(path(order)).toBe('PENDING > FAILED');
    // Time for a wrong payment request to show up, before saying there is none.
    await sleep(QUIET_PERIOD_MS);
    expect(await api.stock(product)).toEqual({ available: STOCK, reserved: 0 });
    expect(await api.payments(placed.id)).toEqual([]);
    expect(await api.balance(customerId)).toBe(5000);
  });

  it('4. cancel after payment: the order ends REFUNDED, with the stock back and the wallet restored', async () => {
    const product = await api.createProduct('regret', PRICE, STOCK);
    const customerId = randomUUID();
    await api.topUp(customerId, 2000);
    const placed = await api.placeOrder({
      customerId,
      productId: product,
      quantity: 2,
      paymentMethod: 'WALLET',
      correlationId: correlationId(4),
    });
    await orderOnceIn(placed.id, ['CONFIRMED']);
    await stockSettlesAt(product, 3, 0);

    expect(await api.cancelOrder(placed.id, correlationId(4))).toBe(202);

    const order = await orderOnceIn(placed.id, ['REFUNDED']);
    expect(path(order)).toBe('PENDING > AWAITING_PAYMENT > CONFIRMED > CANCELLED > REFUNDED');
    await stockSettlesAt(product, STOCK, 0);
    expect(await api.payments(placed.id)).toMatchObject([{ status: 'REFUNDED', amount: 1000 }]);
    expect(await api.balance(customerId)).toBe(2000);
  });

  it('5. payment service down: the order waits in AWAITING_PAYMENT and is CONFIRMED once it is back', async () => {
    const product = await api.createProduct('patient', PRICE, STOCK);
    await payment.stop();

    // CARD needs no wallet: top-ups go through the stopped service.
    const placed = await api.placeOrder({
      customerId: randomUUID(),
      productId: product,
      quantity: 2,
      paymentMethod: 'CARD',
      correlationId: correlationId(5),
    });
    await orderOnceIn(placed.id, ['AWAITING_PAYMENT']);
    await sleep(QUIET_PERIOD_MS);
    expect((await api.order(placed.id)).status).toBe('AWAITING_PAYMENT');

    // Its consumer group picks up the payment request where it left off.
    await payment.restart();

    const order = await orderOnceIn(placed.id, ['CONFIRMED', 'CANCELLED']);
    expect(path(order)).toBe('PENDING > AWAITING_PAYMENT > CONFIRMED');
    await stockSettlesAt(product, 3, 0);
    expect(await api.payments(placed.id)).toMatchObject([{ status: 'COMPLETED', amount: 1000 }]);
  });
});
