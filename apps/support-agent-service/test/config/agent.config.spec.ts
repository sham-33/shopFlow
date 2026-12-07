import { readAgentConfig } from '../../src/config/agent.config.js';

describe('readAgentConfig', () => {
  beforeEach(() => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
    vi.stubEnv('AGENT_MODEL', '');
    vi.stubEnv('AGENT_EFFORT', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('needs only the API key outside production', () => {
    expect(readAgentConfig()).toEqual({
      apiKey: 'test-key',
      model: 'claude-sonnet-5-5',
      effort: 'low',
    });
  });

  it('reads the model and the effort', () => {
    vi.stubEnv('AGENT_MODEL', 'claude-opus-5-5');
    vi.stubEnv('AGENT_EFFORT', 'high');

    expect(readAgentConfig()).toMatchObject({ model: 'claude-opus-5-5', effort: 'high' });
  });

  it('rejects an effort that does not exist', () => {
    vi.stubEnv('AGENT_EFFORT', 'extreme');

    expect(readAgentConfig).toThrow('AGENT_EFFORT must be one of low, medium, high, xhigh, max');
  });

  it('always needs the API key', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');

    expect(readAgentConfig).toThrow('ANTHROPIC_API_KEY');
  });

  it.each(['AGENT_MODEL', 'AGENT_EFFORT'])('needs %s in production', (name) => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('AGENT_MODEL', 'claude-sonnet-5-5');
    vi.stubEnv('AGENT_EFFORT', 'low');
    vi.stubEnv(name, '');

    expect(readAgentConfig).toThrow(name);
  });
});
