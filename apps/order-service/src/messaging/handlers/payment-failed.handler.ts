import { type EventEnvelope, EventType } from '@app/contracts';
import type { EventHandler } from '@app/messaging';
import { Injectable } from '@nestjs/common';
import { OrderSagaService } from '../../services/order-saga.service.js';

/** payments.events → CANCELLED. Reads the event and calls the service, nothing more. */
@Injectable()
export class PaymentFailedHandler implements EventHandler<EventType.PAYMENT_FAILED> {
  public readonly eventType = EventType.PAYMENT_FAILED;

  constructor(private readonly saga: OrderSagaService) {}

  public async handle(event: EventEnvelope<EventType.PAYMENT_FAILED>): Promise<void> {
    await this.saga.paymentFailed(event);
  }
}
