import { Inject, Injectable } from '@nestjs/common';
import { UPI_FAILURE_RATE } from '../config/gateway.config.js';
import { DeclineReason, PaymentMethod } from '../domain/enums.js';
import type { ChargeRequest, ChargeResult, PaymentGateway } from './payment-gateway.js';
import { RANDOM_SOURCE, type RandomSource } from './random-source.js';

/**
 * A fake UPI bank: declines a share of charges at random (UPI_FAILURE_RATE,
 * 10% by default), to exercise the payment-failed path of the Saga. Tests
 * inject a fixed RandomSource.
 */
@Injectable()
export class UpiGateway implements PaymentGateway {
  public readonly method = PaymentMethod.UPI;

  constructor(
    @Inject(RANDOM_SOURCE) private readonly random: RandomSource,
    @Inject(UPI_FAILURE_RATE) private readonly failureRate: number,
  ) {}

  public charge(_request: ChargeRequest): Promise<ChargeResult> {
    // next() is below the rate that share of the time: never at 0, always at 1.
    return Promise.resolve(
      this.random.next() < this.failureRate
        ? { charged: false, reason: DeclineReason.DECLINED }
        : { charged: true },
    );
  }

  /** The bank returns the money; nothing is stored here. */
  public refund(): Promise<void> {
    return Promise.resolve();
  }
}
