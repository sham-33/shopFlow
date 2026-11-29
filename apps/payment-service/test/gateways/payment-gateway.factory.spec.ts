import { PaymentMethod } from '../../src/domain/enums.js';
import { CardGateway } from '../../src/gateways/card.gateway.js';
import { PaymentGatewayFactory } from '../../src/gateways/payment-gateway.factory.js';
import { UpiGateway } from '../../src/gateways/upi.gateway.js';
import { WalletGateway } from '../../src/gateways/wallet.gateway.js';
import type { WalletRepository } from '../../src/repository/wallet.repository.js';

describe('PaymentGatewayFactory', () => {
  const wallet = new WalletGateway({} as WalletRepository);
  const card = new CardGateway();
  const upi = new UpiGateway({ next: () => 0.5 }, 0.1);
  const factory = new PaymentGatewayFactory(wallet, card, upi);

  it.each([
    [PaymentMethod.WALLET, wallet],
    [PaymentMethod.CARD, card],
    [PaymentMethod.UPI, upi],
  ])('picks the %s gateway', (method, gateway) => {
    expect(factory.forMethod(method)).toBe(gateway);
  });

  it.each(Object.values(PaymentMethod))('has a gateway for %s, and it says so', (method) => {
    expect(factory.forMethod(method).method).toBe(method);
  });

  it('refuses gateways wired to the wrong methods, at start-up', () => {
    expect(() => new PaymentGatewayFactory(wallet, upi as unknown as CardGateway, upi)).toThrow(
      'The CARD gateway is wired to UPI',
    );
  });
});
