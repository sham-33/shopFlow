import { env, type FeatureExtractionPipeline, pipeline } from '@huggingface/transformers';
import { EMBEDDING_MODEL, EMBEDDING_QUERY_PREFIX, LOCAL_MODEL_DIR } from '../constants.js';
import type { Embedder } from './embedder.js';

/**
 * An open embedding model that runs in this process: the Claude API has none.
 * It needs no key, and no text leaves the machine. The first load downloads
 * the model (about 34 MB) to LOCAL_MODEL_DIR.
 *
 * The only file that imports the library, which is a dev dependency because
 * only the terminal chat uses it so far: it adds about 440 MB to an image and
 * does not run on Alpine.
 */
export class LocalEmbedder implements Embedder {
  private constructor(private readonly extract: FeatureExtractionPipeline) {}

  public static async load(): Promise<LocalEmbedder> {
    env.cacheDir = LOCAL_MODEL_DIR;
    return new LocalEmbedder(
      await pipeline('feature-extraction', EMBEDDING_MODEL, { dtype: 'q8' }),
    );
  }

  public embedPassages(texts: readonly string[]): Promise<number[][]> {
    return this.embed([...texts]);
  }

  public async embedQuery(text: string): Promise<number[]> {
    const [vector = []] = await this.embed([`${EMBEDDING_QUERY_PREFIX}${text}`]);
    return vector;
  }

  private async embed(texts: string[]): Promise<number[][]> {
    const vectors = await this.extract(texts, { pooling: 'cls', normalize: true });
    return vectors.tolist() as number[][];
  }
}
