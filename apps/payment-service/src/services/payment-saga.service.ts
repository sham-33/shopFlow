import { rupeesToPaise } from '@app/common';
import {
  type AnyEvent,
  causedBy,
  createEvent,
  type EventEnvelope,
  EventType,
  type OrderPaymentRequestedPayload,
} from '@app/contracts';
import { IdempotentConsumer, OutboxService } from '@app/messaging';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { CONSUMER_NAMES } from '../constants.js';
import { PaymentStatus } from '../domain/enums.js';
import type { ChargeResult } from '../gateways/payment-gateway.js';
import { PaymentGatewayFactory } from '../gateways/payment-gateway.factory.js';
import {
  toPaymentCompletedPayload,
  toPaymentFailedPayload,
} from '../mappers/payment-event.mapper.js';
import { PAYMENT_REPOSITORY, type PaymentRepository } from '../repository/payment.repository.js';

/**
 * The payment service's steps of the Saga (docs/plan.md, section 5): charge
 * an order when asked (refunds come with the compensation step).
 */
@Injectable()
export class PaymentSagaService {
  private readonly logger = new Logger(PaymentSagaService.name);

  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: PaymentRepository,
    private readonly gateways: PaymentGatewayFactory,
    private readonly outbox: OutboxService,
    private readonly idempotent: IdempotentConsumer,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Charges the order by its payment method and answers PaymentCompleted or
   * PaymentFailed. The charge (a wallet debit), the payment row, the answer
   * and the processed_events record commit together.
   *
   * An order that already has a payment is never charged again: a COMPLETED
   * or FAILED one means the request was answered, and a CANCELLED one means
   * the order was cancelled before the request arrived.
   *
   * @returns false if this request was already handled.
   */
  public chargeOrder(request: EventEnvelope<EventType.ORDER_PAYMENT_REQUESTED>): Promise<boolean> {
    const order = request.payload;
    return this.dataSource.transaction((manager) =>
      this.idempotent.run(manager, CONSUMER_NAMES.CHARGE, request.eventId, async () => {
        const existing = await this.payments.findByOrderId(order.orderId, manager);
        if (existing) {
          this.logger.warn(
            `Skipped OrderPaymentRequested for order ${order.orderId}: it already has a ${existing.status} payment`,
          );
          return;
        }
        const amountPaise = rupeesToPaise(order.amount);
        const result = await this.charge(order, amountPaise, manager);
        const payment = await this.payments.insert(
          {
            orderId: order.orderId,
            customerId: order.customerId,
            amountPaise,
            currency: order.currency,
            method: order.paymentMethod,
            status: result.charged ? PaymentStatus.COMPLETED : PaymentStatus.FAILED,
            failureReason: result.charged ? null : result.reason,
          },
          manager,
        );
        const answer: AnyEvent = result.charged
          ? createEvent(
              EventType.PAYMENT_COMPLETED,
              toPaymentCompletedPayload(payment),
              causedBy(request),
            )
          : createEvent(
              EventType.PAYMENT_FAILED,
              toPaymentFailedPayload(payment),
              causedBy(request),
            );
        await this.outbox.add(manager, answer);
        this.logger.log(
          `Payment ${payment.id} for order ${order.orderId} by ${order.paymentMethod}: ${payment.status}${payment.failureReason ? ` (${payment.failureReason})` : ''}`,
        );
      }),
    );
  }

  private charge(
    order: OrderPaymentRequestedPayload,
    amountPaise: number,
    manager: EntityManager,
  ): Promise<ChargeResult> {
    // Nothing to take: a free order (a 100% coupon) completes without a
    // gateway, so a ₹0 wallet order cannot fail for a customer with no wallet.
    if (amountPaise === 0) {
      return Promise.resolve({ charged: true });
    }
    return this.gateways
      .forMethod(order.paymentMethod)
      .charge({ orderId: order.orderId, customerId: order.customerId, amountPaise }, manager);
  }
}
