import { type PageRequest, toSkipTake } from '@app/common';
import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, In, IsNull, type Repository } from 'typeorm';
import { PaymentStatus } from '../domain/enums.js';
import { Payment } from '../entities/payment.entity.js';
import type { NewPayment, PaymentFilter, PaymentRepository } from './payment.repository.js';

@Injectable()
export class TypeOrmPaymentRepository implements PaymentRepository {
  constructor(private readonly dataSource: DataSource) {}

  public findById(id: string, manager?: EntityManager): Promise<Payment | null> {
    return this.payments(manager).findOneBy({ id });
  }

  public findByOrderId(orderId: string, manager?: EntityManager): Promise<Payment | null> {
    return this.payments(manager).findOneBy({ orderId });
  }

  public insert(payment: NewPayment, manager?: EntityManager): Promise<Payment> {
    const payments = this.payments(manager);
    return payments.save(payments.create({ ...payment, invoicePath: null }));
  }

  public async markRefunded(id: string, manager?: EntityManager): Promise<boolean> {
    const result = await this.payments(manager).update(
      { id, status: PaymentStatus.COMPLETED },
      { status: PaymentStatus.REFUNDED },
    );
    return (result.affected ?? 0) > 0;
  }

  public async setInvoicePath(
    id: string,
    fileName: string,
    manager?: EntityManager,
  ): Promise<void> {
    await this.payments(manager).update({ id }, { invoicePath: fileName });
  }

  public findPaidWithoutInvoice(limit: number, manager?: EntityManager): Promise<Payment[]> {
    return this.payments(manager).find({
      where: {
        status: In([PaymentStatus.COMPLETED, PaymentStatus.REFUNDED]),
        invoicePath: IsNull(),
      },
      order: { createdAt: 'ASC', id: 'ASC' },
      take: limit,
    });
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
