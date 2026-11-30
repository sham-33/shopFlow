/**
 * The end-to-end Saga scenarios of docs/plan.md, section 9.3, against the
 * running services, through their public HTTP APIs only. Each scenario uses
 * its own product (5 in stock) and customer, so they never affect each other.
 *
 *   npm run e2e:saga                  # scenarios 1-4: all three services running
 *   npm run e2e:saga -- --service-down # scenario 5: stop the payment service first
 *
 * Every request carries the correlation ID printed per scenario, so its whole
 * journey can be followed in the logs and in AKHQ. Exits with 1 if any check fails.
 */
import { randomUUID } from 'node:crypto';

const ORDER_URL = process.env.ORDER_URL ?? 'http://localhost:3001';
const INVENTORY_URL = process.env.INVENTORY_URL ?? 'http://localhost:3002';
const PAYMENT_URL = process.env.PAYMENT_URL ?? 'http://localhost:3003';

/** How long a scenario waits for the services to settle. */
const SETTLE_TIMEOUT_MS = 30_000;
/** How long scenario 5 waits for the payment service to come back. */
const RESTART_TIMEOUT_MS = 180_000;
const POLL_INTERVAL_MS = 250;
const PRICE = 500;
const STOCK = 5;

interface Check {
  scenario: string;
  check: string;
  expected: string;
  actual: string;
  result: 'PASS' | 'FAIL';
}

interface Order {
  id: string;
  status: string;
  cancelReason: string | null;
  history: { to: string }[];
}

interface Stock {
  available: number;
  reserved: number;
}

const checks: Check[] = [];
const run = randomUUID().slice(0, 6);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function http<T>(
  method: string,
  url: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: T }> {
  const response = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: (text ? JSON.parse(text) : null) as T,
  };
}

/** Reads until `done` says yes or time runs out; returns the last value read. */
async function eventually<T>(
  read: () => Promise<T>,
  done: (value: T) => boolean,
  timeoutMs = SETTLE_TIMEOUT_MS,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (!done(value) && Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    value = await read();
  }
  return value;
}

function expect(scenario: string, check: string, expected: unknown, actual: unknown): void {
  const [e, a] = [JSON.stringify(expected), JSON.stringify(actual)];
  checks.push({
    scenario,
    check,
    expected: e,
    actual: a,
    result: e === a ? 'PASS' : 'FAIL',
  });
}

/** A new product with 5 in stock. */
async function newProduct(name: string): Promise<string> {
  const { status, body } = await http<{ id: string }>('POST', `${INVENTORY_URL}/api/v1/products`, {
    // SKUs are upper case; the run ID is hex.
    sku: `E2E-${name}-${run}`.toUpperCase().slice(0, 64),
    name: `E2E ${name}`,
    price: PRICE,
    initialQuantity: STOCK,
  });
  if (status !== 201) {
    throw new Error(`Could not create a product: ${status} ${JSON.stringify(body)}`);
  }
  return body.id;
}

async function topUp(customerId: string, amount: number): Promise<void> {
  const { status } = await http('POST', `${PAYMENT_URL}/api/v1/wallets/${customerId}/top-up`, {
    amount,
  });
  if (status !== 200) {
    throw new Error(`Could not top up the wallet: ${status}`);
  }
}

async function place(
  scenario: string,
  customerId: string,
  productId: string,
  quantity: number,
  paymentMethod: string,
): Promise<string> {
  const headers = {
    'Idempotency-Key': randomUUID(),
    'X-Correlation-Id': correlation(scenario),
  };
  const send = () =>
    http<{ id: string; code?: string }>(
      'POST',
      `${ORDER_URL}/api/v1/orders`,
      { customerId, paymentMethod, items: [{ productId, quantity }] },
      headers,
    );
  // A new product reaches the order service's catalog through ProductUpdated,
  // a moment after it is created: until then the order service does not know it.
  const { status, body } = await eventually(
    send,
    (response) => response.body.code !== 'UNKNOWN_PRODUCTS',
  );
  if (status !== 201) {
    throw new Error(`Could not place the order: ${status} ${JSON.stringify(body)}`);
  }
  return body.id;
}

/** One correlation ID per scenario, from the number its label starts with. */
const correlation = (scenario: string): string => `saga-e2e-${run}-${scenario.split(' ')[0]}`;
const order = async (id: string): Promise<Order> =>
  (await http<Order>('GET', `${ORDER_URL}/api/v1/orders/${id}`)).body;
const stock = async (productId: string): Promise<Stock> =>
  (await http<{ stock: Stock }>('GET', `${INVENTORY_URL}/api/v1/products/${productId}`)).body.stock;
const balance = async (customerId: string): Promise<number | undefined> =>
  (await http<{ balance?: number }>('GET', `${PAYMENT_URL}/api/v1/wallets/${customerId}`)).body
    .balance;
const payments = async (orderId: string): Promise<string[]> =>
  (
    await http<{ items: { status: string; amount: number }[] }>(
      'GET',
      `${PAYMENT_URL}/api/v1/payments?orderId=${orderId}`,
    )
  ).body.items.map(({ status, amount }) => `${status} ${amount}`);
const finalStatus = async (id: string, statuses: string[], timeoutMs?: number): Promise<Order> =>
  eventually(
    () => order(id),
    ({ status }) => statuses.includes(status),
    timeoutMs,
  );
const path = ({ history }: Order): string => history.map(({ to }) => to).join(' > ');
const settledStock = (productId: string, expected: Stock): Promise<Stock> =>
  eventually(
    () => stock(productId),
    (s) => s.available === expected.available && s.reserved === expected.reserved,
  );

