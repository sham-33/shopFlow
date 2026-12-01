/** Where the bulk import parses its CSV chunks. */
export enum CsvImportParser {
  /** Worker threads: the event loop stays free for the API and Kafka. The default. */
  WORKERS = 'workers',
  /** The main thread, one chunk at a time: only for comparing (npm run bench:import). */
  MAIN_THREAD = 'main-thread',
}

/** CSV_IMPORT_PARSER: `workers` (the default) or `main-thread`. */
export function readCsvImportParser(): CsvImportParser {
  const value = process.env.CSV_IMPORT_PARSER || CsvImportParser.WORKERS;
  if (!(Object.values(CsvImportParser) as string[]).includes(value)) {
    throw new Error(`CSV_IMPORT_PARSER must be "workers" or "main-thread", got "${value}"`);
  }
  return value as CsvImportParser;
}
