import type { PolicyPassage, PolicySearch } from '../../src/policies/policy-search.js';

export function aPassage(overrides: Partial<PolicyPassage> = {}): PolicyPassage {
  return {
    document: 'Refund Policy',
    section: 'How much you get back',
    page: 1,
    text: 'You get back the full amount you paid.',
    ...overrides,
  };
}

/** Returns the same passages for every query, and remembers the queries. */
export class FakePolicySearch implements PolicySearch {
  public readonly queries: string[] = [];

  constructor(private readonly passages: readonly PolicyPassage[] = []) {}

  public search(query: string, limit: number): Promise<PolicyPassage[]> {
    this.queries.push(query);
    return Promise.resolve(this.passages.slice(0, limit));
  }
}
