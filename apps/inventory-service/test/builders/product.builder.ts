import { ImportJobStatus } from '../../src/domain/enums.js';
import { ImportJob } from '../../src/entities/import-job.entity.js';
import { Product } from '../../src/entities/product.entity.js';
import { Stock } from '../../src/entities/stock.entity.js';

export const PRODUCT_ID = '33444446-505d-4aaf-b42a-5cbc575a9783';

/**
 * A product with its stock, as the repository returns it. Override only the
 * fields a test cares about:
 *
 * @example
 * aProduct({ active: false }, { availableQty: 0 })
 */
export function aProduct(overrides: Partial<Product> = {}, stock: Partial<Stock> = {}): Product {
  const product = Object.assign(new Product(), {
    id: PRODUCT_ID,
    sku: 'TSHIRT-RED-M',
    name: 'Red T-shirt (M)',
    pricePaise: 49950,
    active: true,
    createdAt: new Date('2026-11-23T10:00:00.000Z'),
    updatedAt: new Date('2026-11-23T10:00:00.000Z'),
    ...overrides,
  });
  product.stock = Object.assign(new Stock(), {
    productId: product.id,
    availableQty: 10,
    reservedQty: 0,
    version: 1,
    ...stock,
  });
  return product;
}

export const IMPORT_JOB_ID = '1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f';

/** A RUNNING import of 3 rows, nothing handled yet. */
export function anImportJob(overrides: Partial<ImportJob> = {}): ImportJob {
  return Object.assign(new ImportJob(), {
    id: IMPORT_JOB_ID,
    fileName: 'products.csv',
    status: ImportJobStatus.RUNNING,
    totalRows: 3,
    successRows: 0,
    failedRows: 0,
    errors: [],
    failureReason: null,
    createdAt: new Date('2026-11-30T10:00:00.000Z'),
    updatedAt: new Date('2026-11-30T10:00:00.000Z'),
    finishedAt: null,
    ...overrides,
  });
}
