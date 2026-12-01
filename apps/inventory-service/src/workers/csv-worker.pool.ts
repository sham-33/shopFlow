import { WorkerPool } from '@app/common';
import { Inject, Injectable } from '@nestjs/common';
import { CSV_WORKER_MIN_THREADS } from '../constants.js';
import type { CsvLine } from '../domain/product-csv.js';
import type { CsvChunkParser } from './csv-chunk-parser.js';
import type { ParsedChunk } from './parse-product-rows.js';

export interface CsvWorkerPoolOptions {
  /** The worker file to load in each thread. */
  readonly filename: string;
  /** Node options for the threads; tests pass `--import tsx` to run the TypeScript source. */
  readonly execArgv?: string[];
}

/** Injection token for CsvWorkerPoolOptions. */
export const CSV_WORKER_POOL_OPTIONS = Symbol('CSV_WORKER_POOL_OPTIONS');

/** Worker threads that parse and validate CSV chunks for the bulk import. */
@Injectable()
export class CsvWorkerPool extends WorkerPool<CsvLine[], ParsedChunk> implements CsvChunkParser {
  constructor(@Inject(CSV_WORKER_POOL_OPTIONS) options: CsvWorkerPoolOptions) {
    super({ ...options, minThreads: CSV_WORKER_MIN_THREADS });
  }

  /** One chunk per thread at a time. */
  public get concurrency(): number {
    return this.maxThreads;
  }
}
