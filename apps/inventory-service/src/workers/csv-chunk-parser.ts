import type { CsvLine } from '../domain/product-csv.js';
import type { ParsedChunk } from './parse-product-rows.js';

/**
 * Parses and validates chunks of CSV lines for the bulk import. Two
 * implementations: CsvWorkerPool (worker threads, the default) and
 * MainThreadCsvParser (for comparing; CSV_IMPORT_PARSER=main-thread).
 */
export interface CsvChunkParser {
  /** How many chunks it parses at the same time; the import keeps that many in flight. */
  readonly concurrency: number;
  run(lines: CsvLine[]): Promise<ParsedChunk>;
}

/** Injection token for CsvChunkParser. */
export const CSV_CHUNK_PARSER = Symbol('CSV_CHUNK_PARSER');
