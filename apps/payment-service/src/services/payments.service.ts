import { type Page, type PageRequest, toPage } from '@app/common';
import { Inject, Injectable } from '@nestjs/common';
import type { Payment } from '../entities/payment.entity.js';
import { PaymentNotFoundException } from '../exceptions/payment-not-found.exception.js';
import {
  PAYMENT_REPOSITORY,
  type PaymentFilter,
  type PaymentRepository,
} from '../repository/payment.repository.js';

/**
 * Reads payments. They are created by the payment step of the Saga, when an
 * OrderPaymentRequested arrives, not through the API.
 */
@Injectable()
export class PaymentsService {
  constructor(@Inject(PAYMENT_REPOSITORY) private readonly payments: PaymentRepository) {}

  public async getById(id: string): Promise<Payment> {
    const payment = await this.payments.findById(id);
    if (!payment) {
      throw new PaymentNotFoundException(id);
    }
    return payment;
  }

  public async list(filter: PaymentFilter, page: PageRequest): Promise<Page<Payment>> {
    const { items, totalItems } = await this.payments.list(filter, page);
    return toPage(items, totalItems, page);
  }
}
