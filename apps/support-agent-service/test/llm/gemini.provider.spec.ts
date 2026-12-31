import { GoogleGenAI } from '@google/genai';
import { GeminiProvider } from '../../src/llm/gemini.provider.js';
import { LlmError, type ModelRequest } from '../../src/llm/llm-provider.js';

type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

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

const SIGNATURE = 'c2lnbmF0dXJl';

function streamOf(chunks: readonly unknown[]): Response {
  const body = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('');
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}

function toolUseStream(): unknown[] {
  return [
    {
      candidates: [
        {
          content: {
            role: 'model',
            parts: [
              { text: 'Let me ', thought: false },
              { text: 'look.' },
              {
                functionCall: { id: 'call_1', name: 'get_order', args: { orderId: 'o-1' } },
                thoughtSignature: SIGNATURE,
              },
            ],
          },
          finishReason: 'STOP',
        },
      ],
      usageMetadata: {
        promptTokenCount: 25,
        candidatesTokenCount: 12,
        thoughtsTokenCount: 50,
        cachedContentTokenCount: 3_000,
      },
    },
  ];
}

function apiError(status: number, message: string): Response {
  return Response.json({ error: { code: status, message, status: 'ERROR' } }, { status });
}

function setUp(fetch: Fetch): GeminiProvider {
  const client = new GoogleGenAI({
    apiKey: 'test-key',
    httpOptions: { fetch, retryOptions: { attempts: 1 } },
  });
  return new GeminiProvider(client, { model: 'gemini-3.8-flash', effort: 'low' });
}

function requestUrl(url: RequestInfo | URL | undefined): string {
  if (typeof url === 'string') {
    return url;
  }
  if (url instanceof URL) {
    return url.href;
  }
  return url?.url ?? '';
}

const signal = new AbortController().signal;

describe('GeminiProvider', () => {
  it('asks Gemini, as configured, with the tools and thinking level', async () => {
    const fetch = vi.fn<Fetch>(() => Promise.resolve(streamOf(toolUseStream())));

    await setUp(fetch).createMessage(REQUEST, { signal });

    const [url, init] = fetch.mock.calls[0] ?? [];
    const href = requestUrl(url);
    expect(href).toContain('gemini-3.8-flash');
    expect(href).toContain('streamGenerateContent');
    const body = JSON.parse(init?.body as string) as Record<string, unknown>;
    expect(body).toMatchObject({
      systemInstruction: { parts: [{ text: 'You are a test.' }] },
      generationConfig: { maxOutputTokens: 4_096, thinkingConfig: { thinkingLevel: 'LOW' } },
      tools: [
        {
          functionDeclarations: [
            {
              name: 'get_order',
              description: 'Gets an order.',
              parametersJsonSchema: REQUEST.tools[0]?.inputSchema,
            },
          ],
        },
      ],
      contents: [{ role: 'user', parts: [{ text: 'Where is my order?' }] }],
    });
  });

  it("gives Gemini's answer, why it stopped and what it used", async () => {
    const provider = setUp(() => Promise.resolve(streamOf(toolUseStream())));

    await expect(provider.createMessage(REQUEST, { signal })).resolves.toEqual({
      content: [
        {
          type: 'thinking',
          thinking: '',
          geminiParts: [
            { text: 'Let me look.', thought: false },
            {
              functionCall: { id: 'call_1', name: 'get_order', args: { orderId: 'o-1' } },
              thoughtSignature: SIGNATURE,
            },
          ],
        },
        { type: 'text', text: 'Let me look.' },
        { type: 'tool_use', id: 'call_1', name: 'get_order', input: { orderId: 'o-1' } },
      ],
      stopReason: 'tool_use',
      usage: { inputTokens: 25, outputTokens: 62, cacheReadTokens: 3_000, cacheWriteTokens: 0 },
    });
  });

  it('passes the text on as it arrives', async () => {
    const onText = vi.fn<(delta: string) => void>();

    await setUp(() => Promise.resolve(streamOf(toolUseStream()))).createMessage(REQUEST, {
      signal,
      onText,
    });

    expect(onText.mock.calls).toEqual([['Let me '], ['look.']]);
  });

  it('sends the thought signature and the tool result back', async () => {
    const bodies: string[] = [];
    const provider = setUp((_url, init) => {
      bodies.push(init?.body as string);
      return Promise.resolve(streamOf(toolUseStream()));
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
            content: [
              { type: 'tool_result', tool_use_id: 'call_1', content: '{"status":"CONFIRMED"}' },
            ],
          },
        ],
      },
      { signal },
    );

    expect(JSON.parse(bodies[1] ?? '')).toMatchObject({
      contents: [
        { role: 'user', parts: [{ text: 'Where is my order?' }] },
        {
          role: 'model',
          parts: [
            { text: 'Let me look.' },
            {
              functionCall: { id: 'call_1', name: 'get_order', args: { orderId: 'o-1' } },
              thoughtSignature: SIGNATURE,
            },
          ],
        },
        {
          role: 'user',
          parts: [
            {
              functionResponse: {
                id: 'call_1',
                name: 'get_order',
                response: { status: 'CONFIRMED' },
              },
            },
          ],
        },
      ],
    });
  });

  it('ends the turn when Gemini answers in text', async () => {
    const provider = setUp(() =>
      Promise.resolve(
        streamOf([
          {
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: [{ text: 'It is confirmed.', thoughtSignature: SIGNATURE }],
                },
                finishReason: 'STOP',
              },
            ],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 4 },
          },
        ]),
      ),
    );

    await expect(provider.createMessage(REQUEST, { signal })).resolves.toMatchObject({
      stopReason: 'end_turn',
      content: [{ type: 'thinking' }, { type: 'text', text: 'It is confirmed.' }],
    });
  });

  it('treats a safety stop as a refusal', async () => {
    const provider = setUp(() =>
      Promise.resolve(
        streamOf([
          {
            candidates: [{ finishReason: 'SAFETY' }],
            usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 0 },
          },
        ]),
      ),
    );

    await expect(provider.createMessage(REQUEST, { signal })).resolves.toMatchObject({
      stopReason: 'refusal',
    });
  });

  it.each([400, 401, 429, 503])(
    'throws an LlmError with the status when the API answers %i',
    async (status) => {
      const call = setUp(() => Promise.resolve(apiError(status, 'no'))).createMessage(REQUEST, {
        signal,
      });

      await expect(call).rejects.toBeInstanceOf(LlmError);
      await expect(call).rejects.toMatchObject({ status });
    },
  );

  it('throws an LlmError when the API cannot be reached', async () => {
    const call = setUp(() => Promise.reject(new TypeError('fetch failed'))).createMessage(REQUEST, {
      signal,
    });

    await expect(call).rejects.toBeInstanceOf(LlmError);
    await expect(call).rejects.toMatchObject({ status: undefined });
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
      GeminiProvider.fromConfig({
        provider: 'gemini',
        apiKey: 'test-key',
        model: 'gemini-3.8-flash',
        effort: 'low',
      }),
    ).toBeInstanceOf(GeminiProvider);
  });
});
