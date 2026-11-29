import type { EntityManager } from 'typeorm';
import type { ReservationStatus } from '../domain/enums.js';
import type { StockReservation } from '../entities/stock-reservation.entity.js';

export interface NewReservation {
  orderId: string;
  productId: string;
  quantity: number;
  status: ReservationStatus;
}

/** The stock_reservations rows: which order holds which units. */
export interface StockReservationRepository {
  /** Inserts the rows and returns them with their IDs, in the same order. */
  insert(reservations: NewReservation[], manager?: EntityManager): Promise<StockReservation[]>;

  /** The order's reservations, in product ID order (the order stock rows are locked in). */
  findByOrderId(orderId: string, manager?: EntityManager): Promise<StockReservation[]>;

  /**
   * Moves the reservations to `to`, but only those still in one of `from`.
   * Returns how many changed.
   */
  changeStatus(
    ids: readonly string[],
    from: readonly ReservationStatus[],
    to: ReservationStatus,
    manager?: EntityManager,
  ): Promise<number>;
}

/** Injection token for StockReservationRepository. */
export const STOCK_RESERVATION_REPOSITORY = Symbol('STOCK_RESERVATION_REPOSITORY');
