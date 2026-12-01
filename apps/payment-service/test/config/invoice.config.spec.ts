import { join } from 'node:path';
import { readInvoiceDir } from '../../src/config/invoice.config.js';

describe('readInvoiceDir', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('uses INVOICE_DIR as an absolute path', () => {
    vi.stubEnv('INVOICE_DIR', 'data/pdf');

    expect(readInvoiceDir()).toBe(join(process.cwd(), 'data/pdf'));
  });

  it('writes to var/invoices outside production when it is not set', () => {
    vi.stubEnv('INVOICE_DIR', '');
    vi.stubEnv('NODE_ENV', 'development');

    expect(readInvoiceDir()).toBe(join(process.cwd(), 'var/invoices'));
  });

  it('refuses to start in production without it', () => {
    vi.stubEnv('INVOICE_DIR', '');
    vi.stubEnv('NODE_ENV', 'production');

    expect(() => readInvoiceDir()).toThrow('Missing required environment variable INVOICE_DIR');
  });
});
