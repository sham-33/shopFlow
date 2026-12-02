// @ts-check
import { dirname, join } from 'node:path';

/**
 * The Nest CLI's rspack defaults, plus two more entries next to main.js:
 * - workers/csv-import.worker.js: Piscina loads a worker from its own file, so
 *   the CSV worker cannot live inside the main.js bundle;
 * - migrate.js: the migration Job's entry point (see src/migrate.ts).
 *
 * @param {import('@rspack/core').Configuration} defaults
 * @returns {import('@rspack/core').Configuration}
 */
export default (defaults) => {
  const main = /** @type {string} */ (defaults.entry);
  return {
    ...defaults,
    entry: {
      main,
      'workers/csv-import.worker': join(dirname(main), 'workers/csv-import.worker.ts'),
      migrate: join(dirname(main), 'migrate.ts'),
    },
    output: { ...defaults.output, filename: 'apps/inventory-service/[name].js' },
  };
};
