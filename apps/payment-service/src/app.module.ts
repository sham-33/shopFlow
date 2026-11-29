import { CommonModule, HealthModule } from '@app/common';
import { MessagingModule } from '@app/messaging';
import { Module } from '@nestjs/common';
import { SERVICE_NAME } from './constants.js';
import { OrderCancelledHandler } from './messaging/handlers/order-cancelled.handler.js';
import { OrderPaymentRequestedHandler } from './messaging/handlers/order-payment-requested.handler.js';
import { DatabaseModule } from './modules/database.module.js';
import { PaymentsModule } from './modules/payments.module.js';
import { WalletsModule } from './modules/wallets.module.js';

@Module({
  imports: [
    CommonModule.forRoot({ serviceName: SERVICE_NAME }),
    DatabaseModule,
    HealthModule,
    MessagingModule.forRoot({
      serviceName: SERVICE_NAME,
      imports: [PaymentsModule],
      handlers: [OrderPaymentRequestedHandler, OrderCancelledHandler],
    }),
    PaymentsModule,
    WalletsModule,
  ],
})
export class AppModule {}
