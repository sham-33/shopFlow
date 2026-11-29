import type { CancelReason } from '@app/contracts';
import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { CancelledOrder } from './cancelled-order.entity.js';
import type { CancelledOrderRepository } from './cancelled-order.repository.js';

@Injectable()
export class TypeOrmCancelledOrderRepository implements CancelledOrderRepository {
  public async record(
    orderId: string,
    reason: CancelReason,
    manager: EntityManager,
  ): Promise<void> {
    // INSERT … ON CONFLICT DO NOTHING: an order is cancelled once, with its first reason.
    await manager
      .createQueryBuilder()
      .insert()
      .into(CancelledOrder)
      .values({ orderId, reason })
      .orIgnore()
      .execute();
  }

  public isCancelled(orderId: string, manager: EntityManager): Promise<boolean> {
    return manager.getRepository(CancelledOrder).existsBy({ orderId });
  }
}
