import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PaymentsController } from '../controllers/payments.controller.js';
import { Payment } from '../entities/payment.entity.js';
import { PAYMENT_REPOSITORY } from '../repository/payment.repository.js';
import { TypeOrmPaymentRepository } from '../repository/typeorm-payment.repository.js';
import { PaymentsService } from '../services/payments.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Payment])],
  controllers: [PaymentsController],
  providers: [PaymentsService, { provide: PAYMENT_REPOSITORY, useClass: TypeOrmPaymentRepository }],
})
export class PaymentsModule {}
