import { toWalletResponse } from '../../src/mappers/wallet.mapper.js';
import { CUSTOMER_ID, aWallet } from '../builders/payment.builder.js';

describe('toWalletResponse', () => {
  it('gives the balance in rupees, in INR', () => {
    expect(toWalletResponse(aWallet({ balancePaise: 150050 }))).toEqual({
      customerId: CUSTOMER_ID,
      balance: 1500.5,
      currency: 'INR',
      createdAt: '2026-11-29T10:00:00.000Z',
      updatedAt: '2026-11-29T10:00:00.000Z',
    });
  });

  it('shows an empty wallet as 0', () => {
    expect(toWalletResponse(aWallet({ balancePaise: 0 })).balance).toBe(0);
  });
});
