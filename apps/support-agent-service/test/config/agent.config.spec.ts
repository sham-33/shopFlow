import { readAgentConfig } from '../../src/config/agent.config.js';

describe('readAgentConfig', () => {
  beforeEach(() => {
    vi.stubEnv('AGENT_PROVIDER', '');
    vi.stubEnv('GEMINI_API_KEY', 'gemini-key');
    vi.stubEnv('ANTHROPIC_API_KEY', 'claude-key');
    vi.stubEnv('AGENT_MODEL', '');
    vi.stubEnv('AGENT_EFFORT', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('uses Gemini and needs only its API key outside production', () => {
    expect(readAgentConfig()).toEqual({
      provider: 'gemini',
      apiKey: 'gemini-key',
      model: 'gemini-3.8-flash',
      effort: 'low',
    });
  });

  it('reads Claude when that provider is chosen', () => {
    vi.stubEnv('AGENT_PROVIDER', 'anthropic');

    expect(readAgentConfig()).toEqual({
      provider: 'anthropic',
      apiKey: 'claude-key',
      model: 'claude-sonnet-5-5',
      effort: 'low',
    });
  });

  it('reads the model and the effort', () => {
    vi.stubEnv('AGENT_MODEL', 'gemini-3.5-flash-lite');
    vi.stubEnv('AGENT_EFFORT', 'high');

    expect(readAgentConfig()).toMatchObject({ model: 'gemini-3.5-flash-lite', effort: 'high' });
  });

  it('rejects a provider that does not exist', () => {
    vi.stubEnv('AGENT_PROVIDER', 'ollama');

    expect(readAgentConfig).toThrow('AGENT_PROVIDER must be one of anthropic, gemini');
  });

  it('rejects an effort that does not exist', () => {
    vi.stubEnv('AGENT_EFFORT', 'extreme');

    expect(readAgentConfig).toThrow('AGENT_EFFORT must be one of low, medium, high, xhigh, max');
  });

  it('always needs the Gemini API key', () => {
    vi.stubEnv('GEMINI_API_KEY', '');

    expect(readAgentConfig).toThrow('GEMINI_API_KEY');
  });

  it('always needs the Claude API key when that provider is chosen', () => {
    vi.stubEnv('AGENT_PROVIDER', 'anthropic');
    vi.stubEnv('ANTHROPIC_API_KEY', '');

    expect(readAgentConfig).toThrow('ANTHROPIC_API_KEY');
  });

  it.each(['AGENT_PROVIDER', 'AGENT_MODEL', 'AGENT_EFFORT'])('needs %s in production', (name) => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('AGENT_PROVIDER', 'gemini');
    vi.stubEnv('AGENT_MODEL', 'gemini-3.8-flash');
    vi.stubEnv('AGENT_EFFORT', 'low');
    vi.stubEnv(name, '');

    expect(readAgentConfig).toThrow(name);
  });
});
