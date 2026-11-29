import { type EventEnvelope, EventType } from '@app/contracts';
import type { EventHandler } from '@app/messaging';
import { Injectable } from '@nestjs/common';
import { OrderSagaService } from '../../services/order-saga.service.js';

/** payments.events → REFUNDED. Reads the event and calls the service, nothing more. */
@Injectable()
export class PaymentRefundedHandler implements EventHandler<EventType.PAYMENT_REFUNDED> {
  public readonly eventType = EventType.PAYMENT_REFUNDED;

  constructor(private readonly saga: OrderSagaService) {}

  public async handle(event: EventEnvelope<EventType.PAYMENT_REFUNDED>): Promise<void> {
    await this.saga.paymentRefunded(event);
  }
}
