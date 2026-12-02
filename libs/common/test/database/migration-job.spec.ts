import type { DataSourceOptions, Migration } from 'typeorm';
import {
  type BundledModules,
  type MigrationDataSource,
  runMigrationJob,
} from '../../src/database/migration-job.js';

class CreateOrders {
  public async up(): Promise<void> {}
  public async down(): Promise<void> {}
}
class AddOutbox {
  public async up(): Promise<void> {}
  public async down(): Promise<void> {}
}

const CONFIG = { type: 'postgres', database: 'orders_db' } as DataSourceOptions;

/** Two migration files, as rspack bundles a migrations folder. */
function bundled(
  files: Record<string, Record<string, unknown>> = {
    './1-CreateOrders.ts': { CreateOrders },
    './2-AddOutbox.ts': { AddOutbox, ADD_OUTBOX_NOTE: 'not a class' },
  },
): BundledModules {
  const require = (key: string): Record<string, unknown> => files[key] ?? {};
  return Object.assign(require, { keys: () => Object.keys(files) });
}

function aDataSource(applied: string[] = []) {
  const dataSource = {
    initialize: vi.fn<MigrationDataSource['initialize']>(),
    runMigrations: vi
      .fn<MigrationDataSource['runMigrations']>()
      .mockResolvedValue(applied.map((name) => ({ name }) as Migration)),
    destroy: vi.fn<MigrationDataSource['destroy']>().mockResolvedValue(undefined),
  };
  return dataSource;
}

describe('runMigrationJob', () => {
  it('runs every migration class of the folder, each in its own transaction', async () => {
    const dataSource = aDataSource();
    const create = vi.fn((_options: DataSourceOptions) => dataSource);

    await runMigrationJob(CONFIG, bundled(), create);

    expect(create).toHaveBeenCalledWith({
      ...CONFIG,
      migrations: [CreateOrders, AddOutbox],
      migrationsTransactionMode: 'each',
    });
    expect(dataSource.initialize).toHaveBeenCalledBefore(dataSource.runMigrations);
  });

  it('returns the names of the migrations it applied, and closes the connection', async () => {
    const dataSource = aDataSource(['CreateOrders1', 'AddOutbox2']);

    expect(await runMigrationJob(CONFIG, bundled(), () => dataSource)).toEqual([
      'CreateOrders1',
      'AddOutbox2',
    ]);
    expect(dataSource.destroy).toHaveBeenCalledTimes(1);
  });

  it('applies nothing when the schema is up to date', async () => {
    expect(await runMigrationJob(CONFIG, bundled(), () => aDataSource([]))).toEqual([]);
  });

  it('closes the connection and fails when a migration fails', async () => {
    const dataSource = aDataSource();
    dataSource.runMigrations.mockRejectedValue(new Error('relation "orders" already exists'));

    await expect(runMigrationJob(CONFIG, bundled(), () => dataSource)).rejects.toThrow(
      'relation "orders" already exists',
    );
    expect(dataSource.destroy).toHaveBeenCalledTimes(1);
  });

  it('runs no migrations for an empty folder', async () => {
    const dataSource = aDataSource();
    const create = vi.fn((_options: DataSourceOptions) => dataSource);

    await runMigrationJob(CONFIG, bundled({}), create);

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ migrations: [] }));
  });
});
