import { randomUUID } from 'node:crypto';
import {
  ApiError,
  type Content,
  type GenerateContentResponse,
  GoogleGenAI,
  type Part,
  ThinkingLevel,
} from '@google/genai';
import type { AgentConfig, AgentEffort } from '../config/agent.config.js';
import { LLM_MAX_RETRIES, LLM_TIMEOUT_MS } from '../constants.js';
import {
  type AgentMessage,
  type AssistantBlock,
  LlmError,
  type LlmProvider,
  type ModelCallOptions,
  type ModelRequest,
  type ModelResponse,
  type StopReason,
  type ThinkingBlock,
  type ToolDefinition,
  type ToolResultBlock,
  type ToolUseBlock,
} from './llm-provider.js';

const REFUSAL_REASONS = new Set([
  'SAFETY',
  'RECITATION',
  'BLOCKLIST',
  'PROHIBITED_CONTENT',
  'SPII',
]);

/** Gemini through the Google Gen AI SDK. The only file that imports it. */
export class GeminiProvider implements LlmProvider {
  constructor(
    private readonly client: GoogleGenAI,
    private readonly settings: Pick<AgentConfig, 'model' | 'effort'>,
  ) {}

  public static fromConfig(config: AgentConfig): GeminiProvider {
    const client = new GoogleGenAI({
      apiKey: config.apiKey,
      httpOptions: {
        timeout: LLM_TIMEOUT_MS,
        retryOptions: { attempts: LLM_MAX_RETRIES + 1 },
      },
    });
    return new GeminiProvider(client, config);
  }

  public async createMessage(
    request: ModelRequest,
    { signal, onText }: ModelCallOptions,
  ): Promise<ModelResponse> {
    try {
      const stop = aborted(signal);
      try {
        const stream = await Promise.race([
          this.client.models.generateContentStream({
            model: this.settings.model,
            contents: toContents(request.messages),
            config: {
              abortSignal: signal,
              automaticContinuation: false,
              automaticFunctionCalling: { disable: true },
              maxOutputTokens: request.maxTokens,
              systemInstruction: request.system,
              thinkingConfig: { thinkingLevel: thinkingLevelOf(this.settings.effort) },
              tools: [{ functionDeclarations: request.tools.map(toFunctionDeclaration) }],
            },
          }),
          stop.promise,
        ]);
        return await Promise.race([readStream(stream, onText), stop.promise]);
      } finally {
        stop.cancel();
      }
    } catch (error) {
      signal.throwIfAborted();
      throw toLlmError(error);
    }
  }
}

function thinkingLevelOf(effort: AgentEffort): ThinkingLevel {
  switch (effort) {
    case 'low':
      return ThinkingLevel.LOW;
    case 'medium':
      return ThinkingLevel.MEDIUM;
    case 'high':
      return ThinkingLevel.HIGH;
    case 'xhigh':
    case 'max':
      return ThinkingLevel.XHIGH;
  }
}

function toFunctionDeclaration({ name, description, inputSchema }: ToolDefinition) {
  return { name, description, parametersJsonSchema: inputSchema };
}

function toContents(messages: readonly AgentMessage[]): Content[] {
  const names = new Map<string, string>();
  return messages.map((message) => {
    if (message.role === 'assistant') {
      for (const block of message.content) {
        if (block.type === 'tool_use') {
          names.set(block.id, block.name);
        }
      }
      return { role: 'model', parts: assistantParts(message.content) };
    }
    return { role: 'user', parts: userParts(message.content, names) };
  });
}

/** The parts Gemini sent, kept on the thinking block so signatures go back unchanged. */
function assistantParts(content: readonly AssistantBlock[]): Part[] {
  const stored = content.find(isGeminiThinking);
  if (stored !== undefined) {
    return stored.geminiParts;
  }
  const parts: Part[] = [];
  for (const block of content) {
    if (block.type === 'text') {
      parts.push({ text: block.text });
    } else if (block.type === 'tool_use') {
      parts.push({ functionCall: { id: block.id, name: block.name, args: asArgs(block.input) } });
    }
  }
  return parts;
}

function userParts(
  content: Extract<AgentMessage, { role: 'user' }>['content'],
  names: ReadonlyMap<string, string>,
): Part[] {
  return content.map((block) => {
    if (block.type === 'text') {
      return { text: block.text };
    }
    return functionResponse(block, names);
  });
}

function functionResponse(block: ToolResultBlock, names: ReadonlyMap<string, string>): Part {
  const name = names.get(block.tool_use_id);
  if (name === undefined) {
    throw new LlmError(`No tool call named for result ${block.tool_use_id}`);
  }
  return {
    functionResponse: {
      id: block.tool_use_id,
      name,
      response: responseBody(block),
    },
  };
}