async function happyPath(): Promise<void> {
  const scenario = '1 happy path';
  const [product, customer] = [await newProduct('happy'), randomUUID()];
  await topUp(customer, 2000);
  const id = await place(scenario, customer, product, 2, 'WALLET');

  const done = await finalStatus(id, ['CONFIRMED', 'CANCELLED', 'FAILED']);
  expect(scenario, 'order', 'PENDING > AWAITING_PAYMENT > CONFIRMED', path(done));
  expect(
    scenario,
    'stock: 2 sold',
    { available: 3, reserved: 0 },
    await settledStock(product, { available: 3, reserved: 0 }),
  );
  expect(scenario, 'payment', ['COMPLETED 1000'], await payments(id));
  expect(scenario, 'wallet: 2000 - 1000', 1000, await balance(customer));
}

async function paymentFails(): Promise<void> {
  const scenario = '2 payment fails';
  const [product, customer] = [await newProduct('poor'), randomUUID()];
  await topUp(customer, 100);
  const id = await place(scenario, customer, product, 2, 'WALLET');

  const done = await finalStatus(id, ['CANCELLED', 'CONFIRMED', 'FAILED']);
  expect(scenario, 'order', 'PENDING > AWAITING_PAYMENT > CANCELLED', path(done));
  expect(scenario, 'cancel reason', 'PAYMENT_FAILED', done.cancelReason);
  expect(
    scenario,
    'stock back to 5',
    { available: 5, reserved: 0 },
    await settledStock(product, { available: 5, reserved: 0 }),
  );
  expect(scenario, 'payment', ['FAILED 1000'], await payments(id));
  expect(scenario, 'wallet untouched', 100, await balance(customer));
}

async function outOfStock(): Promise<void> {
  const scenario = '3 out of stock';
  const [product, customer] = [await newProduct('short'), randomUUID()];
  await topUp(customer, 5000);
  const id = await place(scenario, customer, product, 6, 'WALLET');

  const done = await finalStatus(id, ['FAILED', 'CONFIRMED', 'CANCELLED']);
  expect(scenario, 'order', 'PENDING > FAILED', path(done));
  // Give a wrong payment request time to show up before saying there is none.
  await sleep(2000);
  expect(scenario, 'stock unchanged', { available: 5, reserved: 0 }, await stock(product));
  expect(scenario, 'no payment row', [], await payments(id));
  expect(scenario, 'wallet untouched', 5000, await balance(customer));
}

async function cancelAfterPayment(): Promise<void> {
  const scenario = '4 cancel after payment';
  const [product, customer] = [await newProduct('regret'), randomUUID()];
  await topUp(customer, 2000);
  const id = await place(scenario, customer, product, 2, 'WALLET');
  await finalStatus(id, ['CONFIRMED']);
  await settledStock(product, { available: 3, reserved: 0 });

  const cancel = await http('POST', `${ORDER_URL}/api/v1/orders/${id}/cancel`, undefined, {
    'X-Correlation-Id': correlation(scenario),
  });
  expect(scenario, 'cancel accepted', 202, cancel.status);
  const done = await finalStatus(id, ['REFUNDED']);
  expect(
    scenario,
    'order',
    'PENDING > AWAITING_PAYMENT > CONFIRMED > CANCELLED > REFUNDED',
    path(done),
  );
  expect(
    scenario,
    'stock back to 5',
    { available: 5, reserved: 0 },
    await settledStock(product, { available: 5, reserved: 0 }),
  );
  expect(scenario, 'payment', ['REFUNDED 1000'], await payments(id));
  expect(scenario, 'wallet restored', 2000, await balance(customer));
}

async function paymentServiceDown(): Promise<void> {
  const scenario = '5 service down';
  const down = await fetch(`${PAYMENT_URL}/health/live`).then(
    () => false,
    () => true,
  );
  if (!down) {
    throw new Error('Stop the payment service first: this scenario starts with it down.');
  }
  // CARD needs no wallet, and wallet top-ups go through the stopped service.
  const product = await newProduct('patient');
  const id = await place(scenario, randomUUID(), product, 2, 'CARD');
  await finalStatus(id, ['AWAITING_PAYMENT']);
  await sleep(3000);
  expect(scenario, 'waits while payment is down', 'AWAITING_PAYMENT', (await order(id)).status);

  console.log('\nThe order waits in AWAITING_PAYMENT. Start the payment service now:');
  console.log('  npm run start:dev -- payment-service\n');
  const done = await finalStatus(id, ['CONFIRMED', 'CANCELLED'], RESTART_TIMEOUT_MS);
  expect(scenario, 'order once it is back', 'PENDING > AWAITING_PAYMENT > CONFIRMED', path(done));
  expect(
    scenario,
    'stock: 2 sold',
    { available: 3, reserved: 0 },
    await settledStock(product, { available: 3, reserved: 0 }),
  );
  expect(scenario, 'payment', ['COMPLETED 1000'], await payments(id));
}

async function main(): Promise<void> {
  const scenarios: [string, () => Promise<void>][] = process.argv.includes('--service-down')
    ? [['5 service down', paymentServiceDown]]
    : [
        ['1 happy path', happyPath],
        ['2 payment fails', paymentFails],
        ['3 out of stock', outOfStock],
        ['4 cancel after payment', cancelAfterPayment],
      ];
  for (const [label, scenario] of scenarios) {
    console.log(`Running ${label} (correlation ID ${correlation(label)})`);
    await scenario();
  }
  console.table(checks);
  const failed = checks.filter(({ result }) => result === 'FAIL').length;
  console.log(failed === 0 ? `All ${checks.length} checks passed.` : `${failed} check(s) failed.`);
  process.exitCode = failed === 0 ? 0 : 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
