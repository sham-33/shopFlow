import { MAX_IMPORT_ROWS, PRODUCT_CSV_HEADER } from '../constants.js';
import { InvalidImportFileException } from '../exceptions/invalid-import-file.exception.js';
import { ImportFileProblem } from './enums.js';

/** One data line of a product CSV, with its line number in the file (the header is line 1). */
export interface CsvLine {
  readonly line: number;
  readonly text: string;
}

/**
 * Splits a product CSV into its data lines, after checking the header. Cheap
 * enough for the main thread: the parsing and validation of each line happen
 * in the worker threads. One product per line: a quoted cell cannot hold a
 * line break. Blank lines are skipped and not counted.
 */
export function readProductCsv(content: string): CsvLine[] {
  const [header = '', ...rest] = content.split(/\r?\n/);
  // trim() also drops the byte order mark Excel puts before a UTF-8 CSV.
  const normalised = header
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .join(',');
  if (normalised !== PRODUCT_CSV_HEADER) {
    throw new InvalidImportFileException(ImportFileProblem.WRONG_HEADER, {
      expectedHeader: PRODUCT_CSV_HEADER,
    });
  }
  const lines: CsvLine[] = [];
  rest.forEach((text, index) => {
    if (text.trim() !== '') {
      lines.push({ line: index + 2, text });
    }
  });
  if (lines.length === 0) {
    throw new InvalidImportFileException(ImportFileProblem.NO_ROWS);
  }
  if (lines.length > MAX_IMPORT_ROWS) {
    throw new InvalidImportFileException(ImportFileProblem.TOO_MANY_ROWS, {
      maxRows: MAX_IMPORT_ROWS,
    });
  }
  return lines;
}
