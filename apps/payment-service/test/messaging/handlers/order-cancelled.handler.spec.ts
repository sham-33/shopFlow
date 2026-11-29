import { EventType } from '@app/contracts';
import { OrderCancelledHandler } from '../../../src/messaging/handlers/order-cancelled.handler.js';
import type { PaymentSagaService } from '../../../src/services/payment-saga.service.js';
import { anOrderCancelled } from '../../builders/payment.builder.js';

describe('OrderCancelledHandler', () => {
  it('handles OrderCancelled', () => {
    expect(new OrderCancelledHandler({} as PaymentSagaService).eventType).toBe(
      EventType.ORDER_CANCELLED,
    );
  });

  it('gives the whole event to the saga service', async () => {
    const refundOrder = vi.fn().mockResolvedValue(true);
    const event = anOrderCancelled();

    await new OrderCancelledHandler({ refundOrder } as unknown as PaymentSagaService).handle(event);

    expect(refundOrder).toHaveBeenCalledExactlyOnceWith(event);
  });

  it('passes on an error from the service', async () => {
    const failure = new Error('database down');
    const handler = new OrderCancelledHandler({
      refundOrder: vi.fn().mockRejectedValue(failure),
    } as unknown as PaymentSagaService);

    await expect(handler.handle(anOrderCancelled())).rejects.toBe(failure);
  });
});
