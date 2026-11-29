/**
 * Where the fake UPI gateway gets its randomness, so tests can fix it and
 * stay predictable.
 */
export interface RandomSource {
  /** A number from 0 (included) to 1 (excluded). */
  next(): number;
}

/** Injection token for RandomSource. */
export const RANDOM_SOURCE = Symbol('RANDOM_SOURCE');

/** The real one. Not for anything secret: Math.random is not cryptographically secure. */
export class MathRandomSource implements RandomSource {
  public next(): number {
    return Math.random();
  }
}
