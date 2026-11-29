import {
  RETRY_BACKOFF_FACTOR,
  RETRY_FIXED_DELAY_MS,
  RETRY_INITIAL_DELAY_MS,
  RETRY_MAX_DELAY_MS,
} from '../constants.js';

/**
 * How long to wait before a retry (Strategy pattern, docs/plan.md, section
 * 6.6). The strategy comes from config, so the timing can change without
 * touching the retry logic.
 */
export interface BackoffStrategy {
  /** Milliseconds to wait before retry number `attempt` (1 for the first retry). */
  nextDelay(attempt: number): number;
}

/** Injection token for BackoffStrategy. */
export const BACKOFF_STRATEGY = Symbol('BACKOFF_STRATEGY');

/** The same wait every time. */
export class FixedBackoff implements BackoffStrategy {
  constructor(private readonly delayMs: number) {}

  public nextDelay(): number {
    return this.delayMs;
  }
}

/**
 * A wait that grows by `factor` each time, up to `maxMs`, so a struggling
 * dependency (a database restart, a lock held for a while) gets more room
 * each time.
 */
export class ExponentialBackoff implements BackoffStrategy {
  constructor(
    private readonly initialMs: number,
    private readonly factor: number,
    private readonly maxMs: number,
  ) {}

  public nextDelay(attempt: number): number {
    return Math.min(this.maxMs, this.initialMs * this.factor ** (attempt - 1));
  }
}

/**
 * RETRY_BACKOFF: `exponential` (the default: 1 s, 5 s, 25 s) or `fixed` (5 s
 * each time).
 */
export function readBackoffStrategy(): BackoffStrategy {
  const name = process.env.RETRY_BACKOFF || 'exponential';
  switch (name) {
    case 'exponential':
      return new ExponentialBackoff(
        RETRY_INITIAL_DELAY_MS,
        RETRY_BACKOFF_FACTOR,
        RETRY_MAX_DELAY_MS,
      );
    case 'fixed':
      return new FixedBackoff(RETRY_FIXED_DELAY_MS);
    default:
      throw new Error(`RETRY_BACKOFF must be "exponential" or "fixed", got "${name}"`);
  }
}
