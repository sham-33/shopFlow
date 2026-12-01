import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import type { OnModuleDestroy } from '@nestjs/common';
import { Piscina } from 'piscina';

export interface WorkerPoolOptions {
  /** The worker file each thread loads; its default export handles one task. */
  readonly filename: string;
  /** Node options for the threads; tests pass `--import tsx` to run TypeScript workers. */
  readonly execArgv?: string[];
  /** Threads kept ready even when idle. */
  readonly minThreads: number;
}

/**
 * A built worker, next to the app's main.js: `workers/<name>.worker.js`.
 * rspack leaves import.meta.dirname as it is (it does rewrite
 * import.meta.url), so in the bundle this is main.js's folder.
 */
export function builtWorkerFile(name: string): string {
  return join(import.meta.dirname, 'workers', `${name}.worker.js`);
}

/**
 * A Piscina pool of worker threads for CPU-heavy work (docs/plan.md,
 * section 8), so it never blocks the event loop that serves the API and
 * Kafka. Workers do pure work: plain data in, plain data out. One core is
 * left for the main thread. A service subclasses it as an injectable
 * provider for each kind of work.
 */
export class WorkerPool<Task, Result> implements OnModuleDestroy {
  private readonly pool: Piscina<Task, Result>;

  constructor({ filename, execArgv, minThreads }: WorkerPoolOptions) {
    this.pool = new Piscina({
      filename,
      execArgv,
      minThreads,
      maxThreads: Math.max(minThreads, availableParallelism() - 1),
    });
  }

  /** The most tasks run at the same time. */
  public get maxThreads(): number {
    return this.pool.maxThreads;
  }

  public run(task: Task): Promise<Result> {
    return this.pool.run(task);
  }

  public async onModuleDestroy(): Promise<void> {
    await this.pool.destroy();
  }
}
