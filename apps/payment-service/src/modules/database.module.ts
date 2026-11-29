import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { paymentDatabaseConfig } from '../config/database.config.js';

/**
 * Opens the connection to payment_db. Feature modules register their
 * entities with `TypeOrmModule.forFeature([...])`.
 */
@Module({
  imports: [TypeOrmModule.forRootAsync({ useFactory: paymentDatabaseConfig })],
})
export class DatabaseModule {}
