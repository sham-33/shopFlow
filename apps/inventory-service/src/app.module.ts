import { CommonModule, HealthModule } from '@app/common';
import { MessagingModule } from '@app/messaging';
import { Module } from '@nestjs/common';
import { SERVICE_NAME } from './constants.js';
import { OrderCancelledHandler } from './messaging/handlers/order-cancelled.handler.js';
import { OrderConfirmedHandler } from './messaging/handlers/order-confirmed.handler.js';
import { OrderCreatedHandler } from './messaging/handlers/order-created.handler.js';
import { DatabaseModule } from './modules/database.module.js';
import { ProductsModule } from './modules/products.module.js';
import { StockReservationsModule } from './modules/stock-reservations.module.js';

@Module({
  imports: [
    CommonModule.forRoot({ serviceName: SERVICE_NAME }),
    DatabaseModule,
    HealthModule,
    MessagingModule.forRoot({
      serviceName: SERVICE_NAME,
      imports: [StockReservationsModule],
      handlers: [OrderCreatedHandler, OrderConfirmedHandler, OrderCancelledHandler],
    }),
    ProductsModule,
  ],
})
export class AppModule {}
