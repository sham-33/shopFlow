import { parseTokenArgs } from '../../src/auth/token-args.js';
import { CUSTOMER_ID } from '../builders/shopflow.builder.js';

describe('parseTokenArgs', () => {
  it('makes up a new customer each time, without admin rights, for 30 days', () => {
    const first = parseTokenArgs([]);

    expect(first).toMatchObject({ admin: false, days: 30 });
    expect(first.customerId).toMatch(/^[0-9a-f-]{36}$/);
    expect(parseTokenArgs([]).customerId).not.toBe(first.customerId);
  });

  it('takes the customer, in lower case as ShopFlow stores it, admin and the days', () => {
    const args = ['--customer', CUSTOMER_ID.toUpperCase(), '--admin', '--days', '7'];

    expect(parseTokenArgs(args)).toEqual({ customerId: CUSTOMER_ID, admin: true, days: 7 });
  });

  it.each([
    [['--customer', 'priya'], '--customer must be a customer ID'],
    [['--days', '0'], '--days must be a whole number from 1 to 365'],
    [['--days', '366'], '--days must be a whole number from 1 to 365'],
    [['--days', '1.5'], '--days must be a whole number from 1 to 365'],
    [['--days', 'soon'], '--days must be a whole number from 1 to 365'],
    [['--amdin'], "Unknown option '--amdin'"],
  ])('refuses %j', (args, message) => {
    expect(() => parseTokenArgs(args)).toThrow(message);
  });
});
