import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PaymentsController } from '../controllers/payments.controller.js';
import { Payment } from '../entities/payment.entity.js';
import { PAYMENT_REPOSITORY } from '../repository/payment.repository.js';
import { TypeOrmPaymentRepository } from '../repository/typeorm-payment.repository.js';
import { PaymentSagaService } from '../services/payment-saga.service.js';
import { PaymentsService } from '../services/payments.service.js';
import { GatewaysModule } from './gateways.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([Payment]), GatewaysModule],
  controllers: [PaymentsController],
  providers: [
    PaymentsService,
    PaymentSagaService,
    { provide: PAYMENT_REPOSITORY, useClass: TypeOrmPaymentRepository },
  ],
  // For the event handlers that MessagingModule creates.
  exports: [PaymentSagaService],
})
export class PaymentsModule {}
