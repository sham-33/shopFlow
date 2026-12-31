import type { AgentConfig } from '../config/agent.config.js';
import { AnthropicProvider } from './anthropic.provider.js';
import { GeminiProvider } from './gemini.provider.js';
import type { LlmProvider } from './llm-provider.js';

/** The provider named in the config. */
export function createLlmProvider(config: AgentConfig): LlmProvider {
  return config.provider === 'gemini'
    ? GeminiProvider.fromConfig(config)
    : AnthropicProvider.fromConfig(config);
}
