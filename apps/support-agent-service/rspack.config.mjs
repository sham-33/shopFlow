// @ts-check
import { dirname, join } from 'node:path';
import { rspack } from '@rspack/core';

/**
 * The Nest CLI's rspack defaults, plus the system prompts copied next to
 * main.js: they are Markdown files read at start (see src/prompts/load-prompt.ts).
 *
 * @param {import('@rspack/core').Configuration} defaults
 * @returns {import('@rspack/core').Configuration}
 */
export default (defaults) => {
  const main = /** @type {string} */ (defaults.entry);
  return {
    ...defaults,
    plugins: [
      ...(defaults.plugins ?? []),
      new rspack.CopyRspackPlugin({
        patterns: [
          {
            from: join(dirname(main), 'prompts/*.md'),
            to: 'apps/support-agent-service/[name][ext]',
          },
        ],
      }),
    ],
  };
};
