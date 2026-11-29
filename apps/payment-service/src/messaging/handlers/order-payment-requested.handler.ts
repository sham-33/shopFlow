import { type EventEnvelope, EventType } from '@app/contracts';
import type { EventHandler } from '@app/messaging';
import { Injectable } from '@nestjs/common';
import { PaymentSagaService } from '../../services/payment-saga.service.js';

/** orders.events → charge. Reads the event and calls the service, nothing more. */
@Injectable()
export class OrderPaymentRequestedHandler implements EventHandler<EventType.ORDER_PAYMENT_REQUESTED> {
  public readonly eventType = EventType.ORDER_PAYMENT_REQUESTED;

  constructor(private readonly saga: PaymentSagaService) {}

  public async handle(event: EventEnvelope<EventType.ORDER_PAYMENT_REQUESTED>): Promise<void> {
    await this.saga.chargeOrder(event);
  }
}
