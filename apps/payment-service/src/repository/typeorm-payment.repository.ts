import { type PageRequest, toSkipTake } from '@app/common';
import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, type Repository } from 'typeorm';
import { Payment } from '../entities/payment.entity.js';
import type { PaymentFilter, PaymentRepository } from './payment.repository.js';

@Injectable()
export class TypeOrmPaymentRepository implements PaymentRepository {
  constructor(private readonly dataSource: DataSource) {}

  public findById(id: string, manager?: EntityManager): Promise<Payment | null> {
    return this.payments(manager).findOneBy({ id });
  }

  public async list(
    { orderId }: PaymentFilter,
    page: PageRequest,
  ): Promise<{ items: Payment[]; totalItems: number }> {
    const { skip, take } = toSkipTake(page);
    const [items, totalItems] = await this.payments().findAndCount({
      // Only the filters given: TypeORM refuses an undefined where value.
      where: { ...(orderId !== undefined && { orderId }) },
      order: { createdAt: 'DESC', id: 'ASC' },
      skip,
      take,
    });
    return { items, totalItems };
  }

  private payments(manager?: EntityManager): Repository<Payment> {
    return (manager ?? this.dataSource.manager).getRepository(Payment);
  }
}
