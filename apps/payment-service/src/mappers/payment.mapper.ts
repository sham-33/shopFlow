import { paiseToRupees } from '@app/common';
import type { PaymentResponseDto } from '../dto/payment-response.dto.js';
import type { Payment } from '../entities/payment.entity.js';

// Converts payments (paise) into the API's shape (rupees). Nothing else.

export function toPaymentResponse(payment: Payment): PaymentResponseDto {
  return {
    id: payment.id,
    orderId: payment.orderId,
    customerId: payment.customerId,
    amount: paiseToRupees(payment.amountPaise),
    currency: payment.currency,
    method: payment.method,
    status: payment.status,
    failureReason: payment.failureReason,
    hasInvoice: payment.invoicePath !== null,
    createdAt: payment.createdAt.toISOString(),
    updatedAt: payment.updatedAt.toISOString(),
  };
}
