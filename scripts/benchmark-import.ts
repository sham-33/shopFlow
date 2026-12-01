/**
 * Benchmarks the CSV bulk import against a running inventory service
 * (docs/plan.md, section 8.5): how long a large import takes, and how fast
 * GET /api/v1/products answers while it runs, compared with an idle service.
 *
 *   npm run bench:import -- [--rows 50000] [--label workers]
 *
 * Start the inventory service with CSV_IMPORT_PARSER=main-thread to measure
 * without worker threads. Public API only; the SKUs are new on every run.
 */
import { randomUUID } from 'node:crypto';
import { availableParallelism, cpus, totalmem } from 'node:os';

const INVENTORY_URL = process.env.INVENTORY_URL ?? 'http://localhost:3002';
/** How long to measure the idle service before the import. */
const IDLE_MS = 3000;
const POLL_MS = 250;

interface Job {
  id: string;
  status: string;
  totalRows: number;
  successRows: number;
  failedRows: number;
  createdAt: string;
  finishedAt: string | null;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function option(name: string, fallback: string): string {
  const at = process.argv.indexOf(name);
  return at === -1 ? fallback : (process.argv[at + 1] ?? fallback);
}

/** A CSV of `rows` valid products, with SKUs no earlier run used. */
function csv(rows: number): string {
  const run = randomUUID().slice(0, 8).toUpperCase();
  const lines = ['sku,name,price,quantity'];
  for (let i = 1; i <= rows; i += 1) {
    lines.push(`BENCH-${run}-${i},"Bench product, #${i}",${(i % 5000) + 0.5},${i % 50}`);
  }
  return `${lines.join('\n')}\n`;
}

/** Times GET /api/v1/products, one request after another, until `stop` says so. */
async function probe(stop: () => boolean): Promise<number[]> {
  const times: number[] = [];
  while (!stop()) {
    const start = performance.now();
    const response = await fetch(`${INVENTORY_URL}/api/v1/products?limit=20`);
    await response.arrayBuffer();
    times.push(performance.now() - start);
  }
  return times;
}

function stats(times: number[]): Record<string, string | number> {
  const sorted = [...times].sort((a, b) => a - b);
  const at = (p: number): string =>
    (sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0).toFixed(0);
  return {
    requests: sorted.length,
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    max: (sorted.at(-1) ?? 0).toFixed(0),
  };
}

async function main(): Promise<void> {
  const rows = Number(option('--rows', '50000'));
  const label = option('--label', 'unlabelled');
  const cpu = cpus()[0]?.model ?? 'unknown CPU';
  console.log(
    `${label}: ${rows} rows | ${cpu}, ${availableParallelism()} cores, ${Math.round(totalmem() / 2 ** 30)} GB | Node ${process.version}`,
  );

  const idleEnds = Date.now() + IDLE_MS;
  const idle = await probe(() => Date.now() >= idleEnds);

  const body = new FormData();
  body.append('file', new Blob([csv(rows)], { type: 'text/csv' }), 'bench.csv');
  let importing = true;
  const during = probe(() => !importing);
  const started = performance.now();
  const response = await fetch(`${INVENTORY_URL}/api/v1/products/bulk-import`, {
    method: 'POST',
    body,
  });
  if (response.status !== 202) {
    importing = false;
    throw new Error(`The import was refused: ${response.status} ${await response.text()}`);
  }
  let job = (await response.json()) as Job;
  while (job.status === 'RUNNING') {
    await sleep(POLL_MS);
    job = (await (await fetch(`${INVENTORY_URL}/api/v1/imports/${job.id}`)).json()) as Job;
  }
  const wallSeconds = (performance.now() - started) / 1000;
  importing = false;
  const busy = await during;

  const serverSeconds = job.finishedAt
    ? (Date.parse(job.finishedAt) - Date.parse(job.createdAt)) / 1000
    : Number.NaN;
  console.log(
    `import ${job.status}: ${job.successRows} added, ${job.failedRows} refused, in ${serverSeconds.toFixed(1)} s (${Math.round(rows / serverSeconds)} rows/s; ${wallSeconds.toFixed(1)} s seen by the client)`,
  );
  console.table({
    'GET /products, idle (ms)': stats(idle),
    'GET /products, during import (ms)': stats(busy),
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
