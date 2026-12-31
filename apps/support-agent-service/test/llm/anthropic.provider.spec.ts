import Anthropic from '@anthropic-ai/sdk';
import { AnthropicProvider } from '../../src/llm/anthropic.provider.js';
import { LlmError, type ModelRequest } from '../../src/llm/llm-provider.js';

type Fetch = NonNullable<ConstructorParameters<typeof Anthropic>[0]>['fetch'];

const REQUEST: ModelRequest = {
  system: 'You are a test.',
  tools: [
    {
      name: 'get_order',
      description: 'Gets an order.',
      inputSchema: {
        type: 'object',
        properties: { orderId: { type: 'string' } },
        required: ['orderId'],
        additionalProperties: false,
      },
    },
  ],
  messages: [{ role: 'user', content: [{ type: 'text', text: 'Where is my order?' }] }],
  maxTokens: 4_096,
};

const THINKING = { type: 'thinking', thinking: '', signature: 'c2lnbmF0dXJl' };

/** The API's stream of one message: thinking, some text and a tool use. */
const TOOL_USE_STREAM = [
  {
    type: 'message_start',
    message: {
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'claude-sonnet-5-5',
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: {
        input_tokens: 25,
        cache_creation_input_tokens: 300,
        cache_read_input_tokens: 3_000,
        output_tokens: 1,
      },
    },
  },
  {
    type: 'content_block_start',
    index: 0,
    content_block: { type: 'thinking', thinking: '', signature: '' },
  },
  {
    type: 'content_block_delta',
    index: 0,
    delta: { type: 'signature_delta', signature: THINKING.signature },
  },
  { type: 'content_block_stop', index: 0 },
  { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Let me ' } },
  { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'look.' } },
  { type: 'content_block_stop', index: 1 },
  {
    type: 'content_block_start',
    index: 2,
    content_block: { type: 'tool_use', id: 'toolu_1', name: 'get_order', input: {} },
  },
  {
    type: 'content_block_delta',
    index: 2,
    delta: { type: 'input_json_delta', partial_json: '{"orderId":"o-1"}' },
  },
  { type: 'content_block_stop', index: 2 },
  {
    type: 'message_delta',
    delta: { stop_reason: 'tool_use', stop_sequence: null },
    usage: { output_tokens: 62 },
  },
  { type: 'message_stop' },
];

function streamOf(events: readonly { type: string }[]): Response {
  const body = events
    .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
    .join('');
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}

function apiError(status: number, type: string): Response {
  return Response.json({ type: 'error', error: { type, message: `${type} happened` } }, { status });
}

/** The real SDK, with the network replaced. */
function setUp(fetch: Fetch): AnthropicProvider {
  const client = new Anthropic({ apiKey: 'test-key', maxRetries: 0, fetch });
  return new AnthropicProvider(client, { model: 'claude-sonnet-5-5', effort: 'low' });
}

const signal = new AbortController().signal;

