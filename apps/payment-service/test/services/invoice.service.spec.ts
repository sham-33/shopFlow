import { access, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import type { Mocked } from 'vitest';
import { PaymentStatus } from '../../src/domain/enums.js';
import { InvoiceNotFoundException } from '../../src/exceptions/invoice-not-found.exception.js';
import { PaymentNotFoundException } from '../../src/exceptions/payment-not-found.exception.js';
import type { PaymentRepository } from '../../src/repository/payment.repository.js';
import { InvoiceService } from '../../src/services/invoice.service.js';
import type { InvoicePdfPool } from '../../src/workers/invoice-pdf.pool.js';
import type { InvoiceTask } from '../../src/workers/invoice-pdf.worker.js';
import { ORDER_ID, PAYMENT_ID, aPayment } from '../builders/payment.builder.js';

describe('InvoiceService', () => {
  let dir: string;
  let payments: Mocked<
    Pick<PaymentRepository, 'findById' | 'setInvoicePath' | 'findPaidWithoutInvoice'>
  >;
  let runTask: ReturnType<typeof vi.fn<InvoicePdfPool['run']>>;
  let service: InvoiceService;

  beforeEach(async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    dir = join(await mkdtemp(join(tmpdir(), 'invoice-service-')), 'invoices');
    payments = {
      findById: vi.fn<PaymentRepository['findById']>(),
      setInvoicePath: vi.fn<PaymentRepository['setInvoicePath']>().mockResolvedValue(undefined),
      findPaidWithoutInvoice: vi
        .fn<PaymentRepository['findPaidWithoutInvoice']>()
        .mockResolvedValue([]),
    };
    // Like the worker: writes a file where it is told.
    runTask = vi.fn<InvoicePdfPool['run']>(async ({ filePath }: InvoiceTask) => {
      await writeFile(filePath, '%PDF-fake');
      return { bytes: 9 };
    });
    service = new InvoiceService(
      payments as unknown as PaymentRepository,
      { run: runTask } as unknown as InvoicePdfPool,
      dir,
    );
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(join(dir, '..'), { recursive: true, force: true });
  });

  describe('create', () => {
    it("draws the payment's invoice in the pool and records its file", async () => {
      const payment = aPayment({ amountPaise: 107909 });

      expect(await service.create(payment)).toBe(true);

      expect(runTask).toHaveBeenCalledExactlyOnceWith({
        invoice: expect.objectContaining({
          paymentId: PAYMENT_ID,
          orderId: ORDER_ID,
          totalPaise: 107909,
        }) as InvoiceTask['invoice'],
        filePath: join(dir, `${PAYMENT_ID}.pdf`),
      });
      expect(payments.setInvoicePath).toHaveBeenCalledExactlyOnceWith(
        PAYMENT_ID,
        `${PAYMENT_ID}.pdf`,
      );
    });

    it('creates the invoice folder when it does not exist yet', async () => {
      expect(await service.create(aPayment())).toBe(true);

      await expect(access(join(dir, `${PAYMENT_ID}.pdf`))).resolves.toBeUndefined();
    });

    it.each([
      ['the worker fails', () => runTask.mockRejectedValue(new Error('pdf failed'))],
      [
        'the file cannot be recorded',
        () => payments.setInvoicePath.mockRejectedValue(new Error('db down')),
      ],
    ])('reports false and logs an error when %s, never throwing', async (_case, breakIt) => {
      breakIt();

      expect(await service.create(aPayment())).toBe(false);
      expect(Logger.prototype.error).toHaveBeenCalledWith(
        expect.stringContaining(`Could not create the invoice of payment ${PAYMENT_ID}`),
        expect.anything(),
      );
    });

    it('draws one invoice once, even when asked twice at the same time', async () => {
      const payment = aPayment();

      const results = await Promise.all([service.create(payment), service.create(payment)]);

      expect(runTask).toHaveBeenCalledOnce();
      expect(results).toEqual([true, true]);
    });
  });

  describe('catchUp', () => {
    const payment = (n: number) =>
      aPayment({
        id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
      });

    it('draws the invoices that paid payments are missing, and says how many', async () => {
      payments.findPaidWithoutInvoice.mockResolvedValueOnce([payment(1), payment(2)]);

      expect(await service.catchUp()).toBe(2);

      expect(payments.findPaidWithoutInvoice).toHaveBeenCalledWith(100);
      expect(payments.setInvoicePath).toHaveBeenCalledTimes(2);
    });

    it('goes on round after round while rounds are full', async () => {
      payments.findPaidWithoutInvoice
        .mockResolvedValueOnce(Array.from({ length: 100 }, (_, i) => payment(i)))
        .mockResolvedValueOnce([payment(100)]);

      expect(await service.catchUp()).toBe(101);
    });

    it('stops after a round with a failure, so a broken invoice is not tried forever', async () => {
      payments.findPaidWithoutInvoice.mockResolvedValue(
        Array.from({ length: 100 }, (_, i) => payment(i)),
      );
      runTask.mockRejectedValueOnce(new Error('pdf failed'));

      expect(await service.catchUp()).toBe(99);
      expect(payments.findPaidWithoutInvoice).toHaveBeenCalledOnce();
    });

    it('starts when the app starts, without holding the start up', () => {
      const catchUp = vi.spyOn(service, 'catchUp').mockReturnValue(new Promise(() => undefined));

      expect(service.onApplicationBootstrap()).toBeUndefined();
      expect(catchUp).toHaveBeenCalledOnce();
    });
  });

  describe('read', () => {
    it('gives the PDF, named after the order', async () => {
      const payment = aPayment();
      await service.create(payment);
      payments.findById.mockResolvedValue(aPayment({ invoicePath: `${PAYMENT_ID}.pdf` }));

      expect(await service.read(PAYMENT_ID)).toEqual({
        fileName: `invoice-${ORDER_ID}.pdf`,
        content: Buffer.from('%PDF-fake'),
      });
    });

    it('still gives the invoice of a payment refunded later', async () => {
      await service.create(aPayment());
      payments.findById.mockResolvedValue(
        aPayment({
          status: PaymentStatus.REFUNDED,
          invoicePath: `${PAYMENT_ID}.pdf`,
        }),
      );

      await expect(service.read(PAYMENT_ID)).resolves.toMatchObject({
        fileName: `invoice-${ORDER_ID}.pdf`,
      });
    });

    it('throws PAYMENT_NOT_FOUND for an unknown payment', async () => {
      payments.findById.mockResolvedValue(null);

      await expect(service.read(PAYMENT_ID)).rejects.toBeInstanceOf(PaymentNotFoundException);
    });

    it.each([
      [
        'a payment that failed',
        aPayment({ status: PaymentStatus.FAILED, failureReason: 'DECLINED' }),
        'NOT_PAID',
      ],
      [
        'a paid payment whose invoice is still being drawn',
        aPayment({ invoicePath: null }),
        'NOT_GENERATED_YET',
      ],
    ])('throws INVOICE_NOT_FOUND for %s, saying why', async (_case, payment, reason) => {
      payments.findById.mockResolvedValue(payment);

      const read = service.read(PAYMENT_ID);

      await expect(read).rejects.toBeInstanceOf(InvoiceNotFoundException);
      await expect(read).rejects.toMatchObject({
        details: { paymentId: PAYMENT_ID, reason },
      });
    });

    // Each pod of the service has its own folder: another pod may have drawn it.
    it('draws the invoice again when this folder does not have its file, and gives it', async () => {
      payments.findById.mockResolvedValue(aPayment({ invoicePath: `${PAYMENT_ID}.pdf` }));

      expect(await service.read(PAYMENT_ID)).toEqual({
        fileName: `invoice-${ORDER_ID}.pdf`,
        content: Buffer.from('%PDF-fake'),
      });
      expect(runTask).toHaveBeenCalledOnce();
    });

    it('says the invoice is not ready yet when drawing it again fails', async () => {
      payments.findById.mockResolvedValue(aPayment({ invoicePath: `${PAYMENT_ID}.pdf` }));
      runTask.mockRejectedValueOnce(new Error('pdf failed'));

      await expect(service.read(PAYMENT_ID)).rejects.toMatchObject({
        details: { paymentId: PAYMENT_ID, reason: 'NOT_GENERATED_YET' },
      });
    });
  });
});
