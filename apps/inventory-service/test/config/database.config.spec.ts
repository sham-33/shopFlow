import { CancelledOrder, OutboxEvent, ProcessedEvent } from '@app/messaging';
import { inventoryDatabaseConfig } from '../../src/config/database.config.js';
import { ImportJob } from '../../src/entities/import-job.entity.js';
import { Product } from '../../src/entities/product.entity.js';
import { StockReservation } from '../../src/entities/stock-reservation.entity.js';
import { Stock } from '../../src/entities/stock.entity.js';

describe('inventoryDatabaseConfig', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('uses inventory_db locally and lists the inventory entities and the messaging tables', () => {
    vi.stubEnv('TYPEORM_DATABASE', '');

    expect(inventoryDatabaseConfig()).toMatchObject({
      database: 'inventory_db',
      entities: [
        Product,
        Stock,
        StockReservation,
        ImportJob,
        OutboxEvent,
        ProcessedEvent,
        CancelledOrder,
      ],
    });
  });
});
