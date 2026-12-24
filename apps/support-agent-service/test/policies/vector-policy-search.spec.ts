import type { Embedder } from '../../src/policies/embedder.js';
import { VectorPolicySearch } from '../../src/policies/vector-policy-search.js';
import { aPassage } from '../fakes/fake.policy-search.js';

const refund = aPassage({ section: 'Refunds', text: 'Money back.' });
const coupon = aPassage({ section: 'Coupons', text: 'One per order.' });
const mixed = aPassage({ section: 'Both', text: 'A bit of each.' });

/** Two directions of meaning: refunds and coupons. */
const VECTORS: Record<string, number[]> = {
  'Refunds. Money back.': [1, 0],
  'Coupons. One per order.': [0, 1],
  'Both. A bit of each.': [0.6, 0.8],
  'about refunds': [1, 0],
  'about coupons': [0, 1],
};
const embedder: Embedder = {
  embedPassages: (texts) => Promise.resolve(texts.map((text) => VECTORS[text] ?? [])),
  embedQuery: (text) => Promise.resolve(VECTORS[text] ?? []),
};

describe('VectorPolicySearch', () => {
  it.each([
    ['about refunds', [refund, mixed, coupon]],
    ['about coupons', [coupon, mixed, refund]],
  ])('puts the closest passages first: %s', async (query, expected) => {
    const search = await VectorPolicySearch.create(embedder, [coupon, mixed, refund]);

    await expect(search.search(query, 3)).resolves.toEqual(expected);
  });

  it('returns no more than asked for', async () => {
    const search = await VectorPolicySearch.create(embedder, [coupon, mixed, refund]);

    await expect(search.search('about refunds', 1)).resolves.toEqual([refund]);
  });

  it('refuses an index with a vector missing', async () => {
    const broken: Embedder = { ...embedder, embedPassages: () => Promise.resolve([[1, 0]]) };

    await expect(VectorPolicySearch.create(broken, [refund, coupon])).rejects.toThrow(
      'Got 1 vectors for 2 passages',
    );
  });
});
