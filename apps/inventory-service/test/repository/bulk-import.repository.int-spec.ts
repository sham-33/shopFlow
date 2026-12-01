import { join } from 'node:path';
import {
  startTestDatabase,
  type TestDatabase,
} from '../../../../libs/common/test/helpers/test-database.js';
import { inventoryDatabaseConfig } from '../../src/config/database.config.js';
import { ImportJobStatus } from '../../src/domain/enums.js';
import { TypeOrmImportJobRepository } from '../../src/repository/typeorm-import-job.repository.js';
import { TypeOrmProductRepository } from '../../src/repository/typeorm-product.repository.js';

describe('bulk import repositories (Postgres)', () => {
  let database: TestDatabase;
  let products: TypeOrmProductRepository;
  let jobs: TypeOrmImportJobRepository;

  beforeAll(async () => {
    database = await startTestDatabase(
      inventoryDatabaseConfig(),
      join(import.meta.dirname, '../../src/migrations'),
    );
    products = new TypeOrmProductRepository(database.dataSource);
    jobs = new TypeOrmImportJobRepository(database.dataSource);
  });

  afterAll(async () => {
    await database.stop();
  });

  beforeEach(async () => {
    await database.dataSource.query('TRUNCATE products, import_jobs CASCADE');
  });

  describe('ProductRepository.insertMany', () => {
    const row = (sku: string, initialQuantity = 5) => ({
      sku,
      name: `Product ${sku}`,
      pricePaise: 49950,
      initialQuantity,
    });

    it('inserts the products with their stock and returns them', async () => {
      const inserted = await products.insertMany(
        [row('TEE-1', 3), row('TEE-2', 0)],
        database.dataSource.manager,
      );

      expect(
        inserted.map(({ sku, pricePaise, stock }) => [sku, pricePaise, stock?.availableQty]).sort(),
      ).toEqual([
        ['TEE-1', 49950, 3],
        ['TEE-2', 49950, 0],
      ]);
    });

    it('skips a SKU that is taken, and the second of two rows with one SKU, keeping the first', async () => {
      await products.insertMany([row('TAKEN-1')], database.dataSource.manager);

      const inserted = await products.insertMany(
        [row('TAKEN-1'), row('TEE-1', 2), row('TEE-1', 9)],
        database.dataSource.manager,
      );

      expect(inserted.map(({ sku, stock }) => [sku, stock?.availableQty])).toEqual([['TEE-1', 2]]);
      const [stockRows] = await database.dataSource.query<{ count: string }[]>(
        'SELECT count(*) FROM stock',
      );
      expect(stockRows?.count).toBe('2');
    });

    it('inserts nothing for no rows', async () => {
      expect(await products.insertMany([], database.dataSource.manager)).toEqual([]);
    });
  });

  describe('ImportJobRepository', () => {
    it('creates a RUNNING job with nothing handled yet', async () => {
      const job = await jobs.create({ fileName: 'products.csv', totalRows: 10 });

      expect(await jobs.findById(job.id)).toMatchObject({
        fileName: 'products.csv',
        status: ImportJobStatus.RUNNING,
        totalRows: 10,
        successRows: 0,
        failedRows: 0,
        errors: [],
        failureReason: null,
        finishedAt: null,
      });
    });

    it('adds up the progress and appends the errors', async () => {
      const job = await jobs.create({ fileName: 'products.csv', totalRows: 10 });

      await jobs.recordProgress(job.id, {
        successRows: 4,
        failedRows: 1,
        errors: [{ line: 3, message: 'price is required' }],
      });
      await jobs.recordProgress(job.id, {
        successRows: 3,
        failedRows: 2,
        errors: [{ line: 9, message: 'sku TEE-1 already exists' }],
      });

      expect(await jobs.findById(job.id)).toMatchObject({
        successRows: 7,
        failedRows: 3,
        errors: [
          { line: 3, message: 'price is required' },
          { line: 9, message: 'sku TEE-1 already exists' },
        ],
      });
    });

    it('finishes a job with its status, reason and time', async () => {
      const job = await jobs.create({ fileName: 'products.csv', totalRows: 10 });

      await jobs.finish(job.id, ImportJobStatus.FAILED, 'connection terminated');

      const finished = await jobs.findById(job.id);
      expect(finished).toMatchObject({
        status: ImportJobStatus.FAILED,
        failureReason: 'connection terminated',
      });
      expect(finished?.finishedAt).toBeInstanceOf(Date);
    });

    it('never counts more rows than the file has', async () => {
      const job = await jobs.create({ fileName: 'products.csv', totalRows: 2 });

      await expect(
        jobs.recordProgress(job.id, { successRows: 2, failedRows: 1, errors: [] }),
      ).rejects.toMatchObject({ constraint: 'chk_import_jobs_counts' });
    });
  });
});
