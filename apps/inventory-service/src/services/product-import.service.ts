import { rupeesToPaise } from '@app/common';
import { createEvent, EventType } from '@app/contracts';
import { currentEventContext, OutboxService } from '@app/messaging';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import {
  IMPORT_CHUNK_ROWS,
  IMPORT_INSERT_BATCH_ROWS,
  MAX_IMPORT_ERRORS_KEPT,
} from '../constants.js';
import { ImportFileProblem, ImportJobStatus } from '../domain/enums.js';
import { type CsvLine, readProductCsv } from '../domain/product-csv.js';
import type { ImportJob, ImportRowError } from '../entities/import-job.entity.js';
import { ImportJobNotFoundException } from '../exceptions/import-job-not-found.exception.js';
import { InvalidImportFileException } from '../exceptions/invalid-import-file.exception.js';
import { toProductUpdatedPayload } from '../mappers/product-event.mapper.js';
import {
  IMPORT_JOB_REPOSITORY,
  type ImportJobRepository,
} from '../repository/import-job.repository.js';
import { PRODUCT_REPOSITORY, type ProductRepository } from '../repository/product.repository.js';
import { CSV_CHUNK_PARSER, type CsvChunkParser } from '../workers/csv-chunk-parser.js';
import type { ParsedChunk, ParsedProduct } from '../workers/parse-product-rows.js';

/** An uploaded CSV, decoded as UTF-8. */
export interface ImportFile {
  fileName: string;
  content: string;
}

export interface StartedImport {
  job: ImportJob;
  /** Settles when the import ends, either way; it never rejects. */
  finished: Promise<void>;
}

/**
 * CSV bulk import of products (docs/plan.md, section 8.2). The request gets
 * its job at once; the rows are parsed and validated by worker threads (the
 * CsvChunkParser) while the main thread inserts the valid ones and records
 * the progress.
 */
@Injectable()
export class ProductImportService {
  private readonly logger = new Logger(ProductImportService.name);

  constructor(
    @Inject(PRODUCT_REPOSITORY) private readonly products: ProductRepository,
    @Inject(IMPORT_JOB_REPOSITORY) private readonly jobs: ImportJobRepository,
    @Inject(CSV_CHUNK_PARSER) private readonly parser: CsvChunkParser,
    private readonly outbox: OutboxService,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Checks the file (header, size), saves a RUNNING job and starts the import
   * in the background. A bad file is refused here, before any job exists.
   */
  public async start(file: ImportFile | undefined): Promise<StartedImport> {
    if (!file) {
      throw new InvalidImportFileException(ImportFileProblem.MISSING_FILE);
    }
    const lines = readProductCsv(file.content);
    const job = await this.jobs.create({
      fileName: file.fileName,
      totalRows: lines.length,
    });
    this.logger.log(`Import ${job.id} of ${file.fileName}: ${lines.length} rows`);
    return { job, finished: this.run(job.id, lines) };
  }

  public async getJob(id: string): Promise<ImportJob> {
    const job = await this.jobs.findById(id);
    if (!job) {
      throw new ImportJobNotFoundException(id);
    }
    return job;
  }

  private async run(jobId: string, lines: readonly CsvLine[]): Promise<void> {
    const startedAt = Date.now();
    const errors = new ErrorList();
    try {
      // At most `concurrency` chunks are parsing at once: the next starts
      // as one is used. Results are inserted in file order, so of two rows
      // with one SKU the first wins.
      const chunks = chunk(lines, IMPORT_CHUNK_ROWS);
      const parsing: Promise<ParsedChunk>[] = [];
      const startNext = (): void => {
        const next = chunks[parsing.length];
        if (next) {
          const parsed = this.parser.run(next);
          // A failure is handled where the chunk is awaited, not as an unhandled rejection.
          parsed.catch(() => undefined);
          parsing.push(parsed);
        }
      };
      for (let i = 0; i < this.parser.concurrency; i += 1) {
        startNext();
      }
      let added = 0;
      for (let i = 0; i < chunks.length; i += 1) {
        const { products, errors: invalid } = await (parsing[i] as Promise<ParsedChunk>);
        startNext();
        for (const batch of chunk(products, IMPORT_INSERT_BATCH_ROWS)) {
          added += await this.dataSource.transaction((manager) =>
            this.insertBatch(jobId, batch, errors, manager),
          );
        }
        if (invalid.length > 0) {
          await this.jobs.recordProgress(jobId, {
            successRows: 0,
            failedRows: invalid.length,
            errors: errors.keep(invalid),
          });
        }
      }
      await this.jobs.finish(jobId, ImportJobStatus.COMPLETED, null);
      this.logger.log(
        `Import ${jobId} done in ${Date.now() - startedAt} ms: ${added} added, ${lines.length - added} refused`,
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Import ${jobId} failed: ${reason}`,
        error instanceof Error ? error.stack : undefined,
      );
      await this.jobs.finish(jobId, ImportJobStatus.FAILED, reason).catch(() => undefined);
    }
  }

  /**
   * Adds one batch, its ProductUpdated events and its progress in one
   * transaction, so the job never counts rows that were not committed.
   * Returns how many rows were added.
   */
  private async insertBatch(
    jobId: string,
    batch: readonly ParsedProduct[],
    errors: ErrorList,
    manager: EntityManager,
  ): Promise<number> {
    const inserted = await this.products.insertMany(
      batch.map(({ sku, name, price, quantity }) => ({
        sku,
        name,
        pricePaise: rupeesToPaise(price),
        initialQuantity: quantity,
      })),
      manager,
    );
    // The database inserts the first row of each free SKU, in batch order.
    const insertedSkus = new Set(inserted.map(({ sku }) => sku));
    const refused: ImportRowError[] = [];
    for (const { line, sku } of batch) {
      if (!insertedSkus.delete(sku)) {
        refused.push({ line, message: `sku ${sku} already exists` });
      }
    }
    await this.outbox.addMany(
      manager,
      inserted.map((product) =>
        createEvent(
          EventType.PRODUCT_UPDATED,
          toProductUpdatedPayload(product),
          currentEventContext(),
        ),
      ),
    );
    await this.jobs.recordProgress(
      jobId,
      {
        successRows: inserted.length,
        failedRows: refused.length,
        errors: errors.keep(refused),
      },
      manager,
    );
    return inserted.length;
  }
}

/** Keeps the details of the first MAX_IMPORT_ERRORS_KEPT refused rows of one import. */
class ErrorList {
  private kept = 0;

  /** The part of `errors` that still fits. */
  public keep(errors: readonly ImportRowError[]): ImportRowError[] {
    const room = Math.max(0, MAX_IMPORT_ERRORS_KEPT - this.kept);
    const fitting = errors.slice(0, room);
    this.kept += fitting.length;
    return fitting;
  }
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    chunks.push(items.slice(start, start + size));
  }
  return chunks;
}
