import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { DataSource, type DataSourceOptions, type MigrationInterface } from 'typeorm';

/** The Postgres that docker-compose.yml runs, so tests see the same behaviour. */
const POSTGRES_IMAGE = 'postgres:16';

export interface TestDatabase {
  readonly dataSource: DataSource;
  /** Closes the connections and removes the container. */
  stop(): Promise<void>;
}

/**
 * A throwaway Postgres in Docker, with a service's real migrations applied,
 * for integration tests (*.int-spec.ts). Start one per test file in
 * beforeAll and stop it in afterAll.
 *
 * @param config the service's own database config, for its entities.
 * @param migrationsDir the service's src/migrations folder.
 */
export async function startTestDatabase(
  config: DataSourceOptions,
  migrationsDir: string,
): Promise<TestDatabase> {
  if (config.type !== 'postgres') {
    throw new Error(`Integration tests run on Postgres, not ${config.type}`);
  }
  const container = await new PostgreSqlContainer(POSTGRES_IMAGE).start();
  const dataSource = new DataSource({
    ...config,
    host: container.getHost(),
    port: container.getPort(),
    username: container.getUsername(),
    password: container.getPassword(),
    database: container.getDatabase(),
    migrations: await loadMigrations(migrationsDir),
    logging: ['error'],
  });
  await dataSource.initialize();
  await dataSource.runMigrations();
  return {
    dataSource,
    stop: async () => {
      await dataSource.destroy();
      await container.stop();
    },
  };
}

type MigrationClass = new () => MigrationInterface;

/** Every migration class in the folder, loaded through Vitest so the TypeScript is compiled. */
async function loadMigrations(dir: string): Promise<MigrationClass[]> {
  const files = readdirSync(dir).filter((file) => file.endsWith('.ts'));
  const modules = await Promise.all(
    files.map((file) => import(join(dir, file)) as Promise<Record<string, unknown>>),
  );
  return modules.flatMap((module) =>
    Object.values(module).filter((value): value is MigrationClass => typeof value === 'function'),
  );
}
