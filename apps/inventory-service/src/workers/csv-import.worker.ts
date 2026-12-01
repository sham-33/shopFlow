// The worker-thread entry of CsvWorkerPool. Built as its own file next to
// main.js (see apps/inventory-service/rspack.config.mjs). Decorators on the
// DTO it validates with need reflect-metadata, which Nest loads only on the
// main thread.
import 'reflect-metadata';
import type { CsvLine } from '../domain/product-csv.js';
import { type ParsedChunk, parseProductRows } from './parse-product-rows.js';

/** Piscina calls the default export with each task. */
export default function parseCsvChunk(lines: CsvLine[]): ParsedChunk {
  return parseProductRows(lines);
}
