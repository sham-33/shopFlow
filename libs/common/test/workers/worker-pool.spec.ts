import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { threadId } from 'node:worker_threads';
import { builtWorkerFile, WorkerPool } from '../../src/workers/worker-pool.js';

describe('WorkerPool', () => {
  const pool = new WorkerPool<number, { doubled: number; threadId: number }>({
    filename: join(import.meta.dirname, '../fixtures/double.worker.mjs'),
    minThreads: 1,
  });

  afterAll(async () => {
    await pool.onModuleDestroy();
  });

  it('runs each task in another thread and gives back its result', async () => {
    const result = await pool.run(21);

    expect(result.doubled).toBe(42);
    expect(result.threadId).not.toBe(threadId);
  });

  it('runs many tasks, each answer for its own task', async () => {
    const results = await Promise.all([1, 2, 3, 4, 5].map((n) => pool.run(n)));

    expect(results.map(({ doubled }) => doubled)).toEqual([2, 4, 6, 8, 10]);
  });

  it('leaves one core for the main thread, but never runs fewer threads than it keeps', () => {
    expect(pool.maxThreads).toBe(Math.max(1, availableParallelism() - 1));
  });

  it('finds a built worker in the workers folder next to main.js', () => {
    expect(builtWorkerFile('invoice-pdf')).toMatch(/[\\/]workers[\\/]invoice-pdf\.worker\.js$/);
  });
});
