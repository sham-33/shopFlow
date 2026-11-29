import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WalletsController } from '../controllers/wallets.controller.js';
import { Wallet } from '../entities/wallet.entity.js';
import { TypeOrmWalletRepository } from '../repository/typeorm-wallet.repository.js';
import { WALLET_REPOSITORY } from '../repository/wallet.repository.js';
import { WalletsService } from '../services/wallets.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Wallet])],
  controllers: [WalletsController],
  providers: [WalletsService, { provide: WALLET_REPOSITORY, useClass: TypeOrmWalletRepository }],
})
export class WalletsModule {}
