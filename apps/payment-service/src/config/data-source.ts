import { DataSource } from 'typeorm';
import { paymentDatabaseConfig } from './database.config.js';

/**
 * Used only by the TypeORM CLI (the `migration:*:payment` npm scripts), not
 * by the running app.
 */
export default new DataSource({
  ...paymentDatabaseConfig(),
  migrations: [`${import.meta.dirname}/../migrations/*.ts`],
});
