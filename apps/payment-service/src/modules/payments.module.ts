import { builtWorkerFile } from '@app/common';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { INVOICE_DIR, readInvoiceDir } from '../config/invoice.config.js';
import { PaymentsController } from '../controllers/payments.controller.js';
import { Payment } from '../entities/payment.entity.js';
import { PAYMENT_REPOSITORY } from '../repository/payment.repository.js';
import { TypeOrmPaymentRepository } from '../repository/typeorm-payment.repository.js';
import { InvoiceService } from '../services/invoice.service.js';
import { PaymentSagaService } from '../services/payment-saga.service.js';
import { PaymentsService } from '../services/payments.service.js';
import { INVOICE_PDF_POOL_OPTIONS, InvoicePdfPool } from '../workers/invoice-pdf.pool.js';
import { GatewaysModule } from './gateways.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([Payment]), GatewaysModule],
  controllers: [PaymentsController],
  providers: [
    PaymentsService,
    PaymentSagaService,
    InvoiceService,
    InvoicePdfPool,
    {
      provide: INVOICE_PDF_POOL_OPTIONS,
      useFactory: () => ({ filename: builtWorkerFile('invoice-pdf') }),
    },
    // Read at start-up, so a missing INVOICE_DIR in production stops the service at once.
    { provide: INVOICE_DIR, useFactory: readInvoiceDir },
    { provide: PAYMENT_REPOSITORY, useClass: TypeOrmPaymentRepository },
  ],
  // For the event handlers that MessagingModule creates.
  exports: [PaymentSagaService],
})
export class PaymentsModule {}
