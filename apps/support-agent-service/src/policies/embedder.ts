/**
 * Turns text into a vector (a list of numbers) that stands for its meaning:
 * texts that mean the same get vectors that point the same way. Every vector
 * has length 1.
 */
export interface Embedder {
  embedPassages(texts: readonly string[]): Promise<number[][]>;
  embedQuery(text: string): Promise<number[]>;
}
