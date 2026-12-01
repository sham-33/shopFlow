import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { InvoiceData } from '../../src/workers/invoice-document.js';
import { InvoicePdfPool } from '../../src/workers/invoice-pdf.pool.js';

const invoice: InvoiceData = {
  paymentId: 'c3a1b2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
  orderId: '0b5a1f9e-3c2d-4e8f-9a7b-6c5d4e3f2a1b',
  customerId: '11111111-1111-4111-8111-111111111111',
  method: 'CARD',
  currency: 'INR',
  paidAt: '2026-12-01T09:30:00.000Z',
  lines: [{ sku: 'TEE-1', name: 'Tee', quantity: 1, unitPricePaise: 49950 }],
  subtotalPaise: 49950,
  discountPaise: 0,
  couponCode: null,
  totalPaise: 49950,
};

describe('InvoicePdfPool', () => {
  let pool: InvoicePdfPool;
  let dir: string;

  beforeAll(async () => {
    // The real pool, running the TypeScript worker through tsx (see CsvWorkerPool's test).
    vi.stubEnv('TSX_TSCONFIG_PATH', 'tsconfig.spec.json');
    pool = new InvoicePdfPool({
      filename: join(import.meta.dirname, '../../src/workers/invoice-pdf.worker.ts'),
      execArgv: ['--import', 'tsx'],
    });
    dir = await mkdtemp(join(tmpdir(), 'invoices-'));
  });

  afterAll(async () => {
    await pool.onModuleDestroy();
    await rm(dir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  it('draws the invoice in a worker thread and writes it, leaving no partial file', async () => {
    const filePath = join(dir, 'one.pdf');

    const { bytes } = await pool.run({ invoice, filePath });

    const pdf = await readFile(filePath);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBe(bytes);
    expect(await readdir(dir)).toEqual(['one.pdf']);
  });

  it('replaces an older file at the same place', async () => {
    const filePath = join(dir, 'again.pdf');
    await writeFile(filePath, 'old');

    await pool.run({ invoice, filePath });

    expect((await readFile(filePath)).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('fails when the folder does not exist', async () => {
    await expect(pool.run({ invoice, filePath: join(dir, 'missing', 'x.pdf') })).rejects.toThrow(
      'ENOENT',
    );
  });
});
