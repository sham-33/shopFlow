import { Injectable } from '@nestjs/common';
import { PaymentMethod } from '../domain/enums.js';
import { CardGateway } from './card.gateway.js';
import type { PaymentGateway } from './payment-gateway.js';
import { UpiGateway } from './upi.gateway.js';
import { WalletGateway } from './wallet.gateway.js';

/**
 * Picks the gateway for a payment method. The map is typed by PaymentMethod,
 * so adding a method without a gateway does not compile.
 */
@Injectable()
export class PaymentGatewayFactory {
  private readonly byMethod: Readonly<Record<PaymentMethod, PaymentGateway>>;

  constructor(wallet: WalletGateway, card: CardGateway, upi: UpiGateway) {
    this.byMethod = {
      [PaymentMethod.WALLET]: wallet,
      [PaymentMethod.CARD]: card,
      [PaymentMethod.UPI]: upi,
    };
    // A gateway in the wrong slot would charge by the wrong rules: stop the
    // service at start-up instead.
    for (const method of Object.values(PaymentMethod)) {
      const { method: wiredTo } = this.byMethod[method];
      if (wiredTo !== method) {
        throw new Error(`The ${method} gateway is wired to ${wiredTo}`);
      }
    }
  }

  public forMethod(method: PaymentMethod): PaymentGateway {
    return this.byMethod[method];
  }
}
