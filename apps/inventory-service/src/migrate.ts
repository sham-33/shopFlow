import { type BundledModules, runMigrationJob } from '@app/common';
import { inventoryDatabaseConfig } from './config/database.config.js';

// Entry point of the migration Job (deploy/charts/shopflow-service), built to
// dist/migrate.js in the image. rspack bundles every file of migrations/, so a
// new migration is picked up without being listed anywhere.
const migrations = (
  import.meta as ImportMeta & {
    webpackContext(
      request: string,
      options: { recursive: boolean; regExp: RegExp },
    ): BundledModules;
  }
).webpackContext('./migrations', { recursive: false, regExp: /\.ts$/ });

await runMigrationJob(inventoryDatabaseConfig(), migrations);
