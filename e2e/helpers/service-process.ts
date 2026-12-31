import { type ChildProcess, spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';

const ROOT = join(import.meta.dirname, '../..');
/** Each suite's folder of service logs, for following a failed scenario by its correlation ID. */
const E2E_LOG_DIR = join(ROOT, 'var/e2e');
/** Longest a service may take from start until /health/ready answers 200. */
const READY_TIMEOUT_MS = 60_000;
/** Longest a service may take to shut down cleanly before it is killed. */
const STOP_TIMEOUT_MS = 15_000;
const POLL_MS = 200;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * One built service (`dist/apps/<name>/main.js`) running as its own Node
 * process, as it runs in production: on its own port, configured only by
 * environment variables, logging to var/e2e/<suite>/<name>.log.
 */
export class ServiceProcess {
  private child: ChildProcess | undefined;

  private constructor(
    public readonly name: string,
    private readonly suite: string,
    private readonly port: number,
    private readonly env: Readonly<Record<string, string>>,
  ) {}

  /** Starts the service on a free port and waits until it is ready. */
  public static async start(
    name: string,
    suite: string,
    env: Readonly<Record<string, string>>,
  ): Promise<ServiceProcess> {
    const service = new ServiceProcess(name, suite, await freePort(), env);
    rmSync(service.logFile, { force: true });
    await service.restart();
    return service;
  }

  public get url(): string {
    return `http://localhost:${this.port}`;
  }

  public get logFile(): string {
    return join(E2E_LOG_DIR, this.suite, `${this.name}.log`);
  }

  /** Starts the service again, on the same port and with the same settings. */
  public async restart(): Promise<void> {
    const main = join(ROOT, 'dist/apps', this.name, 'main.js');
    if (!existsSync(main)) {
      throw new Error(`${main} does not exist: build first (npm run test:e2e does).`);
    }
    mkdirSync(dirname(this.logFile), { recursive: true });
    const log = createWriteStream(this.logFile, { flags: 'a' });
    const child = spawn(process.execPath, [main], {
      cwd: ROOT,
      env: {
        ...process.env,
        ...this.env,
        PORT: String(this.port),
        LOG_LEVEL: 'info',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.pipe(log);
    child.stderr.pipe(log);
    this.child = child;
    await this.waitUntilReady(child);
  }

  /** Stops the service as Kubernetes does, with SIGTERM, so it shuts down cleanly. */
  public async stop(): Promise<void> {
    const child = this.child;
    this.child = undefined;
    if (!child || hasExited(child)) {
      return;
    }
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    child.kill('SIGTERM');
    const killer = setTimeout(() => child.kill('SIGKILL'), STOP_TIMEOUT_MS);
    await exited;
    clearTimeout(killer);
  }

  private async waitUntilReady(child: ChildProcess): Promise<void> {
    const deadline = Date.now() + READY_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (hasExited(child)) {
        throw new Error(`${this.name} stopped while starting; see ${this.logFile}`);
      }
      if (await answers(`${this.url}/health/ready`)) {
        return;
      }
      await sleep(POLL_MS);
    }
    throw new Error(`${this.name} was not ready in ${READY_TIMEOUT_MS} ms; see ${this.logFile}`);
  }
}

function hasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

async function answers(url: string): Promise<boolean> {
  try {
    return (await fetch(url)).ok;
  } catch {
    return false;
  }
}

/** A port nothing listens on right now. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });
}
