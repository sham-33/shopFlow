import { Logger } from '@nestjs/common';
import { CUSTOMER_MESSAGES, MAX_OUTPUT_TOKENS, MAX_OUTPUT_TOKENS_ON_RETRY } from '../constants.js';
import { RunFlag, RunStatus } from '../domain/enums.js';
import {
  type AgentMessage,
  type LlmProvider,
  type ModelResponse,
  type TokenUsage,
  type ToolResultBlock,
  type ToolUseBlock,
} from '../llm/llm-provider.js';
import type { ToolRegistry } from '../tools/tool-registry.js';
import { textBlock, textOf, toolResult, toolUsesOf } from './content.js';
import type { RunContext } from './run-context.js';
import type { RunEventListener } from './run-events.js';
import { RunProgress } from './run-progress.js';
import {
  DEFAULT_RUN_LIMITS,
  modelCallLimit,
  type RunLimits,
  toolCallLimit,
} from './stop-conditions.js';

export interface AgentParts {
  llm: LlmProvider;
  tools: ToolRegistry;
  systemPrompt: string;
  limits?: RunLimits;
}

export interface RunRequest {
  /** The conversation so far. */
  history: readonly AgentMessage[];
  /** What the customer says now. */
  message: string;
  onEvent?: RunEventListener;
}

export interface RunOutcome {
  status: RunStatus;
  /** The answer the customer saw. */
  answer: string;
  /**
   * What to add to the conversation. The next run can always go on from it: it
   * ends with the assistant, and every tool use in it has a result.
   */
  messages: AgentMessage[];
  flags: RunFlag[];
  modelCalls: number;
  toolCalls: number;
  usage: TokenUsage;
}

/** One run as the loop passes it around. */
interface Run {
  ctx: RunContext;
  progress: RunProgress;
  emit: RunEventListener;
}

/**
 * The agent loop (docs/support-agent-plan.md, section 3): call the model, run
 * the tools it asks for, send their results back, and go on until it gives its
 * final answer or a limit is reached. It keeps nothing between runs.
 */
export class AgentRunner {
  private readonly logger = new Logger(AgentRunner.name);
  private readonly limits: RunLimits;

  constructor(private readonly agent: AgentParts) {
    this.limits = agent.limits ?? DEFAULT_RUN_LIMITS;
  }

  /** Answers one message of the customer. Never throws: a run that breaks is FAILED, with an apology. */
  public async run(
    ctx: RunContext,
    { history, message, onEvent = () => undefined }: RunRequest,
  ): Promise<RunOutcome> {
    const progress = new RunProgress(history);
    progress.add({ role: 'user', content: [textBlock(message)] });
    const run: Run = { ctx, progress, emit: onEvent };

    onEvent({ type: 'run_started', runId: ctx.runId });
    const outcome = await this.loop(run).catch((error: unknown) => this.fail(run, error));
    onEvent(
      outcome.status === RunStatus.FAILED
        ? { type: 'run_failed' }
        : { type: 'run_completed', status: outcome.status },
    );
    return outcome;
  }

  private async loop(run: Run): Promise<RunOutcome> {
    const { progress } = run;
    let maxTokens = MAX_OUTPUT_TOKENS;

    for (;;) {
      const modelLimit = modelCallLimit(progress, this.limits);
      if (modelLimit !== null) {
        return this.stop(run, modelLimit);
      }

      const response = await this.callModel(run, maxTokens);
      const toolUses = toolUsesOf(response.content);

      if (isCutOff(response) && maxTokens < MAX_OUTPUT_TOKENS_ON_RETRY) {
        // Ask the same again, with more room. What was cut off is forgotten.
        run.emit({ type: 'text_discarded' });
        maxTokens = MAX_OUTPUT_TOKENS_ON_RETRY;
        continue;
      }
      maxTokens = MAX_OUTPUT_TOKENS;

      switch (response.stopReason) {
        case 'end_turn':
          return this.complete(run, response);

        case 'tool_use': {
          if (toolUses.length === 0) {
            return this.unexpectedStop(run, 'tool_use without a tool');
          }
          progress.add({ role: 'assistant', content: response.content });
          const toolLimit = toolCallLimit(progress, toolUses.length, this.limits);
          if (toolLimit !== null) {
            return this.stop(run, toolLimit);
          }
          progress.add({ role: 'user', content: await this.runTools(run, toolUses) });
          break;
        }

        case 'max_tokens':
          return isCutOff(response)
            ? this.unexpectedStop(run, 'cut off twice')
            : this.complete(run, response, CUSTOMER_MESSAGES.CUT_SHORT);

        case 'refusal':
          return this.refuse(run);

        default:
          // Only with features this agent does not use.
          return this.unexpectedStop(run, response.stopReason);
      }
    }
  }

  private async callModel({ ctx, progress, emit }: Run, maxTokens: number): Promise<ModelResponse> {
    const { llm, tools, systemPrompt } = this.agent;
    const response = await llm.createMessage(
      {
        system: systemPrompt,
        tools: tools.definitions,
        messages: progress.messages,
        maxTokens,
      },
      { signal: ctx.signal, onText: (text) => emit({ type: 'text_delta', text }) },
    );
    progress.countModelCall(response.usage);
    return response;
  }

