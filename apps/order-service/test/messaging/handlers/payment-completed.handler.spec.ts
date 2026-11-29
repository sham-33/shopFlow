import { EventType } from '@app/contracts';
import { PaymentCompletedHandler } from '../../../src/messaging/handlers/payment-completed.handler.js';
import type { OrderSagaService } from '../../../src/services/order-saga.service.js';
import { aPaymentCompleted } from '../../builders/payment-events.builder.js';

describe('PaymentCompletedHandler', () => {
  it('handles PaymentCompleted', () => {
    expect(new PaymentCompletedHandler({} as OrderSagaService).eventType).toBe(
      EventType.PAYMENT_COMPLETED,
    );
  });

  it('gives the whole event to the saga service, which links its next event to it', async () => {
    const paymentCompleted = vi.fn().mockResolvedValue(true);
    const event = aPaymentCompleted();

    await new PaymentCompletedHandler({ paymentCompleted } as unknown as OrderSagaService).handle(
      event,
    );

    expect(paymentCompleted).toHaveBeenCalledExactlyOnceWith(event);
  });

  it('passes on an error from the service', async () => {
    const failure = new Error('database down');
    const handler = new PaymentCompletedHandler({
      paymentCompleted: vi.fn().mockRejectedValue(failure),
    } as unknown as OrderSagaService);

    await expect(handler.handle(aPaymentCompleted())).rejects.toBe(failure);
  });
});
