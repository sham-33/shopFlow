import { WorkerPool } from '@app/common';
import { Inject, Injectable } from '@nestjs/common';
import { INVOICE_WORKER_MIN_THREADS } from '../constants.js';
import type { InvoiceResult, InvoiceTask } from './invoice-pdf.worker.js';

export interface InvoicePdfPoolOptions {
  /** The worker file to load in each thread. */
  readonly filename: string;
  /** Node options for the threads; tests pass `--import tsx` to run the TypeScript source. */
  readonly execArgv?: string[];
}

/** Injection token for InvoicePdfPoolOptions. */
export const INVOICE_PDF_POOL_OPTIONS = Symbol('INVOICE_PDF_POOL_OPTIONS');

/** Worker threads that draw invoice PDFs and write them to INVOICE_DIR. */
@Injectable()
export class InvoicePdfPool extends WorkerPool<InvoiceTask, InvoiceResult> {
  constructor(@Inject(INVOICE_PDF_POOL_OPTIONS) options: InvoicePdfPoolOptions) {
    super({ ...options, minThreads: INVOICE_WORKER_MIN_THREADS });
  }
}
