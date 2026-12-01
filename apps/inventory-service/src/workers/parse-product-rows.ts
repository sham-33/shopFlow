import { plainToInstance } from 'class-transformer';
import { validateSync, type ValidationError } from 'class-validator';
import { parse } from 'csv-parse/sync';
import type { CsvLine } from '../domain/product-csv.js';
import { CreateProductDto } from '../dto/create-product.dto.js';

/** A row that passed the same rules as POST /api/v1/products. Price in rupees, as written. */
export interface ParsedProduct {
  readonly line: number;
  readonly sku: string;
  readonly name: string;
  readonly price: number;
  readonly quantity: number;
}

export interface RowError {
  readonly line: number;
  readonly message: string;
}

export interface ParsedChunk {
  readonly products: ParsedProduct[];
  readonly errors: RowError[];
}

/** The columns, in order: PRODUCT_CSV_HEADER. */
const COLUMNS = ['sku', 'name', 'price', 'quantity'] as const;

/** The CSV column for each CreateProductDto field, so messages name what the user wrote. */
const COLUMN_OF: Readonly<Record<string, string>> = { initialQuantity: 'quantity' };

/**
 * Parses and validates product rows: `sku,name,price,quantity`. Pure work,
 * run in a worker thread: plain data in, plain data out.
 *
 * Each line is parsed on its own, so a broken quote spoils only its own line.
 * Rows are checked with CreateProductDto, the class POST /api/v1/products
 * validates, so an import accepts exactly what the API accepts.
 */
export function parseProductRows(lines: readonly CsvLine[]): ParsedChunk {
  const products: ParsedProduct[] = [];
  const errors: RowError[] = [];
  for (const { line, text } of lines) {
    const problem = (message: string): void => {
      errors.push({ line, message });
    };
    let fields: string[];
    try {
      fields = parse(text, { trim: true })[0] ?? [];
    } catch (error) {
      problem(`not valid CSV: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    if (fields.length !== COLUMNS.length) {
      problem(`expected ${COLUMNS.length} columns (${COLUMNS.join(',')}), got ${fields.length}`);
      continue;
    }
    const missing = COLUMNS.filter((_, i) => fields[i] === '');
    if (missing.length > 0) {
      problem(`${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} required`);
      continue;
    }
    const [sku = '', name = '', price = '', quantity = ''] = fields;
    const dto = plainToInstance(CreateProductDto, {
      sku,
      name,
      price: toNumber(price),
      initialQuantity: toNumber(quantity),
    });
    const failures = validateSync(dto, { forbidUnknownValues: true });
    if (failures.length > 0) {
      problem(failures.map(describe).join('; '));
      continue;
    }
    products.push({
      line,
      sku: dto.sku,
      name: dto.name,
      price: dto.price,
      quantity: dto.initialQuantity,
    });
  }
  return { products, errors };
}

/** Text that is not a number becomes NaN, which validation then refuses. */
function toNumber(text: string): number {
  return Number(text);
}

function describe({ property, constraints }: ValidationError): string {
  const column = COLUMN_OF[property] ?? property;
  return Object.values(constraints ?? {})
    .map((message) => message.replace(property, column))
    .join(', ');
}
