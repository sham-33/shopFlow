import type { AgentMessage, TokenUsage, ToolUseBlock } from '../llm/llm-provider.js';
import { toolUsesOf } from './content.js';

/** What one run has said, done and used so far. */
export class RunProgress {
  private readonly added: AgentMessage[] = [];
  private readonly errorsByTool = new Map<string, number>();
  private readonly tokens: TokenUsage = {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };
  private models = 0;
  private tools = 0;

  /** @param history the conversation before this run. It is never changed. */
  constructor(private readonly history: readonly AgentMessage[]) {}

  public get modelCalls(): number {
    return this.models;
  }

  public get toolCalls(): number {
    return this.tools;
  }

  public get usage(): TokenUsage {
    return { ...this.tokens };
  }

  public get totalTokens(): number {
    const { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens } = this.tokens;
    return inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens;
  }

  /** The whole conversation, for the next model call. */
  public get messages(): AgentMessage[] {
    return [...this.history, ...this.added];
  }

  /** What this run adds to the conversation. */
  public get newMessages(): AgentMessage[] {
    return [...this.added];
  }

  /** Tools the model asked for that have no result yet. The API rejects a conversation that has any. */
  public get openToolUses(): ToolUseBlock[] {
    const last = this.added.at(-1);
    return last?.role === 'assistant' ? toolUsesOf(last.content) : [];
  }

  public add(message: AgentMessage): void {
    this.added.push(message);
  }

  public countModelCall(usage: TokenUsage): void {
    this.models += 1;
    this.tokens.inputTokens += usage.inputTokens;
    this.tokens.outputTokens += usage.outputTokens;
    this.tokens.cacheReadTokens += usage.cacheReadTokens;
    this.tokens.cacheWriteTokens += usage.cacheWriteTokens;
  }

  public countToolCall(tool: string, isError: boolean): void {
    this.tools += 1;
    if (isError) {
      this.errorsByTool.set(tool, (this.errorsByTool.get(tool) ?? 0) + 1);
    }
  }

  /** A tool that has failed at least this often, or null. */
  public toolWithErrors(atLeast: number): string | null {
    const found = [...this.errorsByTool].find(([, errors]) => errors >= atLeast);
    return found?.[0] ?? null;
  }
}
