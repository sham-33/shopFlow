// @ts-check
import { dirname, join } from 'node:path';

/**
 * The Nest CLI's rspack defaults, plus the invoice worker as a second entry.
 * Piscina loads a worker from its own file, so it cannot live inside the
 * single main.js bundle: it is built to workers/invoice-pdf.worker.js next to it.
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
      'workers/invoice-pdf.worker': join(dirname(main), 'workers/invoice-pdf.worker.ts'),
    },
    output: { ...defaults.output, filename: 'apps/payment-service/[name].js' },
  };
};
