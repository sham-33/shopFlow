import { resolve } from 'node:path';
import { readEnv } from '@app/common';
import { LOCAL_INVOICE_DIR } from '../constants.js';

/** Injection token for the invoice folder: an absolute path. */
export const INVOICE_DIR = Symbol('INVOICE_DIR');

/**
 * INVOICE_DIR: the folder invoice PDFs are written to, a mounted volume in
 * Kubernetes. Outside production it defaults to var/invoices under the
 * working folder; production must set it.
 */
export function readInvoiceDir(): string {
  return resolve(readEnv('INVOICE_DIR', { devDefault: LOCAL_INVOICE_DIR }));
}
