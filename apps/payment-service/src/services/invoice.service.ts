import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { INVOICE_DIR } from '../config/invoice.config.js';
import { INVOICE_CATCH_UP_BATCH } from '../constants.js';
import { InvoiceUnavailableReason, PaymentStatus } from '../domain/enums.js';
import type { Payment } from '../entities/payment.entity.js';
import { InvoiceNotFoundException } from '../exceptions/invoice-not-found.exception.js';
import { PaymentNotFoundException } from '../exceptions/payment-not-found.exception.js';
import { toInvoiceData } from '../mappers/invoice.mapper.js';
import { PAYMENT_REPOSITORY, type PaymentRepository } from '../repository/payment.repository.js';
import { InvoicePdfPool } from '../workers/invoice-pdf.pool.js';

export interface InvoiceFile {
  /** The name to download it under. */
  fileName: string;
  content: Buffer;
}

/** Statuses of a payment that was charged, so it has an invoice. */
const PAID = [PaymentStatus.COMPLETED, PaymentStatus.REFUNDED];

/**
 * Invoice PDFs (docs/plan.md, section 8.3). A worker thread draws each one
 * and writes it to INVOICE_DIR; the main thread records the file on the
 * payment. An invoice that was not written, because the service stopped
 * or drawing failed, is drawn again when the service starts.
 */
@Injectable()
export class InvoiceService implements OnApplicationBootstrap {
  private readonly logger = new Logger(InvoiceService.name);
  private readonly drawing = new Map<string, Promise<boolean>>();

  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: PaymentRepository,
    private readonly pool: InvoicePdfPool,
    @Inject(INVOICE_DIR) private readonly dir: string,
  ) {}

  /**
   * Draws the payment's invoice and records its file. Never throws: a failure
   * is logged, and the invoice is drawn again at the next start.
   *
   * @returns whether the invoice is written.
   */
  public create(payment: Payment): Promise<boolean> {
    const running = this.drawing.get(payment.id);
    if (running) {
      return running;
    }
    const drawn = this.draw(payment).finally(() => this.drawing.delete(payment.id));
    this.drawing.set(payment.id, drawn);
    return drawn;
  }

  /** Catches up in the background, so a long backlog never holds up the start. */
  public onApplicationBootstrap(): void {
    void this.catchUp();
  }

  /**
   * Draws the invoices that paid payments are missing, round after round
   * while rounds come back full. A round with a failure ends it, so a broken
   * invoice is not tried forever.
   *
   * @returns how many invoices were written.
   */
  public async catchUp(): Promise<number> {
    let written = 0;
    for (;;) {
      const missing = await this.payments.findPaidWithoutInvoice(INVOICE_CATCH_UP_BATCH);
      const results = await Promise.all(missing.map((payment) => this.create(payment)));
      const done = results.filter(Boolean).length;
      written += done;
      if (missing.length < INVOICE_CATCH_UP_BATCH || done < missing.length) {
        if (written > 0) {
          this.logger.log(`Caught up on ${written} missing invoice(s)`);
        }
        return written;
      }
    }
  }

  /** The payment's invoice PDF, for download. */
  public async read(paymentId: string): Promise<InvoiceFile> {
    const payment = await this.payments.findById(paymentId);
    if (!payment) {
      throw new PaymentNotFoundException(paymentId);
    }
    if (!PAID.includes(payment.status)) {
      throw new InvoiceNotFoundException(paymentId, InvoiceUnavailableReason.NOT_PAID);
    }
    const { invoicePath } = payment;
    if (!invoicePath) {
      throw new InvoiceNotFoundException(paymentId, InvoiceUnavailableReason.NOT_GENERATED_YET);
    }
    const fileName = `invoice-${payment.orderId}.pdf`;
    try {
      return { fileName, content: await readFile(join(this.dir, invoicePath)) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
    }
    // This folder does not have the file: another pod of the service drew it
    // into its own folder, or the volume is new. Drawing takes milliseconds,
    // so draw it here and give it.
    if (!(await this.create(payment))) {
      throw new InvoiceNotFoundException(paymentId, InvoiceUnavailableReason.NOT_GENERATED_YET);
    }
    return { fileName, content: await readFile(join(this.dir, invoicePath)) };
  }

  private async draw(payment: Payment): Promise<boolean> {
    const fileName = `${payment.id}.pdf`;
    try {
      await mkdir(this.dir, { recursive: true });
      const { bytes } = await this.pool.run({
        invoice: toInvoiceData(payment),
        filePath: join(this.dir, fileName),
      });
      await this.payments.setInvoicePath(payment.id, fileName);
      this.logger.log(`Invoice of payment ${payment.id} written (${bytes} bytes)`);
      return true;
    } catch (error) {
      this.logger.error(
        `Could not create the invoice of payment ${payment.id}: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      return false;
    }
  }
}
