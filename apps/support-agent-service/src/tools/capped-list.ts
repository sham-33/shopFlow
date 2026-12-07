/**
 * The first `limit` items, and, when that is not all of them, a line that says
 * so, so the model does not take them for the whole list.
 *
 * @param total how many there are in all, when `items` is already only a part.
 */
export function cappedList<T>(
  items: readonly T[],
  limit: number,
  total: number = items.length,
): { items: T[]; showing?: string } {
  const shown = items.slice(0, limit);
  return shown.length < total
    ? { items: shown, showing: `showing ${shown.length} of ${total}` }
    : { items: shown };
}
