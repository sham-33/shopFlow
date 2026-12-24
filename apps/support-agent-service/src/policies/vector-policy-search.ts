import type { Embedder } from './embedder.js';
import type { PolicyPassage, PolicySearch } from './policy-search.js';

interface IndexedPassage {
  passage: PolicyPassage;
  vector: readonly number[];
}

/**
 * Searches by meaning, in memory: it compares the query's vector with every
 * passage's. For a few dozen passages that takes less than a millisecond, so
 * it needs no vector database.
 */
export class VectorPolicySearch implements PolicySearch {
  private constructor(
    private readonly embedder: Embedder,
    private readonly index: readonly IndexedPassage[],
  ) {}

  public static async create(
    embedder: Embedder,
    passages: readonly PolicyPassage[],
  ): Promise<VectorPolicySearch> {
    // The heading often holds the very words a customer uses.
    const vectors = await embedder.embedPassages(
      passages.map(({ section, text }) => `${section}. ${text}`),
    );
    if (vectors.length !== passages.length) {
      throw new Error(`Got ${vectors.length} vectors for ${passages.length} passages`);
    }
    return new VectorPolicySearch(
      embedder,
      passages.map((passage, i) => ({ passage, vector: vectors[i] ?? [] })),
    );
  }

  public async search(query: string, limit: number): Promise<PolicyPassage[]> {
    const wanted = await this.embedder.embedQuery(query);
    return this.index
      .map(({ passage, vector }) => ({ passage, score: similarity(wanted, vector) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ passage }) => passage);
  }
}

/** Cosine similarity, which for vectors of length 1 is their dot product. */
function similarity(a: readonly number[], b: readonly number[]): number {
  return a.reduce((sum, value, i) => sum + value * (b[i] ?? 0), 0);
}
