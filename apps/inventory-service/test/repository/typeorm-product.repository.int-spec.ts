import { isUniqueViolation } from '@app/common';
import { join } from 'node:path';
import {
  startTestDatabase,
  type TestDatabase,
} from '../../../../libs/common/test/helpers/test-database.js';
import { inventoryDatabaseConfig } from '../../src/config/database.config.js';
import type { Product } from '../../src/entities/product.entity.js';
import { TypeOrmProductRepository } from '../../src/repository/typeorm-product.repository.js';

const MISSING_ID = 'f0000000-0000-4000-8000-000000000000';

describe('TypeOrmProductRepository (Postgres)', () => {
  let database: TestDatabase;
  let products: TypeOrmProductRepository;

  beforeAll(async () => {
    database = await startTestDatabase(
      inventoryDatabaseConfig(),
      join(import.meta.dirname, '../../src/migrations'),
    );
    products = new TypeOrmProductRepository(database.dataSource);
  });

  afterAll(async () => {
    await database.stop();
  });

  beforeEach(async () => {
    await database.dataSource.query('TRUNCATE products CASCADE');
  });

  /** Inserts one product at a time, so each is newer than the one before. */
  const add = async (sku: string, name = `Product ${sku}`, initialQuantity = 5) =>
    products.insert({ sku, name, pricePaise: 49950, initialQuantity });

  const skusOf = ({ items }: { items: Product[] }) => items.map(({ sku }) => sku);

  describe('list', () => {
    it('returns one page at a time, newest first, with the total and the stock of each', async () => {
      for (const sku of ['P-1', 'P-2', 'P-3']) {
        await add(sku);
      }

      const first = await products.list({}, { page: 1, limit: 2 });
      const second = await products.list({}, { page: 2, limit: 2 });

      expect(skusOf(first)).toEqual(['P-3', 'P-2']);
      expect(skusOf(second)).toEqual(['P-1']);
      expect([first.totalItems, second.totalItems]).toEqual([3, 3]);
      expect(first.items[0]?.stock).toMatchObject({
        availableQty: 5,
        reservedQty: 0,
      });
    });

    it('finds the search text anywhere in the name or the SKU, ignoring case', async () => {
      await add('TSHIRT-RED-M', 'T-shirt');
      await add('MUG-BLUE', 'Blue mug');
      await add('CAP-1', 'Red cap');

      const red = await products.list({ search: 'red' }, { page: 1, limit: 20 });
      const mug = await products.list({ search: 'MUG' }, { page: 1, limit: 20 });

      expect(skusOf(red)).toEqual(['CAP-1', 'TSHIRT-RED-M']);
      expect(red.totalItems).toBe(2);
      expect(skusOf(mug)).toEqual(['MUG-BLUE']);
    });

    it.each([
      // Unescaped, the pattern 50% would also match "500 off".
      { wildcard: '%', search: '50%', match: ['SALE-A', '50% off'], other: ['SALE-B', '500 off'] },
      // Unescaped, the pattern A_B would also match AXB.
      { wildcard: '_', search: 'A_B', match: ['A_B', 'Plain'], other: ['AXB', 'Plain'] },
    ])('matches $wildcard literally, not as a wildcard', async ({ search, match, other }) => {
      const [matchSku = '', matchName] = match;
      const [otherSku = '', otherName] = other;
      await add(matchSku, matchName);
      await add(otherSku, otherName);

      expect(skusOf(await products.list({ search }, { page: 1, limit: 20 }))).toEqual([matchSku]);
    });

    it('returns an empty page with a total of 0 when nothing matches', async () => {
      await add('P-1');

      expect(await products.list({ search: 'nothing' }, { page: 1, limit: 20 })).toEqual({
        items: [],
        totalItems: 0,
      });
    });
  });

  describe('insert', () => {
    it('inserts the product and its stock row together', async () => {
      const product = await add('NEW-1', 'New', 7);

      expect(await products.findById(product.id)).toMatchObject({
        sku: 'NEW-1',
        pricePaise: 49950,
        stock: { availableQty: 7, reservedQty: 0 },
      });
    });

    it('refuses a taken SKU on uq_products_sku, leaving no second product or stock row', async () => {
      await add('DUP-1');

      const error: unknown = await add('DUP-1').catch((caught: unknown) => caught);

      expect(isUniqueViolation(error, 'uq_products_sku')).toBe(true);
      expect(await database.dataSource.query('SELECT count(*)::int AS n FROM products')).toEqual([
        { n: 1 },
      ]);
      expect(await database.dataSource.query('SELECT count(*)::int AS n FROM stock')).toEqual([
        { n: 1 },
      ]);
    });
  });

  describe('addAvailableStock', () => {
    it('counts every one of 20 restocks made at the same time', async () => {
      const product = await add('RESTOCK-1', 'Restocked', 0);

      const results = await Promise.all(
        Array.from({ length: 20 }, () => products.addAvailableStock(product.id, 5)),
      );

      expect(results.every(Boolean)).toBe(true);
      expect((await products.findById(product.id))?.stock?.availableQty).toBe(100);
    });

    it('returns false for a product that does not exist', async () => {
      expect(await products.addAvailableStock(MISSING_ID, 5)).toBe(false);
    });
  });
});
