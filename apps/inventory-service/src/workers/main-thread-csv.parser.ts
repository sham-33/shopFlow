import type { CsvLine } from '../domain/product-csv.js';
import type { CsvChunkParser } from './csv-chunk-parser.js';
import { type ParsedChunk, parseProductRows } from './parse-product-rows.js';

/**
 * Parses on the main thread, one chunk at a time between inserts: what the
 * import would do without worker threads. Kept to measure the difference
 * (CSV_IMPORT_PARSER=main-thread); while a chunk is parsed, nothing else on
 * the event loop runs.
 */
export class MainThreadCsvParser implements CsvChunkParser {
  public readonly concurrency = 1;

  public run(lines: CsvLine[]): Promise<ParsedChunk> {
    return Promise.resolve(parseProductRows(lines));
  }
}
