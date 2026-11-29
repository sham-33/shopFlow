import { EventType } from '@app/contracts';
import { PaymentFailedHandler } from '../../../src/messaging/handlers/payment-failed.handler.js';
import type { OrderSagaService } from '../../../src/services/order-saga.service.js';
import { aPaymentFailed } from '../../builders/payment-events.builder.js';

describe('PaymentFailedHandler', () => {
  it('handles PaymentFailed', () => {
    expect(new PaymentFailedHandler({} as OrderSagaService).eventType).toBe(
      EventType.PAYMENT_FAILED,
    );
  });

  it('gives the whole event to the saga service', async () => {
    const paymentFailed = vi.fn().mockResolvedValue(true);
    const event = aPaymentFailed();

    await new PaymentFailedHandler({ paymentFailed } as unknown as OrderSagaService).handle(event);

    expect(paymentFailed).toHaveBeenCalledExactlyOnceWith(event);
  });

  it('passes on an error from the service', async () => {
    const failure = new Error('database down');
    const handler = new PaymentFailedHandler({
      paymentFailed: vi.fn().mockRejectedValue(failure),
    } as unknown as OrderSagaService);

    await expect(handler.handle(aPaymentFailed())).rejects.toBe(failure);
  });
});
