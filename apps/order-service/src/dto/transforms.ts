/** class-transformer helper: coupon codes are stored and matched in upper case. */
export const toUpperCase = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.toUpperCase() : value;

/**
 * class-transformer helper for UUIDs. Postgres accepts any case but returns
 * lower case, so IDs are compared in lower case everywhere in code.
 */
export const toLowerCase = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.toLowerCase() : value;
