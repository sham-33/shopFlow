// The worker-thread entry of InvoicePdfPool. Built as its own file next to
// main.js (see apps/payment-service/rspack.config.mjs).
import { rename, writeFile } from 'node:fs/promises';
import { threadId } from 'node:worker_threads';
import { type InvoiceData, renderInvoicePdf } from './invoice-document.js';

export interface InvoiceTask {
  readonly invoice: InvoiceData;
  /** Where to write the PDF; an older file there is replaced. */
  readonly filePath: string;
}

export interface InvoiceResult {
  readonly bytes: number;
}

/**
 * Draws the invoice and writes it. The PDF goes to a temporary file first and
 * is then renamed, so a download never sees half a file.
 */
export default async function writeInvoicePdf({
  invoice,
  filePath,
}: InvoiceTask): Promise<InvoiceResult> {
  const pdf = await renderInvoicePdf(invoice);
  const partial = `${filePath}.${process.pid}-${threadId}.partial`;
  await writeFile(partial, pdf);
  await rename(partial, filePath);
  return { bytes: pdf.length };
}
