import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { DEFAULT_TOKEN_DAYS, MAX_TOKEN_DAYS } from '../constants.js';
import type { NewToken } from './access-tokens.js';

/**
 * What `npm run mcp:token` was asked for: `--customer <uuid>` (a new customer
 * without it), `--admin` and `--days <n>`. Throws on anything else, so a typo
 * cannot quietly make a different token.
 */
export function parseTokenArgs(args: string[]): NewToken {
  const { values } = parseArgs({
    args,
    options: {
      customer: { type: 'string' },
      admin: { type: 'boolean', default: false },
      days: { type: 'string', default: String(DEFAULT_TOKEN_DAYS) },
    },
  });
  const customerId = values.customer ?? randomUUID();
  if (!z.uuid().safeParse(customerId).success) {
    throw new Error(`--customer must be a customer ID (a UUID), got "${customerId}"`);
  }
  const days = Number(values.days);
  if (!Number.isInteger(days) || days < 1 || days > MAX_TOKEN_DAYS) {
    throw new Error(
      `--days must be a whole number from 1 to ${MAX_TOKEN_DAYS}, got "${values.days}"`,
    );
  }
  return { customerId: customerId.toLowerCase(), admin: values.admin, days };
}
