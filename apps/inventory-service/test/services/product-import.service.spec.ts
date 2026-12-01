import { EventType } from '@app/contracts';
import type { OutboxService } from '@app/messaging';
import { Logger } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import type { Mocked } from 'vitest';
import { ImportJobStatus } from '../../src/domain/enums.js';
import type { CsvLine } from '../../src/domain/product-csv.js';
import { Product } from '../../src/entities/product.entity.js';
import { ImportJobNotFoundException } from '../../src/exceptions/import-job-not-found.exception.js';
import { InvalidImportFileException } from '../../src/exceptions/invalid-import-file.exception.js';
import type {
  ImportJobRepository,
  ImportProgress,
} from '../../src/repository/import-job.repository.js';
import type { NewProduct, ProductRepository } from '../../src/repository/product.repository.js';
import { ProductImportService } from '../../src/services/product-import.service.js';
import type { CsvChunkParser } from '../../src/workers/csv-chunk-parser.js';
import { parseProductRows } from '../../src/workers/parse-product-rows.js';
import { IMPORT_JOB_ID, anImportJob } from '../builders/product.builder.js';

const HEADER = 'sku,name,price,quantity';
const csv = (...rows: string[]): string => [HEADER, ...rows].join('\n');
/** `count` valid rows: TEE-1, TEE-2, … */
const validRows = (count: number, from = 1): string[] =>
  Array.from({ length: count }, (_, i) => `TEE-${from + i},Tee ${from + i},499.50,${i % 7}`);

