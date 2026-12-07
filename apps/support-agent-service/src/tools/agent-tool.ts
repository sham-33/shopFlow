import type { z } from 'zod';
import type { RunContext } from '../harness/run-context.js';

/** Whether a tool only looks things up, or changes something. */
export type ToolRisk = 'read' | 'write';

/** What goes back to the model. */
export interface ToolOutcome {
  content: string;
  isError: boolean;
}

/**
 * Something the model may ask to have done. No tool takes a customer ID: the
 * customer always comes from the RunContext.
 */
export interface AgentTool {
  /** snake_case, for example `get_order`. */
  readonly name: string;
  /** All the model knows about the tool: what it does, when to use it, when not to, what it returns. */
  readonly description: string;
  readonly inputSchema: z.ZodObject;
  readonly risk: ToolRisk;
  /** Throws only when the run itself is stopped. Any other failure is an outcome. */
  run(input: unknown, ctx: RunContext): Promise<ToolOutcome>;
}

/** A failure the model can act on. Its message is written for the model. */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = ToolError.name;
  }
}
