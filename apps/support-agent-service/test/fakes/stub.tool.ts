import { z } from 'zod';
import type { RunContext } from '../../src/harness/run-context.js';
import type { AgentTool, ToolOutcome, ToolRisk } from '../../src/tools/agent-tool.js';

export interface StubToolOptions {
  name?: string;
  risk?: ToolRisk;
  run?: (input: unknown, ctx: RunContext) => Promise<ToolOutcome>;
}

/** A tool that does what the test says. */
export function stubTool({
  name = 'stub',
  risk = 'read',
  run = () => Promise.resolve({ content: 'done', isError: false }),
}: StubToolOptions = {}): AgentTool {
  return { name, risk, run, description: `The ${name} tool.`, inputSchema: z.strictObject({}) };
}
