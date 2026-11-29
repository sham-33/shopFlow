import { createDatabaseConfig } from '@app/common';
import { CancelledOrder, OutboxEvent, ProcessedEvent } from '@app/messaging';
import type { DataSourceOptions } from 'typeorm';
import { LOCAL_DATABASE } from '../constants.js';
import { Payment } from '../entities/payment.entity.js';
import { Wallet } from '../entities/wallet.entity.js';

/** Database settings shared by the app (modules/database.module.ts) and the TypeORM CLI (config/data-source.ts). */
export function paymentDatabaseConfig(): DataSourceOptions {
  return createDatabaseConfig({
    localDatabase: LOCAL_DATABASE,
    entities: [Payment, Wallet, OutboxEvent, ProcessedEvent, CancelledOrder],
  });
}
