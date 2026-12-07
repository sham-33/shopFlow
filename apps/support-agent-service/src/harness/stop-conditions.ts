import {
  MAX_ERRORS_PER_TOOL,
  MAX_MODEL_CALLS_PER_RUN,
  MAX_TOKENS_PER_RUN,
  MAX_TOOL_CALLS_PER_RUN,
} from '../constants.js';
import type { RunProgress } from './run-progress.js';

/** When a run has done enough, whatever the model would still like to do. */
export interface RunLimits {
  maxModelCalls: number;
  maxToolCalls: number;
  /** Input and output tokens of every model call together. */
  maxTokens: number;
  maxErrorsPerTool: number;
}

export const DEFAULT_RUN_LIMITS: Readonly<RunLimits> = {
  maxModelCalls: MAX_MODEL_CALLS_PER_RUN,
  maxToolCalls: MAX_TOOL_CALLS_PER_RUN,
  maxTokens: MAX_TOKENS_PER_RUN,
  maxErrorsPerTool: MAX_ERRORS_PER_TOOL,
};

/** Why the run may not call the model again, or null if it may. */
export function modelCallLimit(run: RunProgress, limits: RunLimits): string | null {
  if (run.modelCalls >= limits.maxModelCalls) {
    return `${run.modelCalls} model calls`;
  }
  if (run.totalTokens >= limits.maxTokens) {
    return `${run.totalTokens} tokens`;
  }
  const failing = run.toolWithErrors(limits.maxErrorsPerTool);
  return failing === null ? null : `${failing} failed ${limits.maxErrorsPerTool} times`;
}

/** Why the run may not run this many more tools, or null if it may. */
export function toolCallLimit(run: RunProgress, more: number, limits: RunLimits): string | null {
  const total = run.toolCalls + more;
  return total > limits.maxToolCalls ? `${total} tool calls` : null;
}
