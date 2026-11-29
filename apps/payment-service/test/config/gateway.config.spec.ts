import { readUpiFailureRate } from '../../src/config/gateway.config.js';

describe('readUpiFailureRate', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ['0', 0],
    ['0.25', 0.25],
    ['1', 1],
  ])('reads UPI_FAILURE_RATE=%s as %s', (value, rate) => {
    vi.stubEnv('UPI_FAILURE_RATE', value);

    expect(readUpiFailureRate()).toBe(rate);
  });

  it('declines 1 UPI charge in 10 outside production when it is not set', () => {
    vi.stubEnv('UPI_FAILURE_RATE', '');
    vi.stubEnv('NODE_ENV', 'development');

    expect(readUpiFailureRate()).toBe(0.1);
  });

  it('refuses to start in production without it', () => {
    vi.stubEnv('UPI_FAILURE_RATE', '');
    vi.stubEnv('NODE_ENV', 'production');

    expect(() => readUpiFailureRate()).toThrow(
      'Missing required environment variable UPI_FAILURE_RATE',
    );
  });

  it.each(['ten percent', '-0.1', '1.5', ' ', 'NaN'])('refuses UPI_FAILURE_RATE=%j', (value) => {
    vi.stubEnv('UPI_FAILURE_RATE', value);

    expect(() => readUpiFailureRate()).toThrow('UPI_FAILURE_RATE must be a number from 0 to 1');
  });
});
