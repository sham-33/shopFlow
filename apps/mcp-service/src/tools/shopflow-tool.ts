import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/server';
import { Logger } from '@nestjs/common';
import type { z } from 'zod';
import type { Caller } from '../auth/caller.js';
import { Scope } from '../domain/enums.js';
import { ShopFlowRefusedError, ShopFlowUnavailableError } from '../shopflow/shopflow-errors.js';
import { ERROR_HINTS } from './error-hints.js';

export interface ToolContext {
  caller: Caller;
  /** Aborted when the AI app gives up on the call. */
  signal: AbortSignal;
}

/** A failure whose message is written for the AI. */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = ToolError.name;
  }
}

/** For a tool that only looks. AI apps may run it without asking the user. */
export const READS: ToolAnnotations = { readOnlyHint: true, openWorldHint: false };

/** For a tool that adds something. */
export const ADDS: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: false,
};

/** For a tool that spends money or cannot be undone. AI apps should ask the user first. */
export const COMMITS: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  openWorldHint: false,
};

/**
 * One action the AI can take. A tool writes execute(); this class turns its
 * result into JSON, turns a failure into words the AI can act on, and logs the
 * call. The MCP SDK has already checked the input against inputSchema.
 */
export abstract class ShopFlowTool<Schema extends z.ZodObject = z.ZodObject> {
  public abstract readonly name: string;
  public abstract readonly title: string;
  /** Written for the AI: what it does, when to use it, what comes back. */
  public abstract readonly description: string;
  /** Always a strictObject, so an input that does not exist is an error and is not ignored. */
  public abstract readonly inputSchema: Schema;
  public abstract readonly annotations: ToolAnnotations;
  /** Callers without this scope do not see the tool and cannot call it. */
  public readonly scope: Scope = Scope.SHOP;

  protected readonly logger = new Logger(this.constructor.name);

  /**
   * For a tool that changes something: how to find out whether it worked when
   * ShopFlow did not answer. The change may have been made, so it is never
   * simply tried again.
   */
  protected readonly checkAfterNoAnswer?: string;

  public async run(input: z.output<Schema>, ctx: ToolContext): Promise<CallToolResult> {
    const startedAt = performance.now();
    const result = await this.attempt(input, ctx);
    const outcome = result.isError ? 'failed' : 'done';
    this.logger.log(`${this.name} ${outcome} in ${Math.round(performance.now() - startedAt)} ms`);
    return result;
  }

  /** The tool's own work. Return only what the AI needs: it reads every field. */
  protected abstract execute(input: z.output<Schema>, ctx: ToolContext): Promise<object>;

  private async attempt(input: z.output<Schema>, ctx: ToolContext): Promise<CallToolResult> {
    try {
      return { content: [{ type: 'text', text: JSON.stringify(await this.execute(input, ctx)) }] };
    } catch (error) {
      return { content: [{ type: 'text', text: this.explain(error) }], isError: true };
    }
  }

  private explain(error: unknown): string {
    if (error instanceof ToolError) {
      return error.message;
    }
    if (error instanceof ShopFlowRefusedError) {
      return explainRefusal(error);
    }
    if (error instanceof ShopFlowUnavailableError) {
      this.logger.warn(`${this.name}: ${error.message}`);
      return `ShopFlow did not answer. ${this.whatNow()}`;
    }
    this.logger.error(
      `${this.name} failed: ${String(error)}`,
      error instanceof Error ? error.stack : undefined,
    );
    return `This did not work because of a problem in ShopFlow. ${this.whatNow()}`;
  }

  private whatNow(): string {
    return this.checkAfterNoAnswer
      ? `It may still have gone through, so do not simply try again. ${this.checkAfterNoAnswer}`
      : 'Nothing was changed. Try again in a moment.';
  }
}

function explainRefusal({ code, message, details }: ShopFlowRefusedError): string {
  return [
    `ShopFlow refused this: ${message} (${code}).`,
    details && `Details: ${JSON.stringify(details)}`,
    ERROR_HINTS[code],
  ]
    .filter(Boolean)
    .join('\n');
}
