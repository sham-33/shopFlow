import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, In } from 'typeorm';
import type { ReservationStatus } from '../domain/enums.js';
import { StockReservation } from '../entities/stock-reservation.entity.js';
import type { NewReservation, StockReservationRepository } from './stock-reservation.repository.js';

@Injectable()
export class TypeOrmStockReservationRepository implements StockReservationRepository {
  constructor(private readonly dataSource: DataSource) {}

  public insert(
    reservations: NewReservation[],
    manager?: EntityManager,
  ): Promise<StockReservation[]> {
    const repository = (manager ?? this.dataSource.manager).getRepository(StockReservation);
    return repository.save(reservations.map((reservation) => repository.create(reservation)));
  }

  public findByOrderId(orderId: string, manager?: EntityManager): Promise<StockReservation[]> {
    return (manager ?? this.dataSource.manager)
      .getRepository(StockReservation)
      .find({ where: { orderId }, order: { productId: 'ASC' } });
  }

  public async changeStatus(
    ids: readonly string[],
    from: readonly ReservationStatus[],
    to: ReservationStatus,
    manager?: EntityManager,
  ): Promise<number> {
    // Conditional on the current status, so a reservation that someone else
    // moved on is never moved twice.
    const result = await (manager ?? this.dataSource.manager)
      .createQueryBuilder()
      .update(StockReservation)
      .set({ status: to })
      .where({ id: In([...ids]), status: In([...from]) })
      .execute();
    return result.affected ?? 0;
  }
}