  /**
   * One result for every tool use, in the order asked: the API rejects a
   * missing one. Reads run at the same time. Writes run after them, one by one.
   */
  private async runTools(run: Run, toolUses: readonly ToolUseBlock[]): Promise<ToolResultBlock[]> {
    const isWrite = ({ name }: ToolUseBlock): boolean =>
      this.agent.tools.find(name)?.risk === 'write';

    const results = await Promise.all(
      toolUses.filter((use) => !isWrite(use)).map((use) => this.runTool(run, use)),
    );
    for (const use of toolUses.filter(isWrite)) {
      results.push(await this.runTool(run, use));
    }
    const byId = new Map(results.map((result) => [result.tool_use_id, result]));
    return toolUses.flatMap(({ id }) => byId.get(id) ?? []);
  }

  private async runTool(
    { ctx, progress, emit }: Run,
    { id, name, input }: ToolUseBlock,
  ): Promise<ToolResultBlock> {
    emit({ type: 'tool_started', toolUseId: id, tool: name });
    const { content, isError } = await this.agent.tools.run(name, input, ctx);
    progress.countToolCall(name, isError);
    emit({ type: 'tool_finished', toolUseId: id, tool: name, isError });
    return toolResult(id, content, isError);
  }

  /** @param note said after the model's own answer. */
  private complete(run: Run, { content }: ModelResponse, note?: string): RunOutcome {
    const answer = textOf(content);
    if (answer === '') {
      // Without text, the API would not take the message back.
      return this.end(run, RunStatus.COMPLETED, CUSTOMER_MESSAGES.NO_ANSWER);
    }
    run.progress.add({ role: 'assistant', content });
    if (note === undefined) {
      return this.outcome(run, RunStatus.COMPLETED, answer);
    }
    run.emit({ type: 'text_delta', text: `\n\n${note}` });
    return this.outcome(run, RunStatus.COMPLETED, `${answer}\n\n${note}`);
  }

  private stop(run: Run, limit: string): RunOutcome {
    this.logger.warn(`Run ${run.ctx.runId} stopped at its limit: ${limit}`);
    return this.end(run, RunStatus.STOPPED_BUDGET, CUSTOMER_MESSAGES.STOPPED);
  }

  /**
   * The model declined. The turn is left out of the conversation: with it in,
   * the model would go on declining whatever the customer says next.
   */
  private refuse(run: Run): RunOutcome {
    this.logger.warn(`Run ${run.ctx.runId}: the model declined to answer`);
    run.emit({ type: 'text_discarded' });
    run.emit({ type: 'text_delta', text: CUSTOMER_MESSAGES.REFUSED });
    return {
      ...this.outcome(run, RunStatus.COMPLETED, CUSTOMER_MESSAGES.REFUSED, [RunFlag.REFUSAL]),
      messages: [],
    };
  }

  private unexpectedStop(run: Run, reason: string): RunOutcome {
    this.logger.error(`Run ${run.ctx.runId}: the model stopped unexpectedly (${reason})`);
    run.emit({ type: 'text_discarded' });
    return this.end(run, RunStatus.FAILED, CUSTOMER_MESSAGES.FAILED, [RunFlag.UNEXPECTED_STOP]);
  }

  private fail(run: Run, error: unknown): RunOutcome {
    const { runId, signal } = run.ctx;
    const reason = `Run ${runId} failed: ${error instanceof Error ? error.message : String(error)}`;
    if (signal.aborted) {
      this.logger.warn(reason);
    } else {
      this.logger.error(reason, error instanceof Error ? error.stack : undefined);
    }
    run.emit({ type: 'text_discarded' });
    return this.end(run, RunStatus.FAILED, CUSTOMER_MESSAGES.FAILED);
  }

  /** Ends the run with the harness's own words, leaving a conversation that can go on. */
  private end(run: Run, status: RunStatus, text: string, flags: RunFlag[] = []): RunOutcome {
    const { progress } = run;
    const open = progress.openToolUses;
    if (open.length > 0) {
      progress.add({
        role: 'user',
        content: open.map(({ id }) => toolResult(id, 'Not run: the run was stopped.', true)),
      });
    }
    progress.add({ role: 'assistant', content: [textBlock(text)] });
    run.emit({ type: 'text_delta', text });
    return this.outcome(run, status, text, flags);
  }

  private outcome(
    { progress }: Run,
    status: RunStatus,
    answer: string,
    flags: RunFlag[] = [],
  ): RunOutcome {
    return {
      status,
      answer,
      messages: progress.newMessages,
      flags,
      modelCalls: progress.modelCalls,
      toolCalls: progress.toolCalls,
      usage: progress.usage,
    };
  }
}

/** Out of tokens in the middle of a tool call, or before any answer: no use to anyone. */
function isCutOff({ stopReason, content }: ModelResponse): boolean {
  return stopReason === 'max_tokens' && (toolUsesOf(content).length > 0 || textOf(content) === '');
}
