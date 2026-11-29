import { CommonModule, HealthModule } from '@app/common';
import { MessagingModule } from '@app/messaging';
import { Module } from '@nestjs/common';
import { SERVICE_NAME } from './constants.js';
import { DatabaseModule } from './modules/database.module.js';
import { PaymentsModule } from './modules/payments.module.js';
import { WalletsModule } from './modules/wallets.module.js';

@Module({
  imports: [
    CommonModule.forRoot({ serviceName: SERVICE_NAME }),
    DatabaseModule,
    HealthModule,
    // No handlers yet: OrderPaymentRequested and OrderCancelled come with the gateways.
    MessagingModule.forRoot({ serviceName: SERVICE_NAME }),
    PaymentsModule,
    WalletsModule,
  ],
})
export class AppModule {}
