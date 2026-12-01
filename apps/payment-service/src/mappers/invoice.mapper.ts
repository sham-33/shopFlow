import { rupeesToPaise } from '@app/common';
import type { OrderPaymentRequestedPayload } from '@app/contracts';
import type { InvoiceDetails, Payment } from '../entities/payment.entity.js';
import type { InvoiceData } from '../workers/invoice-document.js';

// Converts between the payment request, the stored invoice details and what
// the invoice worker draws. Money in paise.

/** The invoice details a payment request carries, or null when it carries none. */
export function toInvoiceDetails(request: OrderPaymentRequestedPayload): InvoiceDetails | null {
  const { lines, subtotal, discount, couponCode } = request;
  if (!lines || subtotal === undefined || discount === undefined) {
    return null;
  }
  return {
    lines: lines.map(({ productId, sku, name, quantity, unitPrice }) => ({
      productId,
      sku,
      name,
      quantity,
      unitPricePaise: rupeesToPaise(unitPrice),
    })),
    subtotalPaise: rupeesToPaise(subtotal),
    discountPaise: rupeesToPaise(discount),
    couponCode: couponCode ?? null,
  };
}

export function toInvoiceData(payment: Payment): InvoiceData {
  const details = payment.invoiceDetails;
  return {
    paymentId: payment.id,
    orderId: payment.orderId,
    customerId: payment.customerId,
    method: payment.method,
    currency: payment.currency,
    paidAt: payment.createdAt.toISOString(),
    lines: (details?.lines ?? []).map(({ sku, name, quantity, unitPricePaise }) => ({
      sku,
      name,
      quantity,
      unitPricePaise,
    })),
    subtotalPaise: details?.subtotalPaise ?? null,
    discountPaise: details?.discountPaise ?? null,
    couponCode: details?.couponCode ?? null,
    totalPaise: payment.amountPaise,
  };
}
