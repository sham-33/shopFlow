import { causedBy, createEvent, type EventEnvelope, EventType } from '@app/contracts';
import {
  CANCELLED_ORDER_REPOSITORY,
  type CancelledOrderRepository,
  IdempotentConsumer,
  OutboxService,
} from '@app/messaging';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { CONSUMER_NAMES } from '../constants.js';
import { ReservationStatus } from '../domain/enums.js';
import type { StockReservation } from '../entities/stock-reservation.entity.js';
import {
  STOCK_RESERVATION_REPOSITORY,
  type StockReservationRepository,
} from '../repository/stock-reservation.repository.js';
import { STOCK_REPOSITORY, type StockRepository } from '../repository/stock.repository.js';

const { RESERVED, COMMITTED, RELEASED } = ReservationStatus;

/**
 * Settles an order's reservations once the order is decided: sold when it is
 * paid (OrderConfirmed), given back when it is cancelled (OrderCancelled, the
 * Saga's undo step). Each change of stock and reservations commits with the
 * processed_events record.
 */
@Injectable()
export class ReservationSettlementService {
  private readonly logger = new Logger(ReservationSettlementService.name);

  constructor(
    @Inject(STOCK_REPOSITORY) private readonly stock: StockRepository,
    @Inject(STOCK_RESERVATION_REPOSITORY)
    private readonly reservations: StockReservationRepository,
    private readonly outbox: OutboxService,
    private readonly idempotent: IdempotentConsumer,
    private readonly dataSource: DataSource,
    @Inject(CANCELLED_ORDER_REPOSITORY) private readonly cancelled: CancelledOrderRepository,
  ) {}

  /**
   * The order was paid: its reserved units are sold and leave reserved_qty.
   *
   * @returns false if this OrderConfirmed was already handled.
   */
  public commitForOrder(event: EventEnvelope<EventType.ORDER_CONFIRMED>): Promise<boolean> {
    const { orderId } = event.payload;
    return this.settle(event, CONSUMER_NAMES.STOCK_COMMIT, async (manager) => {
      const reserved = await this.reservationsOf(orderId, [RESERVED], manager);
      if (reserved.length === 0) {
        this.logger.log(`Nothing reserved to sell for order ${orderId}`);
        return;
      }
      for (const { productId, quantity } of reserved) {
        if (!(await this.stock.commitReserved(productId, quantity, manager))) {
          throw fewerReserved(productId, quantity, orderId);
        }
      }
      await this.moveTo(COMMITTED, reserved, [RESERVED], orderId, manager);
      this.logger.log(`Sold the stock of order ${orderId}: ${reserved.length} item(s)`);
    });
  }

  /**
   * The order was cancelled: its units go back to available stock, whether
   * they were still reserved or already sold (a paid order the customer
   * cancelled). Answers StockReleased with what went back.
   *
   * @returns false if this OrderCancelled was already handled.
   */
  public releaseForOrder(event: EventEnvelope<EventType.ORDER_CANCELLED>): Promise<boolean> {
    const { orderId, reason } = event.payload;
    return this.settle(event, CONSUMER_NAMES.STOCK_RELEASE, async (manager) => {
      // Remembered even when nothing is held yet: an OrderCreated that comes
      // later from the retry topic is then refused instead of reserving.
      await this.cancelled.record(orderId, reason, manager);
      const held = await this.reservationsOf(orderId, [RESERVED, COMMITTED], manager);
      if (held.length === 0) {
        this.logger.log(`Nothing to release for order ${orderId}`);
        return;
      }
      for (const { productId, quantity, status } of held) {
        if (status === RESERVED) {
          if (!(await this.stock.releaseReserved(productId, quantity, manager))) {
            throw fewerReserved(productId, quantity, orderId);
          }
        } else if (!(await this.stock.returnSold(productId, quantity, manager))) {
          throw new Error(
            `Stock of ${productId} is missing; cannot return ${quantity} sold units for order ${orderId}`,
          );
        }
      }
      await this.moveTo(RELEASED, held, [RESERVED, COMMITTED], orderId, manager);
      await this.outbox.add(
        manager,
        createEvent(
          EventType.STOCK_RELEASED,
          {
            orderId,
            items: held.map(({ productId, quantity }) => ({
              productId,
              quantity,
            })),
          },
          causedBy(event),
        ),
      );
      this.logger.log(`Released the stock of order ${orderId}: ${held.length} item(s)`);
    });
  }

  private settle(
    event: EventEnvelope,
    consumer: string,
    work: (manager: EntityManager) => Promise<void>,
  ): Promise<boolean> {
    return this.dataSource.transaction((manager) =>
      this.idempotent.run(manager, consumer, event.eventId, () => work(manager)),
    );
  }

  /** The order's reservations in one of `statuses`, in product ID order (the order rows are locked in). */
  private async reservationsOf(
    orderId: string,
    statuses: readonly ReservationStatus[],
    manager: EntityManager,
  ): Promise<StockReservation[]> {
    const all = await this.reservations.findByOrderId(orderId, manager);
    return all.filter(({ status }) => statuses.includes(status));
  }

  /**
   * Moves the reservations on, but only those still in `from`. If any moved
   * meanwhile, everything rolls back and the message is read again.
   */
  private async moveTo(
    to: ReservationStatus,
    rows: readonly StockReservation[],
    from: readonly ReservationStatus[],
    orderId: string,
    manager: EntityManager,
  ): Promise<void> {
    const moved = await this.reservations.changeStatus(
      rows.map(({ id }) => id),
      from,
      to,
      manager,
    );
    if (moved !== rows.length) {
      throw new Error(`Reservations of order ${orderId} changed while being settled`);
    }
  }
}

/** Stock and reservations disagree: a bug, never a business case. */
function fewerReserved(productId: string, quantity: number, orderId: string): Error {
  return new Error(
    `Stock of ${productId} has fewer than ${quantity} reserved units for order ${orderId}`,
  );
}
