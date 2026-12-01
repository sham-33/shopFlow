import { CsvImportParser, readCsvImportParser } from '../../src/config/import.config.js';

describe('readCsvImportParser', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('uses worker threads when CSV_IMPORT_PARSER is not set', () => {
    vi.stubEnv('CSV_IMPORT_PARSER', '');

    expect(readCsvImportParser()).toBe(CsvImportParser.WORKERS);
  });

  it.each([
    ['workers', CsvImportParser.WORKERS],
    ['main-thread', CsvImportParser.MAIN_THREAD],
  ])('reads CSV_IMPORT_PARSER=%s', (value, parser) => {
    vi.stubEnv('CSV_IMPORT_PARSER', value);

    expect(readCsvImportParser()).toBe(parser);
  });

  it('refuses an unknown parser, naming the ones it knows', () => {
    vi.stubEnv('CSV_IMPORT_PARSER', 'gpu');

    expect(() => readCsvImportParser()).toThrow(
      'CSV_IMPORT_PARSER must be "workers" or "main-thread", got "gpu"',
    );
  });
});
