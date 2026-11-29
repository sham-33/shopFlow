import { type EventEnvelope, EventType } from '@app/contracts';
import type { EventHandler } from '@app/messaging';
import { Injectable } from '@nestjs/common';
import { ReservationSettlementService } from '../../services/reservation-settlement.service.js';

/** orders.events → stock given back. Reads the event and calls the service, nothing more. */
@Injectable()
export class OrderCancelledHandler implements EventHandler<EventType.ORDER_CANCELLED> {
  public readonly eventType = EventType.ORDER_CANCELLED;

  constructor(private readonly settlement: ReservationSettlementService) {}

  public async handle(event: EventEnvelope<EventType.ORDER_CANCELLED>): Promise<void> {
    await this.settlement.releaseForOrder(event);
  }
}
