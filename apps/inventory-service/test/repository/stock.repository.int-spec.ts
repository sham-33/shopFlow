import { join } from 'node:path';
import {
  startTestDatabase,
  type TestDatabase,
} from '../../../../libs/common/test/helpers/test-database.js';
import { inventoryDatabaseConfig } from '../../src/config/database.config.js';
import { ReservationStatus } from '../../src/domain/enums.js';
import { TypeOrmProductRepository } from '../../src/repository/typeorm-product.repository.js';
import { TypeOrmStockReservationRepository } from '../../src/repository/typeorm-stock-reservation.repository.js';
import { TypeOrmStockRepository } from '../../src/repository/typeorm-stock.repository.js';

const ORDER_ID = '0b5a1f9e-3c2d-4e8f-9a7b-6c5d4e3f2a1b';

describe('stock and reservation repositories (Postgres)', () => {
  let database: TestDatabase;
  let stock: TypeOrmStockRepository;
  let reservations: TypeOrmStockReservationRepository;
  let productId: string;

  /** available and reserved units of the product. */
  const levels = async (): Promise<[number, number]> => {
    const [row] = await database.dataSource.query<
      { available_qty: number; reserved_qty: number }[]
    >('SELECT available_qty, reserved_qty FROM stock WHERE product_id = $1', [productId]);
    return [row?.available_qty ?? -1, row?.reserved_qty ?? -1];
  };

  beforeAll(async () => {
    database = await startTestDatabase(
      inventoryDatabaseConfig(),
      join(import.meta.dirname, '../../src/migrations'),
    );
    stock = new TypeOrmStockRepository(database.dataSource);
    reservations = new TypeOrmStockReservationRepository(database.dataSource);
  });

  afterAll(async () => {
    await database.stop();
  });

  beforeEach(async () => {
    await database.dataSource.query('TRUNCATE products CASCADE');
    const product = await new TypeOrmProductRepository(database.dataSource).insert({
      sku: 'TEE-1',
      name: 'Tee',
      pricePaise: 49950,
      initialQuantity: 10,
    });
    productId = product.id;
    await stock.reserve(productId, 4);
  });

  describe('stock counters', () => {
    it('commits reserved units: they leave reserved_qty and do not come back to available', async () => {
      expect(await stock.commitReserved(productId, 3)).toBe(true);

      expect(await levels()).toEqual([6, 1]);
    });

    it('releases reserved units back to available', async () => {
      expect(await stock.releaseReserved(productId, 4)).toBe(true);

      expect(await levels()).toEqual([10, 0]);
    });

    it.each(['commitReserved', 'releaseReserved'] as const)(
      '%s refuses more units than are reserved, changing nothing',
      async (method) => {
        expect(await stock[method](productId, 5)).toBe(false);

        expect(await levels()).toEqual([6, 4]);
      },
    );

    it('returns sold units to available', async () => {
      await stock.commitReserved(productId, 4);

      expect(await stock.returnSold(productId, 4)).toBe(true);

      expect(await levels()).toEqual([10, 0]);
    });

    it('reports a product without a stock row', async () => {
      const unknown = '99999999-9999-4999-8999-999999999999';

      expect(await stock.returnSold(unknown, 1)).toBe(false);
      expect(await stock.commitReserved(unknown, 1)).toBe(false);
      expect(await stock.releaseReserved(unknown, 1)).toBe(false);
    });
  });

  describe('reservations', () => {
    it("finds an order's reservations and moves only those still in a given status", async () => {
      const [row] = await reservations.insert([
        { orderId: ORDER_ID, productId, quantity: 4, status: ReservationStatus.RESERVED },
      ]);
      const id = row?.id ?? '';

      expect(
        await reservations.changeStatus(
          [id],
          [ReservationStatus.RESERVED],
          ReservationStatus.COMMITTED,
        ),
      ).toBe(1);
      expect(
        await reservations.changeStatus(
          [id],
          [ReservationStatus.RESERVED],
          ReservationStatus.RELEASED,
        ),
      ).toBe(0);
      expect(await reservations.findByOrderId(ORDER_ID)).toMatchObject([
        { id, productId, quantity: 4, status: ReservationStatus.COMMITTED },
      ]);
    });

    it('finds nothing for an order without reservations', async () => {
      expect(await reservations.findByOrderId(ORDER_ID)).toEqual([]);
    });
  });
});
