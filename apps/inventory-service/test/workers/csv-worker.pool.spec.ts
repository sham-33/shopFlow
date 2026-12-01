import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { builtCsvWorkerFile, CsvWorkerPool } from '../../src/workers/csv-worker.pool.js';
import { parseProductRows } from '../../src/workers/parse-product-rows.js';

/** A chunk of rows, every third one bad. */
const chunk = (first: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    line: first + i,
    text: i % 3 === 2 ? `BAD SKU ${i},Tee,10,1` : `TEE-${first + i},Tee ${i},499.50,${i}`,
  }));

describe('CsvWorkerPool', () => {
  let pool: CsvWorkerPool;

  beforeAll(() => {
    // The real pool, running the TypeScript worker through tsx. The root
    // tsconfig lists no files, so tsx needs the one that covers the code to
    // compile Nest's decorators; threads copy the environment when they start.
    vi.stubEnv('TSX_TSCONFIG_PATH', 'tsconfig.spec.json');
    pool = new CsvWorkerPool({
      filename: join(import.meta.dirname, '../../src/workers/csv-import.worker.ts'),
      execArgv: ['--import', 'tsx'],
    });
  });

  afterAll(async () => {
    await pool.onModuleDestroy();
    vi.unstubAllEnvs();
  });

  it('parses a chunk in a worker thread exactly as the main thread would', async () => {
    const rows = chunk(2, 30);

    expect(await pool.run(rows)).toEqual(parseProductRows(rows));
  });

  it('handles several chunks at once, each answer for its own chunk', async () => {
    const chunks = [chunk(2, 50), chunk(52, 50), chunk(102, 50), chunk(152, 50)];

    const results = await Promise.all(chunks.map((rows) => pool.run(rows)));

    expect(results.map(({ products }) => products[0]?.line)).toEqual([2, 52, 102, 152]);
  });

  it('uses at least 2 threads and leaves one core for the main thread', () => {
    expect(pool.maxThreads).toBe(Math.max(2, availableParallelism() - 1));
  });

  it('finds the built worker next to main.js', () => {
    expect(builtCsvWorkerFile()).toMatch(/[\\/]workers[\\/]csv-import\.worker\.js$/);
  });
});
