import { readEnv } from '@app/common';
import { DEFAULT_UPI_FAILURE_RATE } from '../constants.js';

/** Injection token for the UPI failure rate, a number from 0 to 1. */
export const UPI_FAILURE_RATE = Symbol('UPI_FAILURE_RATE');

/**
 * UPI_FAILURE_RATE: the share of UPI charges the fake bank declines, from 0
 * (never) to 1 (always). Defaults to 0.1 outside production; production must
 * set it.
 */
export function readUpiFailureRate(): number {
  const value = readEnv('UPI_FAILURE_RATE', { devDefault: DEFAULT_UPI_FAILURE_RATE });
  const rate = Number(value);
  if (value.trim() === '' || !Number.isFinite(rate) || rate < 0 || rate > 1) {
    throw new Error(`UPI_FAILURE_RATE must be a number from 0 to 1, got "${value}"`);
  }
  return rate;
}
