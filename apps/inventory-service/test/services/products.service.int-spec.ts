import { join } from 'node:path';
import type { ProductUpdatedPayload } from '@app/contracts';
import { OutboxService } from '@app/messaging';
import { TypeOrmOutboxRepository } from '../../../../libs/messaging/src/outbox/typeorm-outbox.repository.js';
import {
  startTestDatabase,
  type TestDatabase,
} from '../../../../libs/common/test/helpers/test-database.js';
import { inventoryDatabaseConfig } from '../../src/config/database.config.js';
import type { Product } from '../../src/entities/product.entity.js';
import { TypeOrmProductRepository } from '../../src/repository/typeorm-product.repository.js';
import { ProductsService } from '../../src/services/products.service.js';

/** Long enough for an update that is not blocked to finish. */
const BLOCKED_FOR_MS = 300;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('ProductsService.update (Postgres)', () => {
  let database: TestDatabase;
  let products: TypeOrmProductRepository;
  let service: ProductsService;

  /** The ProductUpdated payloads for the product, in the order the relay would send them. */
  const eventsFor = async (productId: string): Promise<ProductUpdatedPayload[]> => {
    const rows = await database.dataSource.query<{ payload: { payload: ProductUpdatedPayload } }[]>(
      `SELECT payload FROM outbox_events WHERE message_key = $1 ORDER BY created_at, id`,
      [productId],
    );
    return rows.map(({ payload }) => payload.payload);
  };

  const aNewProduct = (sku: string): Promise<Product> =>
    service.create({
      sku,
      name: 'Old name',
      pricePaise: 1000,
      initialQuantity: 5,
    });

  beforeAll(async () => {
    database = await startTestDatabase(
      inventoryDatabaseConfig(),
      join(import.meta.dirname, '../../src/migrations'),
    );
    products = new TypeOrmProductRepository(database.dataSource);
    service = new ProductsService(
      products,
      new OutboxService(new TypeOrmOutboxRepository(database.dataSource)),
      database.dataSource,
    );
  });

  afterAll(async () => {
    await database.stop();
  });

  it('makes a second update of a product wait for the first, then start from its result', async () => {
    const product = await aNewProduct('LOCK-1');
    let release = (): void => undefined;
    let locked = (): void => undefined;
    const lockTaken = new Promise<void>((resolve) => (locked = resolve));

    // The first update holds the row lock until it is released.
    const first = database.dataSource.transaction(async (manager) => {
      const row = await products.findByIdForUpdate(product.id, manager);
      locked();
      await new Promise<void>((resolve) => (release = resolve));
      await products.save(Object.assign(row as Product, { name: 'New name' }), manager);
    });
    await lockTaken;

    let secondDone = false;
    const second = service.update(product.id, { pricePaise: 2000 }).then((updated) => {
      secondDone = true;
      return updated;
    });
    await sleep(BLOCKED_FOR_MS);
    expect(secondDone).toBe(false);

    release();
    await first;
    const updated = await second;

    expect(updated).toMatchObject({ name: 'New name', pricePaise: 2000 });
    expect((await eventsFor(product.id)).at(-1)).toMatchObject({
      name: 'New name',
      price: 20,
    });
  });

  it('leaves the last event describing the row as stored, after two updates at once', async () => {
    const product = await aNewProduct('RACE-1');

    await Promise.all([
      service.update(product.id, { name: 'New name' }),
      service.update(product.id, { pricePaise: 2000 }),
    ]);

    const stored = await service.getById(product.id);
    const events = await eventsFor(product.id);
    expect(stored).toMatchObject({ name: 'New name', pricePaise: 2000 });
    expect(events).toHaveLength(3);
    expect(events.at(-1)).toMatchObject({ name: 'New name', price: 20 });
  });
});
