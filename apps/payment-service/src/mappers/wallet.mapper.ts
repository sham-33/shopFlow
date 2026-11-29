import { paiseToRupees } from '@app/common';
import { WALLET_CURRENCY } from '../constants.js';
import type { WalletResponseDto } from '../dto/wallet-response.dto.js';
import type { Wallet } from '../entities/wallet.entity.js';

// Converts wallets (paise) into the API's shape (rupees). Nothing else.

export function toWalletResponse(wallet: Wallet): WalletResponseDto {
  return {
    customerId: wallet.customerId,
    balance: paiseToRupees(wallet.balancePaise),
    currency: WALLET_CURRENCY,
    createdAt: wallet.createdAt.toISOString(),
    updatedAt: wallet.updatedAt.toISOString(),
  };
}
