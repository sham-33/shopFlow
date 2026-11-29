import {
  type BackoffStrategy,
  ExponentialBackoff,
  FixedBackoff,
  readBackoffStrategy,
} from '../../src/retry/backoff.js';

describe('FixedBackoff', () => {
  it('waits the same time before every attempt', () => {
    // Used through the interface, as the retry logic does.
    const backoff: BackoffStrategy = new FixedBackoff(5000);

    expect([1, 2, 3].map((attempt) => backoff.nextDelay(attempt))).toEqual([5000, 5000, 5000]);
  });
});

describe('ExponentialBackoff', () => {
  it('multiplies the wait by the factor for each attempt: 1 s, 5 s, 25 s', () => {
    const backoff = new ExponentialBackoff(1000, 5, 30_000);

    expect([1, 2, 3].map((attempt) => backoff.nextDelay(attempt))).toEqual([1000, 5000, 25_000]);
  });

  it('never waits longer than the maximum', () => {
    const backoff = new ExponentialBackoff(1000, 5, 30_000);

    expect(backoff.nextDelay(4)).toBe(30_000);
    expect(backoff.nextDelay(50)).toBe(30_000);
  });
});

describe('readBackoffStrategy', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('uses exponential backoff (1 s, 5 s, 25 s) when RETRY_BACKOFF is not set', () => {
    vi.stubEnv('RETRY_BACKOFF', '');

    const backoff = readBackoffStrategy();

    expect(backoff).toBeInstanceOf(ExponentialBackoff);
    expect([1, 2, 3].map((attempt) => backoff.nextDelay(attempt))).toEqual([1000, 5000, 25_000]);
  });

  it('uses a fixed 5 s wait for RETRY_BACKOFF=fixed', () => {
    vi.stubEnv('RETRY_BACKOFF', 'fixed');

    const backoff = readBackoffStrategy();

    expect(backoff).toBeInstanceOf(FixedBackoff);
    expect(backoff.nextDelay(3)).toBe(5000);
  });

  it('refuses an unknown strategy, naming the ones it knows', () => {
    vi.stubEnv('RETRY_BACKOFF', 'linear');

    expect(() => readBackoffStrategy()).toThrow(
      'RETRY_BACKOFF must be "exponential" or "fixed", got "linear"',
    );
  });
});
