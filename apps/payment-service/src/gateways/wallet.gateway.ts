import { Inject, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { DeclineReason, PaymentMethod } from '../domain/enums.js';
import type { Payment } from '../entities/payment.entity.js';
import { WALLET_REPOSITORY, type WalletRepository } from '../repository/wallet.repository.js';
import type { ChargeRequest, ChargeResult, PaymentGateway } from './payment-gateway.js';

/** Charges the customer's test wallet. Declines when the balance is too low. */
@Injectable()
export class WalletGateway implements PaymentGateway {
  public readonly method = PaymentMethod.WALLET;

  constructor(@Inject(WALLET_REPOSITORY) private readonly wallets: WalletRepository) {}

  public async charge(request: ChargeRequest, manager: EntityManager): Promise<ChargeResult> {
    // The check and the debit are one conditional UPDATE: two charges at
    // once can never take the balance below zero.
    return (await this.wallets.debit(request.customerId, request.amountPaise, manager))
      ? { charged: true }
      : { charged: false, reason: DeclineReason.INSUFFICIENT_BALANCE };
  }

  public async refund(payment: Payment, manager: EntityManager): Promise<void> {
    if (!(await this.wallets.credit(payment.customerId, payment.amountPaise, manager))) {
      throw new Error(
        `Cannot refund payment ${payment.id}: customer ${payment.customerId} has no wallet`,
      );
    }
  }
}
