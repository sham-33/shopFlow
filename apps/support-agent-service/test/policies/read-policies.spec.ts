import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CARD_LIMIT_PAISE,
  MAX_TOP_UP_RUPEES,
  MAX_WALLET_BALANCE_PAISE,
} from '../../../payment-service/src/constants.js';
import {
  MAX_ITEMS_PER_ORDER,
  MAX_QUANTITY_PER_ITEM,
} from '../../../order-service/src/constants.js';
import { readPolicies } from '../../src/policies/read-policies.js';

const rupees = (amount: number): string => `Rs ${amount.toLocaleString('en-IN')}`;

describe('the policy PDFs', () => {
  it('are read section by section', async () => {
    const passages = await readPolicies();
    const sectionsOf = (title: string): string[] =>
      passages.filter(({ document }) => document === title).map(({ section }) => section);

    expect(sectionsOf('ShopFlow Cancellation and Refund Policy')).toEqual([
      'ShopFlow Cancellation and Refund Policy',
      'When you can cancel an order',
      'Cancelling part of an order',
      'How much you get back',
      'How and when the refund is paid',
      'When a payment fails',
      'When an item is out of stock',
      'Returns and exchanges',
    ]);
    expect(sectionsOf('ShopFlow Shopping Policy')).toHaveLength(9);
  });

  // The PDFs are written by hand, so a limit changed in a service must fail here.
  it.each([
    ['Ways to pay', `at most ${rupees(CARD_LIMIT_PAISE / 100)} per order`],
    ['ShopFlow wallet', `add up to ${rupees(MAX_TOP_UP_RUPEES)} to`],
    ['ShopFlow wallet', `hold at most ${rupees(MAX_WALLET_BALANCE_PAISE / 100)}.`],
    ['Order limits and changes', `up to ${MAX_ITEMS_PER_ORDER} different products`],
    ['Order limits and changes', `up to ${MAX_QUANTITY_PER_ITEM} units`],
  ])('state the limit the services enforce: %s, "%s"', async (section, limit) => {
    const passage = (await readPolicies()).find((candidate) => candidate.section === section);

    expect(passage?.text).toContain(limit);
  });
});

describe('readPolicies', () => {
  it('fails when the folder has no policies', async () => {
    const empty = await mkdtemp(join(tmpdir(), 'policies-'));
    try {
      await expect(readPolicies(empty)).rejects.toThrow('No policy text found');
    } finally {
      await rm(empty, { recursive: true });
    }
  });
});
