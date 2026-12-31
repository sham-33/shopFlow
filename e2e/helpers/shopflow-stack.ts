import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inventoryDatabaseConfig } from '../../apps/inventory-service/src/config/database.config.js';
import { orderDatabaseConfig } from '../../apps/order-service/src/config/database.config.js';
import { paymentDatabaseConfig } from '../../apps/payment-service/src/config/database.config.js';
import {
  startTestDatabase,
  type TestDatabase,
} from '../../libs/common/test/helpers/test-database.js';
import { startTestKafka, type TestKafka } from '../../libs/messaging/test/helpers/test-kafka.js';
import { ServiceProcess } from './service-process.js';
import type { ServiceUrls } from './shopflow-api.js';

const migrationsOf = (service: string): string =>
  join(import.meta.dirname, `../../apps/${service}/src/migrations`);

/**
 * All of ShopFlow for one suite: the three built services as separate
 * processes, each with its own Postgres, around one Kafka. Start it in
 * beforeAll, and stop it in afterAll.
 */
export class ShopFlowStack {
  private constructor(
    public readonly payment: ServiceProcess,
    public readonly urls: ServiceUrls,
    private readonly services: readonly ServiceProcess[],
    private readonly databases: readonly TestDatabase[],
    private readonly kafka: TestKafka,
    private readonly invoiceDir: string,
  ) {}

  /** `suite` names the folder of the services' logs: var/e2e/<suite>/<service>.log. */
  public static async start(suite: string): Promise<ShopFlowStack> {
    const [orderDb, inventoryDb, paymentDb, kafka] = await Promise.all([
      startTestDatabase(orderDatabaseConfig(), migrationsOf('order-service')),
      startTestDatabase(inventoryDatabaseConfig(), migrationsOf('inventory-service')),
      startTestDatabase(paymentDatabaseConfig(), migrationsOf('payment-service')),
      startTestKafka(),
    ]);
    const invoiceDir = mkdtempSync(join(tmpdir(), 'shopflow-invoices-'));

    const [order, inventory, payment] = await Promise.all([
      ServiceProcess.start('order-service', suite, { ...orderDb.env, ...kafka.env }),
      ServiceProcess.start('inventory-service', suite, { ...inventoryDb.env, ...kafka.env }),
      ServiceProcess.start('payment-service', suite, {
        ...paymentDb.env,
        ...kafka.env,
        INVOICE_DIR: invoiceDir,
      }),
    ]);
    return new ShopFlowStack(
      payment,
      { order: order.url, inventory: inventory.url, payment: payment.url },
      [order, inventory, payment],
      [orderDb, inventoryDb, paymentDb],
      kafka,
      invoiceDir,
    );
  }

  public async stop(): Promise<void> {
    await Promise.all(this.services.map((service) => service.stop()));
    await this.kafka.stop();
    await Promise.all(this.databases.map((database) => database.stop()));
    rmSync(this.invoiceDir, { recursive: true, force: true });
  }
}