describe('ProductImportService', () => {
  const manager = { name: 'transaction manager' } as unknown as EntityManager;
  let products: Mocked<Pick<ProductRepository, 'insertMany'>>;
  let jobs: Mocked<ImportJobRepository>;
  let runChunk: ReturnType<typeof vi.fn<CsvChunkParser['run']>>;
  let addToOutbox: ReturnType<typeof vi.fn<OutboxService['addMany']>>;
  let transaction: ReturnType<typeof vi.fn>;
  let service: ProductImportService;

  /** Everything recorded as progress, added up. */
  const progress = (): ImportProgress =>
    jobs.recordProgress.mock.calls.reduce<ImportProgress>(
      (sum, [, p]) => ({
        successRows: sum.successRows + p.successRows,
        failedRows: sum.failedRows + p.failedRows,
        errors: [...sum.errors, ...p.errors],
      }),
      { successRows: 0, failedRows: 0, errors: [] },
    );
  const insertedSkus = (): string[] =>
    products.insertMany.mock.calls.flatMap(([rows]) => rows.map(({ sku }) => sku));

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    // Like the database: inserts every product whose SKU is not taken yet.
    const taken = new Set<string>(['TAKEN-1']);
    products = {
      insertMany: vi.fn<ProductRepository['insertMany']>((rows: readonly NewProduct[]) =>
        Promise.resolve(
          rows
            .filter(({ sku }) => !taken.has(sku) && Boolean(taken.add(sku)))
            .map((row, i) =>
              Object.assign(new Product(), {
                id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
                sku: row.sku,
                name: row.name,
                pricePaise: row.pricePaise,
                active: true,
              }),
            ),
        ),
      ),
    };
    jobs = {
      create: vi.fn<ImportJobRepository['create']>(({ fileName, totalRows }) =>
        Promise.resolve(anImportJob({ fileName, totalRows })),
      ),
      findById: vi.fn<ImportJobRepository['findById']>(),
      recordProgress: vi.fn<ImportJobRepository['recordProgress']>().mockResolvedValue(undefined),
      finish: vi.fn<ImportJobRepository['finish']>().mockResolvedValue(undefined),
    };
    // The worker's own code, without the thread.
    runChunk = vi.fn<CsvChunkParser['run']>((lines: CsvLine[]) =>
      Promise.resolve(parseProductRows(lines)),
    );
    addToOutbox = vi.fn<OutboxService['addMany']>().mockResolvedValue(undefined);
    transaction = vi.fn((work: (m: EntityManager) => Promise<unknown>) => work(manager));
    service = new ProductImportService(
      products as unknown as ProductRepository,
      jobs,
      { run: runChunk, concurrency: 2 },
      { addMany: addToOutbox } as unknown as OutboxService,
      { transaction } as unknown as DataSource,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('start: checking the file', () => {
    it.each([
      ['no file', undefined, { problem: 'MISSING_FILE' }],
      [
        'a wrong header',
        { fileName: 'p.csv', content: 'sku,title,price,qty\nA,b,1,1' },
        { problem: 'WRONG_HEADER', expectedHeader: HEADER },
      ],
      [
        'only a header',
        { fileName: 'p.csv', content: `${HEADER}\n\n  \n` },
        { problem: 'NO_ROWS' },
      ],
      [
        'an empty file',
        { fileName: 'p.csv', content: '' },
        { problem: 'WRONG_HEADER', expectedHeader: HEADER },
      ],
    ])('refuses %s with 400 INVALID_IMPORT_FILE, creating no job', async (_case, file, details) => {
      const started = service.start(file);

      await expect(started).rejects.toBeInstanceOf(InvalidImportFileException);
      await expect(started).rejects.toMatchObject({ code: 'INVALID_IMPORT_FILE', details });
      expect(jobs.create).not.toHaveBeenCalled();
    });

    it('refuses more than 100,000 rows, saying the limit', async () => {
      const content = csv(...Array.from({ length: 100_001 }, () => 'A'));

      await expect(service.start({ fileName: 'p.csv', content })).rejects.toMatchObject({
        details: { problem: 'TOO_MANY_ROWS', maxRows: 100_000 },
      });
    });

    it('accepts the header in any case, with spaces, a byte order mark and Windows line ends', async () => {
      const content = `\uFEFF SKU , Name,PRICE, quantity\r\n${validRows(2).join('\r\n')}\r\n`;

      const { job } = await service.start({ fileName: 'excel.csv', content });

      expect(job.totalRows).toBe(2);
    });
  });

  describe('start: the job', () => {
    it('creates a RUNNING job counting the data rows, blank lines left out, and answers before any row is read', async () => {
      let parse = (): void => undefined;
      runChunk.mockImplementation(
        (lines) =>
          new Promise((resolve) => {
            parse = () => resolve(parseProductRows(lines));
          }),
      );

      const { job, finished } = await service.start({
        fileName: 'products.csv',
        content: csv('TEE-1,Tee,10,1', '', 'TEE-2,Tee,10,1'),
      });

      expect(jobs.create).toHaveBeenCalledWith({ fileName: 'products.csv', totalRows: 2 });
      expect(job).toMatchObject({ id: IMPORT_JOB_ID, status: ImportJobStatus.RUNNING });
      expect(products.insertMany).not.toHaveBeenCalled();
      parse();
      await finished;
      expect(insertedSkus()).toEqual(['TEE-1', 'TEE-2']);
    });

    it('sends the rows to the worker threads in chunks of 2,000, with their line numbers in the file', async () => {
      const { finished } = await service.start({
        fileName: 'p.csv',
        content: csv(...validRows(4500)),
      });
      await finished;

      expect(runChunk.mock.calls.map(([lines]) => [lines.length, lines[0]?.line])).toEqual([
        [2000, 2],
        [2000, 2002],
        [500, 4002],
      ]);
    });

    it('inserts the valid rows 500 at a time, each batch in its own transaction, prices in paise', async () => {
      const { finished } = await service.start({
        fileName: 'p.csv',
        content: csv(...validRows(1200)),
      });
      await finished;

      expect(products.insertMany.mock.calls.map(([rows]) => rows.length)).toEqual([500, 500, 200]);
      expect(products.insertMany.mock.calls[0]?.[0][0]).toEqual({
        sku: 'TEE-1',
        name: 'Tee 1',
        pricePaise: 49950,
        initialQuantity: 0,
      });
      expect(products.insertMany.mock.calls.every(([, m]) => m === manager)).toBe(true);
      expect(transaction).toHaveBeenCalledTimes(3);
    });

    it('writes one ProductUpdated per product added, with one write per batch, in its transaction', async () => {
      const { finished } = await service.start({
        fileName: 'p.csv',
        content: csv(...validRows(600)),
      });
      await finished;

      expect(addToOutbox.mock.calls.map(([m, events]) => [m === manager, events.length])).toEqual([
        [true, 500],
        [true, 100],
      ]);
      expect(addToOutbox.mock.calls[0]?.[1][0]).toMatchObject({
        eventType: EventType.PRODUCT_UPDATED,
        payload: { sku: 'TEE-1', name: 'Tee 1', price: 499.5, active: true },
      });
    });

    it('counts every row once: added, refused by the rules, or refused for a SKU already taken', async () => {
      const { finished } = await service.start({
        fileName: 'p.csv',
        content: csv(
          'TEE-1,Tee,10,1',
          'bad sku,Tee,10,1',
          'TAKEN-1,Tee,10,1',
          'TEE-1,Again,10,1',
          'TEE-2,Tee,10,1',
        ),
      });
      await finished;

      expect(progress()).toEqual({
        successRows: 2,
        failedRows: 3,
        errors: expect.arrayContaining([
          { line: 3, message: expect.stringContaining('sku may contain only') as string },
          { line: 4, message: 'sku TAKEN-1 already exists' },
          { line: 5, message: 'sku TEE-1 already exists' },
        ]) as ImportProgress['errors'],
      });
      expect(jobs.finish).toHaveBeenCalledExactlyOnceWith(
        IMPORT_JOB_ID,
        ImportJobStatus.COMPLETED,
        null,
      );
    });

    it('records each batch’s progress in the transaction that adds its rows', async () => {
      const { finished } = await service.start({
        fileName: 'p.csv',
        content: csv(...validRows(600)),
      });
      await finished;

      expect(
        jobs.recordProgress.mock.calls
          .filter(([, , m]) => m === manager)
          .map(([, p]) => p.successRows),
      ).toEqual([500, 100]);
    });

    it('keeps the details of the first 1,000 refused rows, but counts them all', async () => {
      const { finished } = await service.start({
        fileName: 'p.csv',
        content: csv(...Array.from({ length: 1500 }, (_, i) => `bad sku ${i},Tee,10,1`)),
      });
      await finished;

      expect(progress().failedRows).toBe(1500);
      expect(progress().errors).toHaveLength(1000);
    });

    it('keeps only as many chunks parsing as the parser runs at once, starting the next as one is used', async () => {
      const started: number[] = [];
      const finish: (() => void)[] = [];
      runChunk.mockImplementation(
        (lines) =>
          new Promise((resolve) => {
            started.push(lines[0]?.line ?? 0);
            finish.push(() => resolve(parseProductRows(lines)));
          }),
      );

      const { finished } = await service.start({
        fileName: 'p.csv',
        content: csv(...validRows(8000)),
      });

      // concurrency 2: chunks 1 and 2 start; the rest wait.
      expect(started).toEqual([2, 2002]);
      finish[0]?.();
      await vi.waitFor(() => expect(started).toEqual([2, 2002, 4002]));
      finish[1]?.();
      await vi.waitFor(() => expect(started).toEqual([2, 2002, 4002, 6002]));
      finish[2]?.();
      finish[3]?.();
      await finished;
      expect(insertedSkus()).toHaveLength(8000);
    });

    it('adds the rows in file order even when a later chunk is parsed first', async () => {
      runChunk.mockImplementation(async (lines) => {
        // The first chunk takes longest.
        await new Promise((resolve) => setTimeout(resolve, lines[0]?.line === 2 ? 20 : 0));
        return parseProductRows(lines);
      });

      const { finished } = await service.start({
        fileName: 'p.csv',
        content: csv(...validRows(2000), 'TEE-1,Duplicate in the second chunk,10,1'),
      });
      await finished;

      expect(progress().errors).toEqual([{ line: 2002, message: 'sku TEE-1 already exists' }]);
    });

    it('marks the job FAILED with the reason when the import breaks, keeping what was added', async () => {
      // The first batch goes in; the second meets a dead connection.
      const insertLikeTheDatabase = products.insertMany.getMockImplementation();
      products.insertMany
        .mockImplementationOnce(
          (rows, m) => insertLikeTheDatabase?.(rows, m) ?? Promise.resolve([]),
        )
        .mockRejectedValueOnce(new Error('connection terminated'));

      const { finished } = await service.start({
        fileName: 'p.csv',
        content: csv(...validRows(600)),
      });

      await expect(finished).resolves.toBeUndefined();
      expect(progress().successRows).toBe(500);
      expect(jobs.finish).toHaveBeenCalledExactlyOnceWith(
        IMPORT_JOB_ID,
        ImportJobStatus.FAILED,
        'connection terminated',
      );
      expect(Logger.prototype.error).toHaveBeenCalled();
    });

    it('marks the job FAILED when a worker thread fails', async () => {
      runChunk.mockRejectedValue(new Error('worker crashed'));

      const { finished } = await service.start({
        fileName: 'p.csv',
        content: csv(...validRows(3)),
      });
      await finished;

      expect(jobs.finish).toHaveBeenCalledWith(
        IMPORT_JOB_ID,
        ImportJobStatus.FAILED,
        'worker crashed',
      );
    });
  });

  describe('getJob', () => {
    it('returns the job', async () => {
      const job = anImportJob();
      jobs.findById.mockResolvedValue(job);

      await expect(service.getJob(IMPORT_JOB_ID)).resolves.toBe(job);
    });

    it('throws IMPORT_JOB_NOT_FOUND when it does not exist', async () => {
      jobs.findById.mockResolvedValue(null);

      await expect(service.getJob(IMPORT_JOB_ID)).rejects.toBeInstanceOf(
        ImportJobNotFoundException,
      );
    });
  });
});
