import { EventType } from '@app/contracts';
import { OrderCancelledHandler } from '../../../src/messaging/handlers/order-cancelled.handler.js';
import type { ReservationSettlementService } from '../../../src/services/reservation-settlement.service.js';
import { anOrderCancelled } from '../../builders/reservation.builder.js';

describe('OrderCancelledHandler', () => {
  it('handles its event type', () => {
    expect(new OrderCancelledHandler({} as ReservationSettlementService).eventType).toBe(
      EventType.ORDER_CANCELLED,
    );
  });

  it('gives the whole event to the settlement service', async () => {
    const releaseForOrder = vi.fn().mockResolvedValue(true);
    const event = anOrderCancelled();

    await new OrderCancelledHandler({
      releaseForOrder,
    } as unknown as ReservationSettlementService).handle(event);

    expect(releaseForOrder).toHaveBeenCalledExactlyOnceWith(event);
  });

  it('passes on an error from the service', async () => {
    const failure = new Error('database down');
    const handler = new OrderCancelledHandler({
      releaseForOrder: vi.fn().mockRejectedValue(failure),
    } as unknown as ReservationSettlementService);

    await expect(handler.handle(anOrderCancelled())).rejects.toBe(failure);
  });
});
