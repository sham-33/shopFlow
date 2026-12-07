import { Logger } from '@nestjs/common';
import { z } from 'zod';
import { TOOL_RETRY_DELAY_MS, TOOL_TIMEOUT_MS } from '../constants.js';
import type { RunContext } from '../harness/run-context.js';
import { ShopFlowUnavailableError } from '../shopflow/shopflow-client.js';
import { type AgentTool, ToolError, type ToolOutcome, type ToolRisk } from './agent-tool.js';

/**
 * What every tool does the same way: check the input, stop after 5 seconds,
 * turn the result into JSON, and turn a failure into words the model can use.
 * A tool itself only writes execute().
 */
export abstract class BaseTool<Schema extends z.ZodObject> implements AgentTool {
  public abstract readonly name: string;
  public abstract readonly description: string;
  public abstract readonly inputSchema: Schema;
  public abstract readonly risk: ToolRisk;

  private readonly logger = new Logger(this.constructor.name);

  public async run(input: unknown, ctx: RunContext): Promise<ToolOutcome> {
    // The API checks the input too (strict tools). This also checks what it
    // cannot, such as the range of a number.
    const parsed = this.inputSchema.safeParse(input);
    if (!parsed.success) {
      return failure(
        `The input is not valid. Correct it and try again.\n${z.prettifyError(parsed.error)}`,
      );
    }
    try {
      const result = await this.executeWithRetry(parsed.data, ctx);
      return { content: JSON.stringify(result), isError: false };
    } catch (error) {
      ctx.signal.throwIfAborted();
      return failure(this.explain(error));
    }
  }

  /** The tool's own work. Its result should be small: the model pays for every field. */
  protected abstract execute(input: z.output<Schema>, ctx: RunContext): Promise<unknown>;

  /**
   * A read that ShopFlow did not answer is tried once more. A write is not: it
   * may have gone through, and the second try would hide that.
   */
  private async executeWithRetry(input: z.output<Schema>, ctx: RunContext): Promise<unknown> {
    try {
      return await this.executeInTime(input, ctx);
    } catch (error) {
      if (this.risk === 'write' || !isUnavailable(error) || ctx.signal.aborted) {
        throw error;
      }
      this.logger.warn(`${this.name} will be tried once more: ${error.message}`);
      await delay(TOOL_RETRY_DELAY_MS);
      ctx.signal.throwIfAborted();
      return this.executeInTime(input, ctx);
    }
  }

  private async executeInTime(input: z.output<Schema>, ctx: RunContext): Promise<unknown> {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(new ToolTimeoutError()), TOOL_TIMEOUT_MS);
    const signal = AbortSignal.any([ctx.signal, timeout.signal]);
    try {
      return await unlessAborted(this.execute(input, { ...ctx, signal }), signal);
    } finally {
      clearTimeout(timer);
    }
  }

  private explain(error: unknown): string {
    if (error instanceof ToolError) {
      return error.message;
    }
    if (isUnavailable(error)) {
      return 'ShopFlow is not responding. Apologise and suggest trying again in a few minutes.';
    }
    this.logger.error(
      `${this.name} failed: ${String(error)}`,
      error instanceof Error ? error.stack : undefined,
    );
    return 'This did not work because of a problem on our side. Apologise and suggest trying again later.';
  }
}

class ToolTimeoutError extends Error {
  constructor() {
    super(`No answer within ${TOOL_TIMEOUT_MS} ms`);
    this.name = ToolTimeoutError.name;
  }
}

function isUnavailable(error: unknown): error is Error {
  return error instanceof ShopFlowUnavailableError || error instanceof ToolTimeoutError;
}

function failure(content: string): ToolOutcome {
  return { content, isError: true };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** The work's result, or the signal's reason as soon as it aborts, even if the work ignores it. */
function unlessAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = (): void => reject(signal.reason as Error);
    if (signal.aborted) {
      onAbort();
    }
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}
