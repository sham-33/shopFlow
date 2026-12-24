import { MAX_PASSAGE_CHARS } from '../../src/constants.js';
import { splitPolicy } from '../../src/policies/split-policy.js';

describe('splitPolicy', () => {
  it('makes one passage of each numbered section, with its page', () => {
    const pages = [
      'The Policy\nAn intro.\n1. First rule\nLine one\nline two.',
      '2. Second rule\nMore.',
    ];

    expect(splitPolicy('The Policy', pages)).toEqual([
      { document: 'The Policy', section: 'The Policy', page: 1, text: 'An intro.' },
      { document: 'The Policy', section: 'First rule', page: 1, text: 'Line one line two.' },
      { document: 'The Policy', section: 'Second rule', page: 2, text: 'More.' },
    ]);
  });

  it('keeps a section together that goes on on the next page', () => {
    expect(splitPolicy('P', ['1. Rule\nstarts here', 'and ends here.'])).toEqual([
      { document: 'P', section: 'Rule', page: 1, text: 'starts here and ends here.' },
    ]);
  });

  it('splits a section too long for the model, losing nothing', () => {
    const line = 'x'.repeat(500);
    const passages = splitPolicy('P', [`1. Long\n${[line, line, line].join('\n')}`]);

    expect(passages.map(({ section }) => section)).toEqual(['Long', 'Long']);
    expect(passages.every(({ text }) => text.length <= MAX_PASSAGE_CHARS)).toBe(true);
    expect(passages.map(({ text }) => text).join(' ')).toBe([line, line, line].join(' '));
  });

  it('does not take a number inside the text for a heading', () => {
    expect(splitPolicy('P', ['1. Rule\nIt takes\n5 to 7 days, or\n10.5 at most.'])).toHaveLength(1);
  });

  it('finds nothing in an empty document', () => {
    expect(splitPolicy('P', ['', ' \n '])).toEqual([]);
  });
});
