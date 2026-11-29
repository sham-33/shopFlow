import { MathRandomSource } from '../../src/gateways/random-source.js';

describe('MathRandomSource', () => {
  it('returns numbers from 0 up to, but not including, 1', () => {
    const random = new MathRandomSource();

    const draws = Array.from({ length: 1000 }, () => random.next());

    expect(draws.every((n) => n >= 0 && n < 1)).toBe(true);
    expect(new Set(draws).size).toBeGreaterThan(1);
  });
});
