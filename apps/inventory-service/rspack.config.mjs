// @ts-check
import { dirname, join } from 'node:path';

/**
 * The Nest CLI's rspack defaults, plus the CSV worker as a second entry.
 * Piscina loads a worker from its own file, so it cannot live inside the
 * single main.js bundle: it is built to workers/csv-import.worker.js next to it.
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
    },
    output: { ...defaults.output, filename: 'apps/inventory-service/[name].js' },
  };
};
