import { EventType } from '@app/contracts';
import { PaymentRefundedHandler } from '../../../src/messaging/handlers/payment-refunded.handler.js';
import type { OrderSagaService } from '../../../src/services/order-saga.service.js';
import { aPaymentRefunded } from '../../builders/payment-events.builder.js';

describe('PaymentRefundedHandler', () => {
  it('handles PaymentRefunded', () => {
    expect(new PaymentRefundedHandler({} as OrderSagaService).eventType).toBe(
      EventType.PAYMENT_REFUNDED,
    );
  });

  it('gives the whole event to the saga service', async () => {
    const paymentRefunded = vi.fn().mockResolvedValue(true);
    const event = aPaymentRefunded();

    await new PaymentRefundedHandler({ paymentRefunded } as unknown as OrderSagaService).handle(
      event,
    );

    expect(paymentRefunded).toHaveBeenCalledExactlyOnceWith(event);
  });

  it('passes on an error from the service', async () => {
    const failure = new Error('database down');
    const handler = new PaymentRefundedHandler({
      paymentRefunded: vi.fn().mockRejectedValue(failure),
    } as unknown as OrderSagaService);

    await expect(handler.handle(aPaymentRefunded())).rejects.toBe(failure);
  });
});