function responseBody(block: ToolResultBlock): Record<string, unknown> {
  const parsed = parseJson(block.content);
  if (block.is_error === true) {
    return { error: parsed ?? block.content };
  }
  if (parsed !== undefined && isRecord(parsed)) {
    return parsed;
  }
  return { result: parsed ?? block.content };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function asArgs(input: unknown): Record<string, unknown> {
  return isRecord(input) ? input : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isGeminiThinking(block: AssistantBlock): block is ThinkingBlock & { geminiParts: Part[] } {
  return block.type === 'thinking' && Array.isArray(block.geminiParts);
}

async function readStream(
  stream: AsyncGenerator<GenerateContentResponse>,
  onText: ModelCallOptions['onText'],
): Promise<ModelResponse> {
  const parts: Part[] = [];
  let finishReason: string | undefined;
  let usage = emptyUsage();
  let blocked = false;

  for await (const chunk of stream) {
    if (chunk.promptFeedback?.blockReason !== undefined) {
      blocked = true;
    }
    const candidate = chunk.candidates?.[0];
    for (const part of candidate?.content?.parts ?? []) {
      appendPart(parts, part);
      if (
        onText !== undefined &&
        part.thought !== true &&
        part.text !== undefined &&
        part.text !== ''
      ) {
        onText(part.text);
      }
    }
    if (candidate?.finishReason !== undefined) {
      finishReason = candidate.finishReason;
    }
    if (chunk.usageMetadata !== undefined) {
      usage = {
        inputTokens: chunk.usageMetadata.promptTokenCount ?? 0,
        outputTokens:
          (chunk.usageMetadata.candidatesTokenCount ?? 0) +
          (chunk.usageMetadata.thoughtsTokenCount ?? 0),
        cacheReadTokens: chunk.usageMetadata.cachedContentTokenCount ?? 0,
        cacheWriteTokens: 0,
      };
    }
  }

  if (blocked && parts.length === 0) {
    return { content: [], stopReason: 'refusal', usage };
  }
  if (finishReason === undefined) {
    throw new LlmError('The model stopped without giving a reason');
  }

  const withIds = parts.map(ensureCallId);
  const content = toAssistantBlocks(withIds);
  return { content, stopReason: stopReasonOf(finishReason, content), usage };
}

function appendPart(parts: Part[], part: Part): void {
  const last = parts.at(-1);
  if (
    last !== undefined &&
    last.text !== undefined &&
    part.text !== undefined &&
    (last.thought === true) === (part.thought === true) &&
    last.thoughtSignature === undefined &&
    part.functionCall === undefined &&
    last.functionCall === undefined
  ) {
    last.text += part.text;
    if (part.thoughtSignature !== undefined) {
      last.thoughtSignature = part.thoughtSignature;
    }
    return;
  }
  parts.push({ ...part });
}

function ensureCallId(part: Part): Part {
  if (part.functionCall === undefined || part.functionCall.id !== undefined) {
    return part;
  }
  return { ...part, functionCall: { ...part.functionCall, id: randomUUID() } };
}

function toAssistantBlocks(parts: readonly Part[]): AssistantBlock[] {
  const blocks: AssistantBlock[] = [{ type: 'thinking', thinking: '', geminiParts: [...parts] }];
  for (const part of parts) {
    if (part.thought !== true && part.text !== undefined && part.text !== '') {
      blocks.push({ type: 'text', text: part.text });
    }
    if (part.functionCall?.name !== undefined && part.functionCall.id !== undefined) {
      blocks.push({
        type: 'tool_use',
        id: part.functionCall.id,
        name: part.functionCall.name,
        input: part.functionCall.args ?? {},
      });
    }
  }
  return blocks;
}

function stopReasonOf(finishReason: string, content: readonly AssistantBlock[]): StopReason {
  if (content.some((block): block is ToolUseBlock => block.type === 'tool_use')) {
    return 'tool_use';
  }
  if (finishReason === 'MAX_TOKENS') {
    return 'max_tokens';
  }
  if (REFUSAL_REASONS.has(finishReason)) {
    return 'refusal';
  }
  if (finishReason === 'STOP') {
    return 'end_turn';
  }
  throw new LlmError(`The model stopped unexpectedly (${finishReason})`);
}

function emptyUsage(): ModelResponse['usage'] {
  return { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
}

function aborted(signal: AbortSignal): { promise: Promise<never>; cancel: () => void } {
  let cancel = (): void => undefined;
  const promise = new Promise<never>((_resolve, reject) => {
    const onAbort = (): void => reject(abortReason(signal));
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    cancel = () => signal.removeEventListener('abort', onAbort);
  });
  return { promise, cancel };
}

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new Error('aborted');
}

function toLlmError(error: unknown): unknown {
  if (error instanceof LlmError) {
    return error;
  }
  if (error instanceof ApiError) {
    return new LlmError(`The Gemini API call failed: ${error.message}`, error.status, {
      cause: error,
    });
  }
  if (error instanceof Error) {
    return new LlmError(`The Gemini API call failed: ${error.message}`, undefined, {
      cause: error,
    });
  }
  return error;
}
