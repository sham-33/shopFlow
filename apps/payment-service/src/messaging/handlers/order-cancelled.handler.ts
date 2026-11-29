import { type EventEnvelope, EventType } from '@app/contracts';
import type { EventHandler } from '@app/messaging';
import { Injectable } from '@nestjs/common';
import { PaymentSagaService } from '../../services/payment-saga.service.js';

/** orders.events → refund if paid. Reads the event and calls the service, nothing more. */
@Injectable()
export class OrderCancelledHandler implements EventHandler<EventType.ORDER_CANCELLED> {
  public readonly eventType = EventType.ORDER_CANCELLED;

  constructor(private readonly saga: PaymentSagaService) {}

  public async handle(event: EventEnvelope<EventType.ORDER_CANCELLED>): Promise<void> {
    await this.saga.refundOrder(event);
  }
}
