// The harness's own view of a language model. Only anthropic.provider.ts knows
// the SDK; everything else depends on these types, so tests and evals can put
// a scripted model in its place.

/** Injection token for the LlmProvider. */
export const LLM_PROVIDER = Symbol('LLM_PROVIDER');

export interface TextBlock {
  type: 'text';
  text: string;
}

/** The model asks for a tool to be run. */
export interface ToolUseBlock {
  type: 'tool_use';
  id: string;
  name: string;
  input: unknown;
}

/** The answer to one ToolUseBlock. */
export interface ToolResultBlock {
  type: 'tool_result';
  tool_use_id: string;
  content: string;
  is_error?: boolean;
}

/** The model's thinking: never read, only sent back exactly as it came. */
export interface ThinkingBlock {
  type: 'thinking' | 'redacted_thinking';
  [field: string]: unknown;
}

export type AssistantBlock = TextBlock | ToolUseBlock | ThinkingBlock;
export type UserBlock = TextBlock | ToolResultBlock;

/**
 * One message of a conversation. A conversation only ever grows: the model
 * rejects its own earlier thinking when a message before it has changed.
 */
export type AgentMessage =
  | { role: 'user'; content: readonly UserBlock[] }
  | { role: 'assistant'; content: readonly AssistantBlock[] };

/** A tool as the model sees it. */
export interface ToolDefinition {
  name: string;
  description: string;
  /** JSON schema of the tool's input. */
  inputSchema: Record<string, unknown>;
}

export interface ModelRequest {
  system: string;
  tools: readonly ToolDefinition[];
  messages: readonly AgentMessage[];
  maxTokens: number;
}

export interface ModelCallOptions {
  /** Aborts the call. */
  signal: AbortSignal;
  /** Receives the answer's text as the model writes it. */
  onText?: (delta: string) => void;
}

export type StopReason =
  | 'end_turn'
  | 'tool_use'
  | 'max_tokens'
  | 'refusal'
  | 'pause_turn'
  | 'stop_sequence'
  | 'model_context_window_exceeded';

export interface TokenUsage {
  /** Input that was neither read from nor written to the prompt cache. */
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface ModelResponse {
  content: readonly AssistantBlock[];
  stopReason: StopReason;
  usage: TokenUsage;
}

export interface LlmProvider {
  /** Throws LlmError when the model cannot answer, retries included. */
  createMessage(request: ModelRequest, options: ModelCallOptions): Promise<ModelResponse>;
}

/** The model could not be reached, or rejected the request. */
export class LlmError extends Error {
  constructor(
    message: string,
    /** The HTTP status, when there was an answer. */
    public readonly status?: number,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = LlmError.name;
  }
}
