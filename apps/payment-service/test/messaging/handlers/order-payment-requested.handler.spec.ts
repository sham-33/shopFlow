import { EventType } from '@app/contracts';
import { OrderPaymentRequestedHandler } from '../../../src/messaging/handlers/order-payment-requested.handler.js';
import type { PaymentSagaService } from '../../../src/services/payment-saga.service.js';
import { aPaymentRequest } from '../../builders/payment.builder.js';

describe('OrderPaymentRequestedHandler', () => {
  it('handles OrderPaymentRequested', () => {
    expect(new OrderPaymentRequestedHandler({} as PaymentSagaService).eventType).toBe(
      EventType.ORDER_PAYMENT_REQUESTED,
    );
  });

  it('gives the whole event to the saga service, which links its answer to it', async () => {
    const chargeOrder = vi.fn().mockResolvedValue(true);
    const event = aPaymentRequest();

    await new OrderPaymentRequestedHandler({
      chargeOrder,
    } as unknown as PaymentSagaService).handle(event);

    expect(chargeOrder).toHaveBeenCalledExactlyOnceWith(event);
  });

  it('passes on an error from the service', async () => {
    const failure = new Error('database down');
    const handler = new OrderPaymentRequestedHandler({
      chargeOrder: vi.fn().mockRejectedValue(failure),
    } as unknown as PaymentSagaService);

    await expect(handler.handle(aPaymentRequest())).rejects.toBe(failure);
  });
});
