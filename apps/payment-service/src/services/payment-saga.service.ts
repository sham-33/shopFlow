import { rupeesToPaise } from '@app/common';
import {
  type AnyEvent,
  causedBy,
  createEvent,
  type EventEnvelope,
  EventType,
  type OrderPaymentRequestedPayload,
} from '@app/contracts';
import {
  CANCELLED_ORDER_REPOSITORY,
  type CancelledOrderRepository,
  IdempotentConsumer,
  OutboxService,
} from '@app/messaging';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { CONSUMER_NAMES } from '../constants.js';
import { PaymentStatus } from '../domain/enums.js';
import type { ChargeResult } from '../gateways/payment-gateway.js';
import { PaymentGatewayFactory } from '../gateways/payment-gateway.factory.js';
import {
  toPaymentCompletedPayload,
  toPaymentFailedPayload,
  toPaymentRefundedPayload,
} from '../mappers/payment-event.mapper.js';
import { PAYMENT_REPOSITORY, type PaymentRepository } from '../repository/payment.repository.js';
import { InvoiceService } from './invoice.service.js';
import { toInvoiceDetails } from '../mappers/invoice.mapper.js';
import type { Payment } from '../entities/payment.entity.js';

/**
 * The payment service's steps of the Saga (docs/plan.md, section 5): charge
 * an order when asked, and give the money back when a paid order is
 * cancelled (the undo step).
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
    @Inject(CANCELLED_ORDER_REPOSITORY) private readonly cancelled: CancelledOrderRepository,
    private readonly invoices: InvoiceService,
  ) {}

  /**
   * Charges the order by its payment method and answers PaymentCompleted or
   * PaymentFailed. The charge (a wallet debit), the payment row, the answer
   * and the processed_events record commit together.
   *
   * An order that already has a payment is never charged again, and neither
   * is one already cancelled: a request that arrives late from the retry
   * topic, after its OrderCancelled, is skipped.
   *
   * @returns false if this request was already handled.
   */
  public async chargeOrder(
    request: EventEnvelope<EventType.ORDER_PAYMENT_REQUESTED>,
  ): Promise<boolean> {
    const order = request.payload;
    let paid: Payment | undefined;
    const handled = await this.dataSource.transaction((manager) =>
      this.idempotent.run(manager, CONSUMER_NAMES.CHARGE, request.eventId, async () => {
        // Retry topics do not keep the order of events: a request can come
        // after its OrderCancelled. Charging then would take money no one refunds.
        if (await this.cancelled.isCancelled(order.orderId, manager)) {
          this.logger.warn(
            `Skipped OrderPaymentRequested for order ${order.orderId}: the order was cancelled first`,
          );
          return;
        }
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
            invoiceDetails: toInvoiceDetails(order),
          },
          manager,
        );
        paid = result.charged ? payment : undefined;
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
    if (paid) {
      // After the commit, outside the transaction: drawing a PDF is slow, and
      // a failure must not undo the payment. A missed invoice is drawn at the next start.
      void this.invoices.create(paid);
    }
    return handled;
  }

  /**
   * A cancelled order's completed payment is given back through the gateway
   * that took it, marked REFUNDED and answered with PaymentRefunded. An order
   * with no payment, a declined one or one already refunded needs nothing.
   *
   * @returns false if this OrderCancelled was already handled.
   */
  public refundOrder(cancelled: EventEnvelope<EventType.ORDER_CANCELLED>): Promise<boolean> {
    const { orderId, reason } = cancelled.payload;
    return this.dataSource.transaction((manager) =>
      this.idempotent.run(manager, CONSUMER_NAMES.REFUND, cancelled.eventId, async () => {
        // Remembered even with no payment yet: a payment request that comes
        // later from the retry topic is then refused instead of charged.
        await this.cancelled.record(orderId, reason, manager);
        const payment = await this.payments.findByOrderId(orderId, manager);
        if (payment?.status !== PaymentStatus.COMPLETED) {
          this.logger.log(
            `Nothing to refund for order ${orderId}: ${payment ? `its payment is ${payment.status}` : 'it has no payment'}`,
          );
          return;
        }
        // Nothing was taken from a free order, so nothing goes back.
        if (payment.amountPaise > 0) {
          await this.gateways.forMethod(payment.method).refund(payment, manager);
        }
        if (!(await this.payments.markRefunded(payment.id, manager))) {
          throw new Error(`Payment ${payment.id} changed while being refunded`);
        }
        await this.outbox.add(
          manager,
          createEvent(
            EventType.PAYMENT_REFUNDED,
            toPaymentRefundedPayload(payment),
            causedBy(cancelled),
          ),
        );
        this.logger.log(`Refunded payment ${payment.id} of order ${orderId} by ${payment.method}`);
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
