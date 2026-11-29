import { type AnyEvent, CancelReason, EventType } from '@app/contracts';
import type { CancelledOrderRepository, IdempotentConsumer, OutboxService } from '@app/messaging';
import { Logger } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import type { Mocked } from 'vitest';
import { ReservationStatus } from '../../src/domain/enums.js';
import type { StockReservationRepository } from '../../src/repository/stock-reservation.repository.js';
import type { StockRepository } from '../../src/repository/stock.repository.js';
import { ReservationSettlementService } from '../../src/services/reservation-settlement.service.js';
import { PRODUCT_ID } from '../builders/product.builder.js';
import {
  CAP_ID,
  MUG_ID,
  ORDER_ID,
  aReservation,
  anOrderCancelled,
  anOrderConfirmed,
} from '../builders/reservation.builder.js';

const { RESERVED, COMMITTED, RELEASED } = ReservationStatus;

describe('ReservationSettlementService', () => {
  const manager = { name: 'transaction manager' } as unknown as EntityManager;
  const shirt = aReservation({ productId: PRODUCT_ID, quantity: 2 });
  const mug = aReservation({ productId: MUG_ID, quantity: 1 });
  let stock: Mocked<StockRepository>;
  let reservations: Mocked<StockReservationRepository>;
  let addToOutbox: ReturnType<typeof vi.fn<OutboxService['add']>>;
  let run: ReturnType<typeof vi.fn<IdempotentConsumer['run']>>;
  let recordCancelled: ReturnType<typeof vi.fn<CancelledOrderRepository['record']>>;
  let service: ReservationSettlementService;

  const eventsWritten = (): AnyEvent[] => addToOutbox.mock.calls.map(([, event]) => event);
  const givenReservations = (...rows: ReturnType<typeof aReservation>[]): void => {
    reservations.findByOrderId.mockResolvedValue(rows);
    reservations.changeStatus.mockImplementation((ids) => Promise.resolve(ids.length));
  };

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    stock = {
      reserve: vi.fn<StockRepository['reserve']>(),
      availableQuantities: vi.fn<StockRepository['availableQuantities']>(),
      commitReserved: vi.fn<StockRepository['commitReserved']>().mockResolvedValue(true),
      releaseReserved: vi.fn<StockRepository['releaseReserved']>().mockResolvedValue(true),
      returnSold: vi.fn<StockRepository['returnSold']>().mockResolvedValue(true),
    };
    reservations = {
      insert: vi.fn<StockReservationRepository['insert']>(),
      findByOrderId: vi.fn<StockReservationRepository['findByOrderId']>().mockResolvedValue([]),
      changeStatus: vi.fn<StockReservationRepository['changeStatus']>(),
    };
    addToOutbox = vi.fn<OutboxService['add']>().mockResolvedValue(undefined);
    recordCancelled = vi.fn<CancelledOrderRepository['record']>().mockResolvedValue(undefined);
    run = vi
      .fn<IdempotentConsumer['run']>()
      .mockImplementation(async (_manager, _consumer, _eventId, work) => {
        await work();
        return true;
      });
    service = new ReservationSettlementService(
      stock,
      reservations,
      { add: addToOutbox } as unknown as OutboxService,
      { run } as unknown as IdempotentConsumer,
      {
        transaction: (work: (m: EntityManager) => Promise<unknown>) => work(manager),
      } as unknown as DataSource,
      { record: recordCancelled, isCancelled: vi.fn() },
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('commitForOrder', () => {
    it('sells every reserved unit of the paid order: they leave reserved_qty', async () => {
      givenReservations(shirt, mug);

      expect(await service.commitForOrder(anOrderConfirmed())).toBe(true);

      expect(reservations.findByOrderId).toHaveBeenCalledWith(ORDER_ID, manager);
      expect(stock.commitReserved.mock.calls).toEqual([
        [PRODUCT_ID, 2, manager],
        [MUG_ID, 1, manager],
      ]);
      expect(reservations.changeStatus).toHaveBeenCalledExactlyOnceWith(
        [shirt.id, mug.id],
        [RESERVED],
        COMMITTED,
        manager,
      );
    });

    it('writes no event: nothing else waits for the sale', async () => {
      givenReservations(shirt);

      await service.commitForOrder(anOrderConfirmed());

      expect(addToOutbox).not.toHaveBeenCalled();
    });

    it.each([
      ['has no reservations', []],
      ['has only released ones', [aReservation({ status: RELEASED })]],
    ])('does nothing for an order that %s', async (_case, rows) => {
      givenReservations(...rows);

      expect(await service.commitForOrder(anOrderConfirmed())).toBe(true);

      expect(stock.commitReserved).not.toHaveBeenCalled();
      expect(reservations.changeStatus).not.toHaveBeenCalled();
    });

    it('records the event under its own consumer name, in the transaction', async () => {
      const event = anOrderConfirmed();

      await service.commitForOrder(event);

      expect(run).toHaveBeenCalledWith(
        manager,
        'inventory-service.stock-commit',
        event.eventId,
        expect.any(Function),
      );
    });

    it('fails loudly when fewer units are reserved than the reservation says, so nothing is kept', async () => {
      givenReservations(shirt);
      stock.commitReserved.mockResolvedValue(false);

      await expect(service.commitForOrder(anOrderConfirmed())).rejects.toThrow(
        `Stock of ${PRODUCT_ID} has fewer than 2 reserved units for order ${ORDER_ID}`,
      );
      expect(reservations.changeStatus).not.toHaveBeenCalled();
    });

    it('fails, so the message is read again, when a reservation moved on in the meantime', async () => {
      givenReservations(shirt, mug);
      reservations.changeStatus.mockResolvedValue(1);

      await expect(service.commitForOrder(anOrderConfirmed())).rejects.toThrow(
        `Reservations of order ${ORDER_ID} changed while being settled`,
      );
    });

    it('does nothing for an event it has already handled', async () => {
      run.mockResolvedValue(false);

      expect(await service.commitForOrder(anOrderConfirmed())).toBe(false);
      expect(reservations.findByOrderId).not.toHaveBeenCalled();
    });
  });

  describe('releaseForOrder', () => {
    it('gives reserved units back to available stock', async () => {
      givenReservations(shirt, mug);

      expect(await service.releaseForOrder(anOrderCancelled())).toBe(true);

      expect(stock.releaseReserved.mock.calls).toEqual([
        [PRODUCT_ID, 2, manager],
        [MUG_ID, 1, manager],
      ]);
      expect(stock.returnSold).not.toHaveBeenCalled();
    });

    it('gives sold units back when a paid order is cancelled', async () => {
      givenReservations(aReservation({ productId: CAP_ID, quantity: 3, status: COMMITTED }));

      await service.releaseForOrder(anOrderCancelled());

      expect(stock.returnSold).toHaveBeenCalledExactlyOnceWith(CAP_ID, 3, manager);
      expect(stock.releaseReserved).not.toHaveBeenCalled();
    });

    it('marks the reservations RELEASED, whether they were reserved or sold', async () => {
      const sold = aReservation({ productId: CAP_ID, status: COMMITTED });
      givenReservations(sold, shirt);

      await service.releaseForOrder(anOrderCancelled());

      expect(reservations.changeStatus).toHaveBeenCalledExactlyOnceWith(
        [sold.id, shirt.id],
        [RESERVED, COMMITTED],
        RELEASED,
        manager,
      );
    });

    it('writes StockReleased with what went back, caused by OrderCancelled', async () => {
      givenReservations(shirt, mug, aReservation({ productId: CAP_ID, status: RELEASED }));
      const cancelled = anOrderCancelled();

      await service.releaseForOrder(cancelled);

      expect(addToOutbox).toHaveBeenCalledExactlyOnceWith(manager, expect.anything());
      expect(eventsWritten()[0]).toMatchObject({
        eventType: EventType.STOCK_RELEASED,
        aggregateId: ORDER_ID,
        causationId: cancelled.eventId,
        payload: {
          orderId: ORDER_ID,
          items: [
            { productId: PRODUCT_ID, quantity: 2 },
            { productId: MUG_ID, quantity: 1 },
          ],
        },
      });
    });

    it.each([
      ['had nothing reserved (out of stock, or cancelled before reserving)', []],
      ['was already released', [aReservation({ status: RELEASED })]],
    ])('changes nothing and writes no event for an order that %s', async (_case, rows) => {
      givenReservations(...rows);

      expect(await service.releaseForOrder(anOrderCancelled())).toBe(true);

      expect(stock.releaseReserved).not.toHaveBeenCalled();
      expect(stock.returnSold).not.toHaveBeenCalled();
      expect(addToOutbox).not.toHaveBeenCalled();
    });

    it.each([
      ['with stock to give back', [aReservation()]],
      ['with nothing reserved', []],
    ])(
      'remembers the order is cancelled, %s, so a late OrderCreated is refused',
      async (_case, rows) => {
        givenReservations(...rows);

        await service.releaseForOrder(anOrderCancelled(CancelReason.PAYMENT_FAILED));

        expect(recordCancelled).toHaveBeenCalledExactlyOnceWith(
          ORDER_ID,
          CancelReason.PAYMENT_FAILED,
          manager,
        );
      },
    );

    it('records the event under its own consumer name, in the transaction', async () => {
      const event = anOrderCancelled();

      await service.releaseForOrder(event);

      expect(run).toHaveBeenCalledWith(
        manager,
        'inventory-service.stock-release',
        event.eventId,
        expect.any(Function),
      );
    });

    it.each([
      ['releaseReserved', shirt],
      ['returnSold', aReservation({ productId: CAP_ID, status: COMMITTED })],
    ] as const)(
      'fails loudly when %s finds the stock out of step, writing nothing',
      async (method, row) => {
        givenReservations(row);
        stock[method].mockResolvedValue(false);

        await expect(service.releaseForOrder(anOrderCancelled())).rejects.toThrow(
          `for order ${ORDER_ID}`,
        );
        expect(addToOutbox).not.toHaveBeenCalled();
      },
    );
  });
});
