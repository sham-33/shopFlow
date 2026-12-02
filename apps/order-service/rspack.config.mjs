// @ts-check
import { dirname, join } from 'node:path';

/**
 * The Nest CLI's rspack defaults, plus migrate.js next to main.js: the entry
 * point of the migration Job (see src/migrate.ts).
 *
 * @param {import('@rspack/core').Configuration} defaults
 * @returns {import('@rspack/core').Configuration}
 */
export default (defaults) => {
  const main = /** @type {string} */ (defaults.entry);
  return {
    ...defaults,
    entry: { main, migrate: join(dirname(main), 'migrate.ts') },
    output: { ...defaults.output, filename: 'apps/order-service/[name].js' },
  };
};
