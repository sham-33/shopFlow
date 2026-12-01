import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Piscina } from 'piscina';
import { CSV_WORKER_MIN_THREADS } from '../constants.js';
import type { CsvLine } from '../domain/product-csv.js';
import type { ParsedChunk } from './parse-product-rows.js';

export interface CsvWorkerPoolOptions {
  /** The worker file to load in each thread. */
  readonly filename: string;
  /** Node options for the threads; tests pass `--import tsx` to run the TypeScript source. */
  readonly execArgv?: string[];
}

/** Injection token for CsvWorkerPoolOptions. */
export const CSV_WORKER_POOL_OPTIONS = Symbol('CSV_WORKER_POOL_OPTIONS');

/**
 * The built worker, next to main.js. rspack leaves import.meta.dirname as it
 * is (it does rewrite import.meta.url), so in the bundle this is main.js's folder.
 */
export function builtCsvWorkerFile(): string {
  return join(import.meta.dirname, 'workers', 'csv-import.worker.js');
}

/**
 * Worker threads that parse and validate CSV chunks (docs/plan.md, section 8),
 * so a large import never blocks the event loop that serves the API and
 * Kafka. Workers do pure work only: plain data in, plain data out; they open
 * no database or Kafka connections. One core is left for the main thread.
 */
@Injectable()
export class CsvWorkerPool implements OnModuleDestroy {
  private readonly pool: Piscina<CsvLine[], ParsedChunk>;

  constructor(@Inject(CSV_WORKER_POOL_OPTIONS) { filename, execArgv }: CsvWorkerPoolOptions) {
    this.pool = new Piscina({
      filename,
      execArgv,
      minThreads: CSV_WORKER_MIN_THREADS,
      maxThreads: Math.max(CSV_WORKER_MIN_THREADS, availableParallelism() - 1),
    });
  }

  /** The most chunks parsed at the same time. */
  public get maxThreads(): number {
    return this.pool.maxThreads;
  }

  public run(lines: CsvLine[]): Promise<ParsedChunk> {
    return this.pool.run(lines);
  }

  public async onModuleDestroy(): Promise<void> {
    await this.pool.destroy();
  }
}
