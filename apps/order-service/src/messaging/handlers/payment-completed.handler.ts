import { type EventEnvelope, EventType } from '@app/contracts';
import type { EventHandler } from '@app/messaging';
import { Injectable } from '@nestjs/common';
import { OrderSagaService } from '../../services/order-saga.service.js';

/** payments.events → CONFIRMED. Reads the event and calls the service, nothing more. */
@Injectable()
export class PaymentCompletedHandler implements EventHandler<EventType.PAYMENT_COMPLETED> {
  public readonly eventType = EventType.PAYMENT_COMPLETED;

  constructor(private readonly saga: OrderSagaService) {}

  public async handle(event: EventEnvelope<EventType.PAYMENT_COMPLETED>): Promise<void> {
    await this.saga.paymentCompleted(event);
  }
}
