import { type EventEnvelope, EventType } from '@app/contracts';
import type { EventHandler } from '@app/messaging';
import { Injectable } from '@nestjs/common';
import { ReservationSettlementService } from '../../services/reservation-settlement.service.js';

/** orders.events → stock sold. Reads the event and calls the service, nothing more. */
@Injectable()
export class OrderConfirmedHandler implements EventHandler<EventType.ORDER_CONFIRMED> {
  public readonly eventType = EventType.ORDER_CONFIRMED;

  constructor(private readonly settlement: ReservationSettlementService) {}

  public async handle(event: EventEnvelope<EventType.ORDER_CONFIRMED>): Promise<void> {
    await this.settlement.commitForOrder(event);
  }
}
