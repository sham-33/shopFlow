import { type AnyEvent, CancelReason, EventType } from '@app/contracts';
import type { CancelledOrderRepository, IdempotentConsumer, OutboxService } from '@app/messaging';
import { Logger } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import type { Mocked } from 'vitest';
import { DeclineReason, PaymentMethod, PaymentStatus } from '../../src/domain/enums.js';
import type { ChargeResult, PaymentGateway } from '../../src/gateways/payment-gateway.js';
import type { PaymentGatewayFactory } from '../../src/gateways/payment-gateway.factory.js';
import type { NewPayment, PaymentRepository } from '../../src/repository/payment.repository.js';
import { PaymentSagaService } from '../../src/services/payment-saga.service.js';
import {
  CUSTOMER_ID,
  ORDER_ID,
  PAYMENT_ID,
  aPayment,
  aPaymentRequest,
  anOrderCancelled,
} from '../builders/payment.builder.js';

describe('PaymentSagaService', () => {
  const manager = { name: 'transaction manager' } as unknown as EntityManager;
  let payments: Mocked<PaymentRepository>;
  let charge: ReturnType<typeof vi.fn<PaymentGateway['charge']>>;
  let refund: ReturnType<typeof vi.fn<PaymentGateway['refund']>>;
  let forMethod: ReturnType<typeof vi.fn<PaymentGatewayFactory['forMethod']>>;
  let addToOutbox: ReturnType<typeof vi.fn<OutboxService['add']>>;
  let run: ReturnType<typeof vi.fn<IdempotentConsumer['run']>>;
  let cancelled: {
    [K in keyof CancelledOrderRepository]: ReturnType<typeof vi.fn<CancelledOrderRepository[K]>>;
  };
  let service: PaymentSagaService;

  /** The events written to the outbox, in order. */
  const eventsWritten = (): AnyEvent[] => addToOutbox.mock.calls.map(([, event]) => event);
  const gatewayAnswers = (result: ChargeResult): void => {
    charge.mockResolvedValue(result);
  };

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    payments = {
      findById: vi.fn<PaymentRepository['findById']>(),
      findByOrderId: vi.fn<PaymentRepository['findByOrderId']>().mockResolvedValue(null),
      list: vi.fn<PaymentRepository['list']>(),
      // Like the database: gives the payment its ID and times.
      insert: vi.fn<PaymentRepository['insert']>((payment: NewPayment) =>
        Promise.resolve(aPayment({ ...payment, id: PAYMENT_ID })),
      ),
      markRefunded: vi.fn<PaymentRepository['markRefunded']>().mockResolvedValue(true),
    };
    charge = vi.fn<PaymentGateway['charge']>().mockResolvedValue({ charged: true });
    refund = vi.fn<PaymentGateway['refund']>().mockResolvedValue(undefined);
    forMethod = vi.fn<PaymentGatewayFactory['forMethod']>((method) => ({ method, charge, refund }));
    addToOutbox = vi.fn<OutboxService['add']>().mockResolvedValue(undefined);
    cancelled = {
      record: vi.fn<CancelledOrderRepository['record']>().mockResolvedValue(undefined),
      isCancelled: vi.fn<CancelledOrderRepository['isCancelled']>().mockResolvedValue(false),
    };
    // A first delivery: runs the work, as IdempotentConsumer does.
    run = vi
      .fn<IdempotentConsumer['run']>()
      .mockImplementation(async (_manager, _consumer, _eventId, work) => {
        await work();
        return true;
      });
    service = new PaymentSagaService(
      payments,
      { forMethod } as unknown as PaymentGatewayFactory,
      { add: addToOutbox } as unknown as OutboxService,
      { run } as unknown as IdempotentConsumer,
      {
        transaction: (work: (m: EntityManager) => Promise<unknown>) => work(manager),
      } as unknown as DataSource,
      cancelled,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('chargeOrder', () => {
    it.each(Object.values(PaymentMethod))(
      'charges the amount in paise through the %s gateway, in the transaction',
      async (method) => {
        expect(await service.chargeOrder(aPaymentRequest({ paymentMethod: method }))).toBe(true);

        expect(forMethod).toHaveBeenCalledWith(method);
        expect(charge).toHaveBeenCalledExactlyOnceWith(
          { orderId: ORDER_ID, customerId: CUSTOMER_ID, amountPaise: 107909 },
          manager,
        );
      },
    );

    describe('when the gateway charges', () => {
      it('stores a COMPLETED payment', async () => {
        await service.chargeOrder(aPaymentRequest({ paymentMethod: PaymentMethod.CARD }));

        expect(payments.insert).toHaveBeenCalledExactlyOnceWith(
          {
            orderId: ORDER_ID,
            customerId: CUSTOMER_ID,
            amountPaise: 107909,
            currency: 'INR',
            method: PaymentMethod.CARD,
            status: PaymentStatus.COMPLETED,
            failureReason: null,
          },
          manager,
        );
      });

      it('writes PaymentCompleted with the payment ID and the amount in rupees, caused by the request', async () => {
        const request = aPaymentRequest();

        await service.chargeOrder(request);

        expect(addToOutbox).toHaveBeenCalledExactlyOnceWith(manager, expect.anything());
        expect(eventsWritten()[0]).toMatchObject({
          eventType: EventType.PAYMENT_COMPLETED,
          aggregateId: ORDER_ID,
          correlationId: 'c-91ab',
          causationId: request.eventId,
          producer: 'payment-service',
          payload: { orderId: ORDER_ID, paymentId: PAYMENT_ID, amount: 1079.09 },
        });
      });
    });

    describe('when the gateway declines', () => {
      beforeEach(() => {
        gatewayAnswers({ charged: false, reason: DeclineReason.INSUFFICIENT_BALANCE });
      });

      it('stores a FAILED payment with the reason', async () => {
        await service.chargeOrder(aPaymentRequest());

        expect(payments.insert).toHaveBeenCalledWith(
          expect.objectContaining({
            status: PaymentStatus.FAILED,
            failureReason: 'INSUFFICIENT_BALANCE',
          }),
          manager,
        );
      });

      it('writes PaymentFailed with the reason, caused by the request', async () => {
        const request = aPaymentRequest();

        await service.chargeOrder(request);

        expect(eventsWritten()[0]).toMatchObject({
          eventType: EventType.PAYMENT_FAILED,
          aggregateId: ORDER_ID,
          causationId: request.eventId,
          payload: { orderId: ORDER_ID, reason: 'INSUFFICIENT_BALANCE' },
        });
      });
    });

    it('completes a free order (a 100% coupon) without any gateway, so a missing wallet cannot fail it', async () => {
      await service.chargeOrder(aPaymentRequest({ amount: 0 }));

      expect(forMethod).not.toHaveBeenCalled();
      expect(payments.insert).toHaveBeenCalledWith(
        expect.objectContaining({ amountPaise: 0, status: PaymentStatus.COMPLETED }),
        manager,
      );
      expect(eventsWritten()[0]).toMatchObject({
        eventType: EventType.PAYMENT_COMPLETED,
        payload: { amount: 0 },
      });
    });

    it.each(Object.values(PaymentStatus))(
      'charges nothing for an order that already has a %s payment, logging why',
      async (status) => {
        payments.findByOrderId.mockResolvedValue(aPayment({ status }));

        expect(await service.chargeOrder(aPaymentRequest())).toBe(true);

        expect(payments.findByOrderId).toHaveBeenCalledWith(ORDER_ID, manager);
        expect(charge).not.toHaveBeenCalled();
        expect(payments.insert).not.toHaveBeenCalled();
        expect(addToOutbox).not.toHaveBeenCalled();
        expect(Logger.prototype.warn).toHaveBeenCalledWith(
          expect.stringContaining(`it already has a ${status} payment`),
        );
      },
    );

    it('charges nothing for an order already cancelled: the request came late, from the retry topic', async () => {
      cancelled.isCancelled.mockResolvedValue(true);

      expect(await service.chargeOrder(aPaymentRequest())).toBe(true);

      expect(cancelled.isCancelled).toHaveBeenCalledWith(ORDER_ID, manager);
      expect(charge).not.toHaveBeenCalled();
      expect(payments.insert).not.toHaveBeenCalled();
      expect(addToOutbox).not.toHaveBeenCalled();
      expect(Logger.prototype.warn).toHaveBeenCalledWith(
        expect.stringContaining('the order was cancelled first'),
      );
    });

    it('records the request as handled under its own consumer name, in the transaction', async () => {
      const request = aPaymentRequest();

      await service.chargeOrder(request);

      expect(run).toHaveBeenCalledWith(
        manager,
        'payment-service.charge',
        request.eventId,
        expect.any(Function),
      );
    });

    it('does nothing for a request it has already handled, and says so', async () => {
      run.mockResolvedValue(false);

      expect(await service.chargeOrder(aPaymentRequest())).toBe(false);

      expect(charge).not.toHaveBeenCalled();
      expect(addToOutbox).not.toHaveBeenCalled();
    });

    it('passes on a gateway error, storing nothing, so the message is read again', async () => {
      const failure = new Error('connection lost');
      charge.mockRejectedValue(failure);

      await expect(service.chargeOrder(aPaymentRequest())).rejects.toBe(failure);
      expect(payments.insert).not.toHaveBeenCalled();
      expect(addToOutbox).not.toHaveBeenCalled();
    });

    it('passes on an error from writing the answer, so the charge rolls back with it', async () => {
      const failure = new Error('outbox insert failed');
      addToOutbox.mockRejectedValue(failure);

      await expect(service.chargeOrder(aPaymentRequest())).rejects.toBe(failure);
    });
  });

  describe('refundOrder', () => {
    const paid = aPayment({ method: PaymentMethod.CARD, amountPaise: 107909 });

    beforeEach(() => {
      payments.findByOrderId.mockResolvedValue(paid);
    });

    it("gives a completed payment back through its method's gateway, in the transaction", async () => {
      expect(await service.refundOrder(anOrderCancelled())).toBe(true);

      expect(payments.findByOrderId).toHaveBeenCalledWith(ORDER_ID, manager);
      expect(forMethod).toHaveBeenCalledWith(PaymentMethod.CARD);
      expect(refund).toHaveBeenCalledExactlyOnceWith(paid, manager);
      expect(payments.markRefunded).toHaveBeenCalledExactlyOnceWith(PAYMENT_ID, manager);
    });

    it('writes PaymentRefunded with the amount in rupees, caused by OrderCancelled', async () => {
      const cancelledEvent = anOrderCancelled();

      await service.refundOrder(cancelledEvent);

      expect(addToOutbox).toHaveBeenCalledExactlyOnceWith(manager, expect.anything());
      expect(eventsWritten()[0]).toMatchObject({
        eventType: EventType.PAYMENT_REFUNDED,
        aggregateId: ORDER_ID,
        causationId: cancelledEvent.eventId,
        payload: { orderId: ORDER_ID, paymentId: PAYMENT_ID, amount: 1079.09 },
      });
    });

    it('refunds a free order without any gateway, so a missing wallet cannot fail it', async () => {
      payments.findByOrderId.mockResolvedValue(aPayment({ amountPaise: 0 }));

      await service.refundOrder(anOrderCancelled());

      expect(forMethod).not.toHaveBeenCalled();
      expect(payments.markRefunded).toHaveBeenCalledWith(PAYMENT_ID, manager);
      expect(eventsWritten()[0]).toMatchObject({ payload: { amount: 0 } });
    });

    it.each([
      ['has no payment (cancelled before it was charged)', null],
      ['was declined', aPayment({ status: PaymentStatus.FAILED, failureReason: 'DECLINED' })],
      ['was already refunded', aPayment({ status: PaymentStatus.REFUNDED })],
    ])('refunds nothing for an order whose payment %s', async (_case, payment) => {
      payments.findByOrderId.mockResolvedValue(payment);

      expect(await service.refundOrder(anOrderCancelled())).toBe(true);

      expect(refund).not.toHaveBeenCalled();
      expect(payments.markRefunded).not.toHaveBeenCalled();
      expect(addToOutbox).not.toHaveBeenCalled();
    });

    it.each([
      ['a paid order', aPayment()],
      ['an order with no payment yet', null],
    ])(
      'remembers the cancellation of %s, so a late payment request is refused',
      async (_case, payment) => {
        payments.findByOrderId.mockResolvedValue(payment);

        await service.refundOrder(anOrderCancelled(CancelReason.PAYMENT_FAILED));

        expect(cancelled.record).toHaveBeenCalledExactlyOnceWith(
          ORDER_ID,
          CancelReason.PAYMENT_FAILED,
          manager,
        );
      },
    );

    it('records the event under its own consumer name, in the transaction', async () => {
      const cancelledEvent = anOrderCancelled();

      await service.refundOrder(cancelledEvent);

      expect(run).toHaveBeenCalledWith(
        manager,
        'payment-service.refund',
        cancelledEvent.eventId,
        expect.any(Function),
      );
    });

    it('fails, writing nothing, when the payment stopped being COMPLETED in the meantime', async () => {
      payments.markRefunded.mockResolvedValue(false);

      await expect(service.refundOrder(anOrderCancelled())).rejects.toThrow(
        `Payment ${PAYMENT_ID} changed while being refunded`,
      );
      expect(addToOutbox).not.toHaveBeenCalled();
    });

    it('passes on a gateway error, marking nothing, so the message is read again', async () => {
      const failure = new Error('wallet missing');
      refund.mockRejectedValue(failure);

      await expect(service.refundOrder(anOrderCancelled())).rejects.toBe(failure);
      expect(payments.markRefunded).not.toHaveBeenCalled();
    });

    it('does nothing for an event it has already handled', async () => {
      run.mockResolvedValue(false);

      expect(await service.refundOrder(anOrderCancelled())).toBe(false);
      expect(refund).not.toHaveBeenCalled();
    });
  });
});
