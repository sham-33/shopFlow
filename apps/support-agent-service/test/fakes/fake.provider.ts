import type {
  AgentMessage,
  AssistantBlock,
  LlmProvider,
  ModelCallOptions,
  ModelRequest,
  ModelResponse,
  StopReason,
  TokenUsage,
} from '../../src/llm/llm-provider.js';
import { textOf } from '../../src/harness/content.js';

/** A model's answer, or an error for it to throw, or a function that does either. */
export type Scripted =
  ModelResponse | Error | ((options: ModelCallOptions) => Promise<ModelResponse>);

/**
 * A model that gives scripted answers in order, and keeps every request. Like
 * the real API, it rejects a conversation that breaks the rules, so every test
 * that uses it also checks that tool uses and results are paired.
 */
export class FakeProvider implements LlmProvider {
  public readonly requests: ModelRequest[] = [];
  private readonly script: Scripted[];

  constructor(script: readonly Scripted[]) {
    this.script = [...script];
  }

  public async createMessage(
    request: ModelRequest,
    options: ModelCallOptions,
  ): Promise<ModelResponse> {
    options.signal.throwIfAborted();
    assertValidConversation(request.messages);
    this.requests.push(structuredClone(request));
    const next = this.script.shift();
    if (next === undefined) {
      throw new Error(`The fake model has no answer to request ${this.requests.length}`);
    }
    if (next instanceof Error) {
      throw next;
    }
    const response = typeof next === 'function' ? await next(options) : next;
    const text = textOf(response.content);
    if (text !== '') {
      options.onText?.(text);
    }
    return response;
  }
}

export const USAGE: TokenUsage = {
  inputTokens: 100,
  outputTokens: 20,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

export function response(
  stopReason: StopReason,
  content: AssistantBlock[],
  usage: TokenUsage = USAGE,
): ModelResponse {
  return { stopReason, content, usage };
}

/** The model's final answer. */
export function says(text: string): ModelResponse {
  return response('end_turn', [{ type: 'text', text }]);
}

/** The model asks for one tool. */
export function uses(name: string, input: unknown = {}, id = `toolu_${name}`): ModelResponse {
  return response('tool_use', [toolUse(name, input, id)]);
}

export function toolUse(name: string, input: unknown = {}, id = `toolu_${name}`): AssistantBlock {
  return { type: 'tool_use', id, name, input };
}

/** The Messages API's own rules. It answers 400 to a conversation that breaks one. */
export function assertValidConversation(messages: readonly AgentMessage[]): void {
  messages.forEach((message, index) => {
    if (message.content.length === 0) {
      throw new Error(`400: message ${index} is empty`);
    }
    const expected = index % 2 === 0 ? 'user' : 'assistant';
    if (message.role !== expected) {
      throw new Error(`400: message ${index} should be from the ${expected}`);
    }
    if (message.role === 'user') {
      assertAnswersToolUses(messages[index - 1], message, index);
    }
  });
  if (messages.at(-1)?.role !== 'user') {
    throw new Error('400: the last message must be from the user');
  }
}

function assertAnswersToolUses(
  previous: AgentMessage | undefined,
  message: AgentMessage,
  index: number,
): void {
  const asked = (previous?.content ?? []).flatMap((block) =>
    block.type === 'tool_use' ? [block.id] : [],
  );
  const answered = message.content
    .slice(0, asked.length)
    .map((block) => (block.type === 'tool_result' ? block.tool_use_id : block.type));
  if (answered.sort().join() !== asked.sort().join()) {
    throw new Error(
      `400: message ${index} must start with the results of [${asked.join()}], not [${answered.join()}]`,
    );
  }
  const results = message.content.filter(({ type }) => type === 'tool_result').length;
  if (results > asked.length) {
    throw new Error(`400: message ${index} has results of tools that were not used`);
  }
}
