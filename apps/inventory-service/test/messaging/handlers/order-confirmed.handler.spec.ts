import { EventType } from '@app/contracts';
import { OrderConfirmedHandler } from '../../../src/messaging/handlers/order-confirmed.handler.js';
import type { ReservationSettlementService } from '../../../src/services/reservation-settlement.service.js';
import { anOrderConfirmed } from '../../builders/reservation.builder.js';

describe('OrderConfirmedHandler', () => {
  it('handles its event type', () => {
    expect(new OrderConfirmedHandler({} as ReservationSettlementService).eventType).toBe(
      EventType.ORDER_CONFIRMED,
    );
  });

  it('gives the whole event to the settlement service', async () => {
    const commitForOrder = vi.fn().mockResolvedValue(true);
    const event = anOrderConfirmed();

    await new OrderConfirmedHandler({
      commitForOrder,
    } as unknown as ReservationSettlementService).handle(event);

    expect(commitForOrder).toHaveBeenCalledExactlyOnceWith(event);
  });

  it('passes on an error from the service', async () => {
    const failure = new Error('database down');
    const handler = new OrderConfirmedHandler({
      commitForOrder: vi.fn().mockRejectedValue(failure),
    } as unknown as ReservationSettlementService);

    await expect(handler.handle(anOrderConfirmed())).rejects.toBe(failure);
  });
});
