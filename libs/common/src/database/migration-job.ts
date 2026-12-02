import { Logger } from '@nestjs/common';
import { DataSource, type DataSourceOptions, type MigrationInterface } from 'typeorm';

/**
 * The files of a folder, bundled by rspack's `import.meta.webpackContext`:
 * `keys()` lists them and calling it with a key returns that module's exports.
 */
export interface BundledModules {
  keys(): string[];
  (key: string): Record<string, unknown>;
}

type MigrationClass = new () => MigrationInterface;

/** What the job needs from a DataSource; a parameter so tests can stand in for Postgres. */
export type MigrationDataSource = Pick<DataSource, 'initialize' | 'runMigrations' | 'destroy'>;

/**
 * The migration Job of a service (deploy/charts/shopflow-service): applies the
 * pending migrations, each in its own transaction, then closes the connection.
 * Kubernetes runs it before new pods start, so the schema is always ready for
 * them. Returns the names of the migrations it applied.
 *
 * @param migrationFiles every file in the service's migrations folder.
 */
export async function runMigrationJob(
  config: DataSourceOptions,
  migrationFiles: BundledModules,
  createDataSource: (options: DataSourceOptions) => MigrationDataSource = (options) =>
    new DataSource(options),
): Promise<string[]> {
  const logger = new Logger('MigrationJob');
  const migrations = migrationFiles
    .keys()
    .flatMap((key) =>
      Object.values(migrationFiles(key)).filter(
        (value): value is MigrationClass => typeof value === 'function',
      ),
    );
  const dataSource = createDataSource({
    ...config,
    migrations,
    migrationsTransactionMode: 'each',
  });
  await dataSource.initialize();
  try {
    const applied = (await dataSource.runMigrations()).map(({ name }) => name);
    logger.log(
      applied.length > 0
        ? `Applied ${applied.length} of ${migrations.length} migrations: ${applied.join(', ')}`
        : `The schema is up to date (${migrations.length} migrations)`,
    );
    return applied;
  } finally {
    await dataSource.destroy();
  }
}
