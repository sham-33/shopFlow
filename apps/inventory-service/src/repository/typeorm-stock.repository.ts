import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, In } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity.js';
import { Stock } from '../entities/stock.entity.js';
import type { StockRepository } from './stock.repository.js';

@Injectable()
export class TypeOrmStockRepository implements StockRepository {
  constructor(private readonly dataSource: DataSource) {}

  public async reserve(
    productId: string,
    quantity: number,
    manager?: EntityManager,
  ): Promise<boolean> {
    // The check and the change are one statement, so two orders can never
    // both take the last unit. TypeORM also bumps the version column.
    const result = await (manager ?? this.dataSource.manager)
      .createQueryBuilder()
      .update(Stock)
      .set({
        availableQty: () => 'available_qty - :quantity',
        reservedQty: () => 'reserved_qty + :quantity',
      })
      .where('product_id = :productId AND available_qty >= :quantity', {
        productId,
        quantity,
      })
      .execute();
    return (result.affected ?? 0) > 0;
  }

  public commitReserved(
    productId: string,
    quantity: number,
    manager?: EntityManager,
  ): Promise<boolean> {
    return this.change(manager, productId, quantity, {
      set: { reservedQty: () => 'reserved_qty - :quantity' },
      onlyIf: 'reserved_qty >= :quantity',
    });
  }

  public releaseReserved(
    productId: string,
    quantity: number,
    manager?: EntityManager,
  ): Promise<boolean> {
    return this.change(manager, productId, quantity, {
      set: {
        availableQty: () => 'available_qty + :quantity',
        reservedQty: () => 'reserved_qty - :quantity',
      },
      onlyIf: 'reserved_qty >= :quantity',
    });
  }

  public returnSold(
    productId: string,
    quantity: number,
    manager?: EntityManager,
  ): Promise<boolean> {
    return this.change(manager, productId, quantity, {
      set: { availableQty: () => 'available_qty + :quantity' },
    });
  }

  public async availableQuantities(
    productIds: string[],
    manager?: EntityManager,
  ): Promise<Map<string, number>> {
    const rows = await (manager ?? this.dataSource.manager).getRepository(Stock).find({
      select: { productId: true, availableQty: true },
      where: { productId: In(productIds) },
    });
    return new Map(rows.map(({ productId, availableQty }) => [productId, availableQty]));
  }

  /**
   * One UPDATE of one stock row, with an optional condition in the same
   * statement, so concurrent changes never overwrite each other. TypeORM
   * also bumps the version column.
   */
  private async change(
    manager: EntityManager | undefined,
    productId: string,
    quantity: number,
    { set, onlyIf }: { set: QueryDeepPartialEntity<Stock>; onlyIf?: string },
  ): Promise<boolean> {
    const result = await (manager ?? this.dataSource.manager)
      .createQueryBuilder()
      .update(Stock)
      .set(set)
      .where(onlyIf ? `product_id = :productId AND ${onlyIf}` : 'product_id = :productId', {
        productId,
        quantity,
      })
      .execute();
    return (result.affected ?? 0) > 0;
  }
}