describe('AnthropicProvider', () => {
  it('asks Claude, as configured, with strict tools', async () => {
    const fetch = vi.fn<NonNullable<Fetch>>(() => Promise.resolve(streamOf(TOOL_USE_STREAM)));

    await setUp(fetch).createMessage(REQUEST, { signal });

    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toContain('/v1/messages');
    expect(new Headers(init?.headers as HeadersInit).get('anthropic-version')).toBe('2026-10-21');
    expect(JSON.parse(init?.body as string)).toEqual({
      model: 'claude-sonnet-5-5',
      max_tokens: 4_096,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'low' },
      system: 'You are a test.',
      tools: [
        {
          name: 'get_order',
          description: 'Gets an order.',
          strict: true,
          input_schema: REQUEST.tools[0]?.inputSchema,
        },
      ],
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Where is my order?' }] }],
      stream: true,
    });
  });

  it("gives Claude's answer, why it stopped and what it used", async () => {
    const provider = setUp(() => Promise.resolve(streamOf(TOOL_USE_STREAM)));

    await expect(provider.createMessage(REQUEST, { signal })).resolves.toEqual({
      content: [
        THINKING,
        { type: 'text', text: 'Let me look.' },
        { type: 'tool_use', id: 'toolu_1', name: 'get_order', input: { orderId: 'o-1' } },
      ],
      stopReason: 'tool_use',
      usage: { inputTokens: 25, outputTokens: 62, cacheReadTokens: 3_000, cacheWriteTokens: 300 },
    });
  });

  it('passes the text on as it arrives', async () => {
    const onText = vi.fn<(delta: string) => void>();

    await setUp(() => Promise.resolve(streamOf(TOOL_USE_STREAM))).createMessage(REQUEST, {
      signal,
      onText,
    });

    expect(onText.mock.calls).toEqual([['Let me '], ['look.']]);
  });

  it('sends an answer back exactly as it came', async () => {
    const bodies: string[] = [];
    const provider = setUp((_url, init) => {
      bodies.push(init?.body as string);
      return Promise.resolve(streamOf(TOOL_USE_STREAM));
    });
    const { content } = await provider.createMessage(REQUEST, { signal });

    await provider.createMessage(
      {
        ...REQUEST,
        messages: [
          ...REQUEST.messages,
          { role: 'assistant', content },
          {
            role: 'user',
            content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: '{}' }],
          },
        ],
      },
      { signal },
    );

    expect(JSON.parse(bodies[1] ?? '')).toMatchObject({
      messages: [
        {},
        {
          role: 'assistant',
          content: [
            THINKING,
            { type: 'text', text: 'Let me look.' },
            { type: 'tool_use', id: 'toolu_1', name: 'get_order', input: { orderId: 'o-1' } },
          ],
        },
        {},
      ],
    });
  });

  it('counts no cached tokens when the API names none', async () => {
    const [start, ...rest] = TOOL_USE_STREAM;
    const uncached = {
      ...start,
      type: 'message_start',
      message: { ...start?.message, usage: { input_tokens: 25, output_tokens: 1 } },
    };

    await expect(
      setUp(() => Promise.resolve(streamOf([uncached, ...rest]))).createMessage(REQUEST, {
        signal,
      }),
    ).resolves.toMatchObject({ usage: { cacheReadTokens: 0, cacheWriteTokens: 0 } });
  });

  it.each([
    [400, 'invalid_request_error'],
    [401, 'authentication_error'],
    [429, 'rate_limit_error'],
    [529, 'overloaded_error'],
  ])('throws an LlmError with the status when the API answers %i', async (status, type) => {
    const call = setUp(() => Promise.resolve(apiError(status, type))).createMessage(REQUEST, {
      signal,
    });

    await expect(call).rejects.toBeInstanceOf(LlmError);
    await expect(call).rejects.toMatchObject({
      status,
      message: expect.stringContaining(type) as string,
    });
  });

  it('throws an LlmError when the API cannot be reached', async () => {
    const call = setUp(() => Promise.reject(new TypeError('fetch failed'))).createMessage(REQUEST, {
      signal,
    });

    await expect(call).rejects.toBeInstanceOf(LlmError);
    await expect(call).rejects.toMatchObject({ status: undefined });
  });

  it('throws an LlmError when the answer breaks off', async () => {
    const call = setUp(() => Promise.resolve(streamOf(TOOL_USE_STREAM.slice(0, 6)))).createMessage(
      REQUEST,
      { signal },
    );

    await expect(call).rejects.toBeInstanceOf(LlmError);
  });

  it('throws the reason of the abort when the run is stopped, not an LlmError', async () => {
    const run = new AbortController();
    const provider = setUp(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );

    const call = provider.createMessage(REQUEST, { signal: run.signal });
    const stopped = expect(call).rejects.toThrow('the service is stopping');
    run.abort(new Error('the service is stopping'));

    await stopped;
  });

  it('can be made from the config', () => {
    expect(
      AnthropicProvider.fromConfig({
        provider: 'anthropic',
        apiKey: 'test-key',
        model: 'claude-sonnet-5-5',
        effort: 'low',
      }),
    ).toBeInstanceOf(AnthropicProvider);
  });
});
