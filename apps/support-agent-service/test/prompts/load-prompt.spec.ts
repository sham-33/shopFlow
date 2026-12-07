import { PROMPT_VERSION } from '../../src/constants.js';
import { OrderStatus } from '../../src/domain/enums.js';
import { loadPrompt } from '../../src/prompts/load-prompt.js';

describe('loadPrompt', () => {
  it('reads the prompt of a version', () => {
    expect(loadPrompt('v1')).toMatch(/^You are the support assistant of ShopFlow/);
  });

  it('fails for a version that does not exist', () => {
    expect(() => loadPrompt('v0')).toThrow('support-agent.v0.md');
  });
});

describe('the prompt in use', () => {
  const prompt = loadPrompt(PROMPT_VERSION);

  it.each(Object.values(OrderStatus))('explains the status %s', (status) => {
    expect(prompt).toContain(`- ${status}: `);
  });
});
