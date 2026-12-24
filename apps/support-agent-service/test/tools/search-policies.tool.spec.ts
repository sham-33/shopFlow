import { SearchPoliciesTool } from '../../src/tools/search-policies.tool.js';
import { aRunContext } from '../builders/run.builder.js';
import { aPassage, FakePolicySearch } from '../fakes/fake.policy-search.js';

describe('SearchPoliciesTool', () => {
  it('returns the best 3 passages, with where they come from', async () => {
    const policies = new FakePolicySearch([1, 2, 3, 4].map((page) => aPassage({ page })));

    const { content, isError } = await new SearchPoliciesTool(policies).run(
      { query: '  refund time ' },
      aRunContext(),
    );

    expect(isError).toBe(false);
    expect(JSON.parse(content)).toEqual({
      passages: [aPassage({ page: 1 }), aPassage({ page: 2 }), aPassage({ page: 3 })],
    });
    expect(policies.queries).toEqual(['refund time']);
  });

  it.each(['', '   ', 'x'.repeat(301)])('rejects the query "%s"', async (query) => {
    const policies = new FakePolicySearch();

    const { isError } = await new SearchPoliciesTool(policies).run({ query }, aRunContext());

    expect(isError).toBe(true);
    expect(policies.queries).toEqual([]);
  });
});
