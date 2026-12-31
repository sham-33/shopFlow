import Anthropic from '@anthropic-ai/sdk';
import type { AgentConfig } from '../config/agent.config.js';
import { LLM_MAX_RETRIES, LLM_TIMEOUT_MS } from '../constants.js';
import {
  type AgentMessage,
  type AssistantBlock,
  LlmError,
  type LlmProvider,
  type ModelCallOptions,
  type ModelRequest,
  type ModelResponse,
  type ToolDefinition,
} from './llm-provider.js';

/** Claude through the Anthropic SDK. The only file that imports it. */

export class AnthropicProvider implements LlmProvider {
  constructor(
    private readonly client: Anthropic,
    private readonly settings: Pick<AgentConfig, 'model' | 'effort'>,
  ) {}

  public static fromConfig(config: AgentConfig): AnthropicProvider {
    const client = new Anthropic({
      apiKey: config.apiKey,
      timeout: LLM_TIMEOUT_MS,
      maxRetries: LLM_MAX_RETRIES,
    });
    return new AnthropicProvider(client, config);
  }

  public async createMessage(
    request: ModelRequest,
    { signal, onText }: ModelCallOptions,
  ): Promise<ModelResponse> {
    try {
      const stream = this.client.messages.stream(this.toParams(request), { signal });
      if (onText) {
        stream.on('text', (delta) => onText(delta));
      }
      return toModelResponse(await stream.finalMessage());
    } catch (error) {
      // A cancelled run is not the model's failure.
      signal.throwIfAborted();
      throw toLlmError(error);
    }
  }

  private toParams({
    system,
    tools,
    messages,
    maxTokens,
  }: ModelRequest): Anthropic.MessageStreamParams {
    return {
      model: this.settings.model,
      max_tokens: maxTokens,
      thinking: { type: 'adaptive' },
      output_config: { effort: this.settings.effort },
      system,
      tools: tools.map(toSdkTool),
      messages: messages.map(toSdkMessage),
    };
  }
}

function toSdkTool({ name, description, inputSchema }: ToolDefinition): Anthropic.Tool {
  return {
    name,
    description,
    input_schema: { ...inputSchema, type: 'object' },
    // The API then guarantees that the model's input matches the schema.
    strict: true,
  };
}

/** Our blocks are the API's own, kept as they came, so nothing is converted. */
function toSdkMessage(message: AgentMessage): Anthropic.MessageParam {
  return message as unknown as Anthropic.MessageParam;
}

function toModelResponse({ content, stop_reason, usage }: Anthropic.Message): ModelResponse {
  if (stop_reason === null) {
    throw new LlmError('The model stopped without giving a reason');
  }
  return {
    content: content as unknown as AssistantBlock[],
    stopReason: stop_reason,
    usage: {
      inputTokens: usage.input_tokens,
      outputTokens: usage.output_tokens,
      cacheReadTokens: usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
    },
  };
}

/** Anything that is not the SDK's own error is a bug here, so it passes through. */
function toLlmError(error: unknown): unknown {
  if (!(error instanceof Anthropic.AnthropicError)) {
    return error;
  }
  const status = error instanceof Anthropic.APIError ? (error.status as number) : undefined;
  return new LlmError(`The Claude API call failed: ${error.message}`, status, { cause: error });
}
