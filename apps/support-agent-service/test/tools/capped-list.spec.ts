import { cappedList } from '../../src/tools/capped-list.js';

describe('cappedList', () => {
  it.each([
    ['an empty list', [], 3, undefined, { items: [] }],
    ['a list that fits', [1, 2], 3, undefined, { items: [1, 2] }],
    ['a list that just fits', [1, 2, 3], 3, undefined, { items: [1, 2, 3] }],
    ['a longer list', [1, 2, 3, 4], 3, undefined, { items: [1, 2, 3], showing: 'showing 3 of 4' }],
    ['one page of a longer list', [1, 2], 3, 37, { items: [1, 2], showing: 'showing 2 of 37' }],
  ])('%s', (_case, items, limit, total, expected) => {
    expect(cappedList<number>(items, limit, total)).toEqual(expected);
  });
});
