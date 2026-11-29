import { Module } from '@nestjs/common';
import { readUpiFailureRate, UPI_FAILURE_RATE } from '../config/gateway.config.js';
import { CardGateway } from '../gateways/card.gateway.js';
import { PaymentGatewayFactory } from '../gateways/payment-gateway.factory.js';
import { MathRandomSource, RANDOM_SOURCE } from '../gateways/random-source.js';
import { UpiGateway } from '../gateways/upi.gateway.js';
import { WalletGateway } from '../gateways/wallet.gateway.js';
import { WalletsModule } from './wallets.module.js';

/** The fake payment gateways, one per method, behind PaymentGatewayFactory. */
@Module({
  imports: [WalletsModule],
  providers: [
    WalletGateway,
    CardGateway,
    UpiGateway,
    PaymentGatewayFactory,
    { provide: RANDOM_SOURCE, useValue: new MathRandomSource() },
    // Read at start-up, so a bad UPI_FAILURE_RATE stops the service at once.
    { provide: UPI_FAILURE_RATE, useFactory: readUpiFailureRate },
  ],
  exports: [PaymentGatewayFactory],
})
export class GatewaysModule {}
