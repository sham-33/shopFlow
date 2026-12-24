import { MAX_PASSAGE_CHARS } from '../constants.js';
import type { PolicyPassage } from './policy-search.js';

/** "3. How much you get back": policy sections are numbered. */
const HEADING = /^\d{1,2}\. (?=[A-Z])/;

/**
 * Splits a document at its numbered headings, so that a passage holds one
 * whole rule. A section too long for the embedding model becomes several
 * passages. What stands before the first heading goes under the title.
 *
 * @param pages the text of each page, one line of the PDF per line.
 */
export function splitPolicy(document: string, pages: readonly string[]): PolicyPassage[] {
  const passages: PolicyPassage[] = [];
  let section = document;
  let current: PolicyPassage | null = null;

  for (const [index, page] of pages.entries()) {
    for (const line of page.split('\n').map((raw) => raw.trim())) {
      if (line === '' || line === document) {
        continue;
      }
      if (HEADING.test(line)) {
        section = line.replace(HEADING, '');
        current = null;
        continue;
      }
      if (current === null || current.text.length + line.length + 1 > MAX_PASSAGE_CHARS) {
        current = { document, section, page: index + 1, text: line };
        passages.push(current);
      } else {
        current.text += ` ${line}`;
      }
    }
  }
  return passages;
}
