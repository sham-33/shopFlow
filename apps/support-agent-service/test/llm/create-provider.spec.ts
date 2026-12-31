import { AnthropicProvider } from '../../src/llm/anthropic.provider.js';
import { createLlmProvider } from '../../src/llm/create-provider.js';
import { GeminiProvider } from '../../src/llm/gemini.provider.js';

describe('createLlmProvider', () => {
  it('builds Gemini when that provider is chosen', () => {
    expect(
      createLlmProvider({
        provider: 'gemini',
        apiKey: 'gemini-key',
        model: 'gemini-3.8-flash',
        effort: 'low',
      }),
    ).toBeInstanceOf(GeminiProvider);
  });

  it('builds Claude when that provider is chosen', () => {
    expect(
      createLlmProvider({
        provider: 'anthropic',
        apiKey: 'claude-key',
        model: 'claude-sonnet-5-5',
        effort: 'low',
      }),
    ).toBeInstanceOf(AnthropicProvider);
  });
});
