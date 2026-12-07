import { Logger } from '@nestjs/common';
import {
  CUSTOMER_MESSAGES,
  MAX_OUTPUT_TOKENS,
  MAX_OUTPUT_TOKENS_ON_RETRY,
} from '../../src/constants.js';
import { RunFlag, RunStatus } from '../../src/domain/enums.js';
import { AgentRunner, type RunOutcome } from '../../src/harness/agent-runner.js';
import type { RunEvent } from '../../src/harness/run-events.js';
import { DEFAULT_RUN_LIMITS, type RunLimits } from '../../src/harness/stop-conditions.js';
import {
  type AgentMessage,
  LlmError,
  type ModelResponse,
  type StopReason,
} from '../../src/llm/llm-provider.js';
import type { AgentTool } from '../../src/tools/agent-tool.js';
import { ToolRegistry } from '../../src/tools/tool-registry.js';
import { aRunContext } from '../builders/run.builder.js';
import {
  assertValidConversation,
  FakeProvider,
  response,
  type Scripted,
  says,
  toolUse,
  uses,
} from '../fakes/fake.provider.js';
import { stubTool } from '../fakes/stub.tool.js';

interface Setup {
  script: Scripted[];
  tools?: AgentTool[];
  limits?: Partial<RunLimits>;
  history?: AgentMessage[];
  signal?: AbortSignal;
}

async function run({ script, tools = [], limits = {}, history = [], signal }: Setup): Promise<{
  outcome: RunOutcome;
  llm: FakeProvider;
  events: RunEvent[];
}> {
  const llm = new FakeProvider(script);
  const events: RunEvent[] = [];
  const runner = new AgentRunner({
    llm,
    tools: new ToolRegistry(tools),
    systemPrompt: 'You are a test.',
    limits: { ...DEFAULT_RUN_LIMITS, ...limits },
  });
  const outcome = await runner.run(aRunContext(signal && { signal }), {
    history,
    message: 'Where is my order?',
    onEvent: (event) => events.push(event),
  });
  // Whatever happened, the customer can always go on.
  assertValidConversation([
    ...history,
    ...outcome.messages,
    { role: 'user', content: [{ type: 'text', text: 'And now?' }] },
  ]);
  return { outcome, llm, events };
}

/** What is on the customer's screen at the end: each turn's text, without what was discarded. */
function shownText(events: RunEvent[]): string {
  let shown = '';
  let sinceTool = '';
  for (const event of events) {
    if (event.type === 'text_delta') {
      sinceTool += event.text;
    } else if (event.type === 'text_discarded') {
      sinceTool = '';
    } else if (event.type === 'tool_started') {
      shown += sinceTool;
      sinceTool = '';
    }
  }
  return shown + sinceTool;
}

const last = (messages: readonly AgentMessage[]) => messages.at(-1);

describe('AgentRunner', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('answering', () => {
    it("gives the model's answer, and adds both messages to the conversation", async () => {
      const { outcome, llm } = await run({ script: [says('It is confirmed.')] });

      expect(outcome).toEqual({
        status: RunStatus.COMPLETED,
        answer: 'It is confirmed.',
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'Where is my order?' }] },
          { role: 'assistant', content: [{ type: 'text', text: 'It is confirmed.' }] },
        ],
        flags: [],
        modelCalls: 1,
        toolCalls: 0,
        usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0 },
      });
      expect(llm.requests).toEqual([
        {
          system: 'You are a test.',
          tools: [],
          messages: [{ role: 'user', content: [{ type: 'text', text: 'Where is my order?' }] }],
          maxTokens: MAX_OUTPUT_TOKENS,
        },
      ]);
    });

    it('sends the earlier conversation unchanged, thinking included, and never edits it', async () => {
      const history: AgentMessage[] = [
        { role: 'user', content: [{ type: 'text', text: 'Hi' }] },
        {
          role: 'assistant',
          content: [
            { type: 'thinking', thinking: '', signature: 'abc123' },
            { type: 'text', text: 'Hello!' },
          ],
        },
      ];
      const before = structuredClone(history);

      const { llm, outcome } = await run({ history, script: [says('It is confirmed.')] });

      expect(llm.requests[0]?.messages.slice(0, 2)).toEqual(before);
      expect(history).toEqual(before);
      expect(outcome.messages).toHaveLength(2);
    });

    it('keeps the thinking of its own turns, exactly as it came', async () => {
      const thinking = { type: 'thinking' as const, thinking: '', signature: 'sig' };

      const { llm } = await run({
        tools: [stubTool()],
        script: [response('tool_use', [thinking, toolUse('stub')]), says('Done.')],
      });

      expect(llm.requests[1]?.messages[1]).toEqual({
        role: 'assistant',
        content: [thinking, toolUse('stub')],
      });
    });

    it('asks the customer to rephrase when the model ends without any text', async () => {
      const { outcome, events } = await run({
        script: [response('end_turn', [{ type: 'thinking', thinking: '', signature: 'sig' }])],
      });

      expect(outcome).toMatchObject({
        status: RunStatus.COMPLETED,
        answer: CUSTOMER_MESSAGES.NO_ANSWER,
      });
      expect(shownText(events)).toBe(CUSTOMER_MESSAGES.NO_ANSWER);
    });

    it('adds up the tokens of every model call', async () => {
      const usage = { inputTokens: 5, outputTokens: 7, cacheReadTokens: 300, cacheWriteTokens: 40 };

      const { outcome } = await run({
        tools: [stubTool()],
        script: [
          response('tool_use', [toolUse('stub')], usage),
          response('end_turn', [{ type: 'text', text: 'Done.' }], usage),
        ],
      });

      expect(outcome.usage).toEqual({
        inputTokens: 10,
        outputTokens: 14,
        cacheReadTokens: 600,
        cacheWriteTokens: 80,
      });
    });

    it('needs no listener', async () => {
      const runner = new AgentRunner({
        llm: new FakeProvider([says('Hello!')]),
        tools: new ToolRegistry([]),
        systemPrompt: '',
      });

      await expect(
        runner.run(aRunContext(), { history: [], message: 'Hi' }),
      ).resolves.toMatchObject({ answer: 'Hello!' });
    });
  });

  describe('running tools', () => {
    it('runs the tool and sends its result back before answering', async () => {
      const runTool = vi
        .fn<AgentTool['run']>()
        .mockResolvedValue({ content: '{"status":"CONFIRMED"}', isError: false });

      const { outcome, llm } = await run({
        tools: [stubTool({ name: 'get_order', run: runTool })],
        script: [uses('get_order', { orderId: 'o-1' }, 'toolu_1'), says('It is confirmed.')],
      });

      expect(runTool).toHaveBeenCalledExactlyOnceWith({ orderId: 'o-1' }, expect.anything());
      expect(last(llm.requests[1]?.messages ?? [])).toEqual({
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'toolu_1', content: '{"status":"CONFIRMED"}' },
        ],
      });
      expect(outcome).toMatchObject({
        status: RunStatus.COMPLETED,
        answer: 'It is confirmed.',
        modelCalls: 2,
        toolCalls: 1,
      });
    });

    it('answers several tool uses in one message, in the order they were asked', async () => {
      const finished: string[] = [];
      const slow = stubTool({
        name: 'slow',
        run: async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          finished.push('slow');
          return { content: 'slow result', isError: false };
        },
      });
      const fast = stubTool({
        name: 'fast',
        run: () => {
          finished.push('fast');
          return Promise.resolve({ content: 'fast result', isError: false });
        },
      });

      const { llm } = await run({
        tools: [slow, fast],
        script: [response('tool_use', [toolUse('slow'), toolUse('fast')]), says('Done.')],
      });

      // At the same time: the fast one did not wait for the slow one.
      expect(finished).toEqual(['fast', 'slow']);
      expect(llm.requests[1]?.messages).toHaveLength(3);
      expect(last(llm.requests[1]?.messages ?? [])?.content).toEqual([
        { type: 'tool_result', tool_use_id: 'toolu_slow', content: 'slow result' },
        { type: 'tool_result', tool_use_id: 'toolu_fast', content: 'fast result' },
      ]);
    });

    it('runs writes one at a time, in the order asked, after the reads', async () => {
      const log: string[] = [];
      const logged = (name: string, risk: 'read' | 'write') =>
        stubTool({
          name,
          risk,
          run: async () => {
            log.push(`${name} starts`);
            await new Promise((resolve) => setTimeout(resolve, 1));
            log.push(`${name} ends`);
            return { content: name, isError: false };
          },
        });

      const { llm } = await run({
        tools: [logged('write_1', 'write'), logged('write_2', 'write'), logged('read_1', 'read')],
        script: [
          response('tool_use', [toolUse('write_1'), toolUse('read_1'), toolUse('write_2')]),
          says('Done.'),
        ],
      });

      expect(log).toEqual([
        'read_1 starts',
        'read_1 ends',
        'write_1 starts',
        'write_1 ends',
        'write_2 starts',
        'write_2 ends',
      ]);
      expect(last(llm.requests[1]?.messages ?? [])?.content).toMatchObject([
        { tool_use_id: 'toolu_write_1' },
        { tool_use_id: 'toolu_read_1' },
        { tool_use_id: 'toolu_write_2' },
      ]);
    });

    it('tells the model when a tool fails, and goes on', async () => {
      const failing = stubTool({
        run: () => Promise.resolve({ content: 'Not found.', isError: true }),
      });

      const { outcome, llm } = await run({
        tools: [failing],
        script: [uses('stub'), says('I could not find it.')],
      });

      expect(last(llm.requests[1]?.messages ?? [])?.content).toEqual([
        { type: 'tool_result', tool_use_id: 'toolu_stub', content: 'Not found.', is_error: true },
      ]);
      expect(outcome.status).toBe(RunStatus.COMPLETED);
    });

    it('tells the model when it asks for a tool that does not exist', async () => {
      const { llm } = await run({
        tools: [stubTool({ name: 'get_order' })],
        script: [uses('refund_everything'), says('I cannot do that.')],
      });

      expect(last(llm.requests[1]?.messages ?? [])?.content).toMatchObject([
        { is_error: true, content: expect.stringContaining('get_order') as string },
      ]);
    });

    it('says what it does as it goes', async () => {
      const { events } = await run({
        tools: [stubTool()],
        script: [
          response('tool_use', [{ type: 'text', text: 'Let me look.' }, toolUse('stub')]),
          says('Found it.'),
        ],
      });

      expect(events).toEqual([
        { type: 'run_started', runId: 'run-1' },
        { type: 'text_delta', text: 'Let me look.' },
        { type: 'tool_started', toolUseId: 'toolu_stub', tool: 'stub' },
        { type: 'tool_finished', toolUseId: 'toolu_stub', tool: 'stub', isError: false },
        { type: 'text_delta', text: 'Found it.' },
        { type: 'run_completed', status: RunStatus.COMPLETED },
      ]);
    });
  });

  describe('when the model runs out of tokens', () => {
    const cutOffInTool = response('max_tokens', [
      { type: 'text', text: 'Let me ' },
      toolUse('stub', { orderId: '0b5a' }),
    ]);
    const cutOffInThought = response('max_tokens', [
      { type: 'thinking', thinking: '', signature: 'sig' },
    ]);

    it.each([
      ['in the middle of a tool call', cutOffInTool],
      ['before it wrote any answer', cutOffInThought],
    ])('asks again with more room when cut off %s', async (_case, cutOff) => {
      const runTool = vi.fn<AgentTool['run']>();

      const { outcome, llm, events } = await run({
        tools: [stubTool({ run: runTool })],
        script: [cutOff, says('It is confirmed.')],
      });

      expect(runTool).not.toHaveBeenCalled();
      expect(llm.requests.map(({ maxTokens }) => maxTokens)).toEqual([
        MAX_OUTPUT_TOKENS,
        MAX_OUTPUT_TOKENS_ON_RETRY,
      ]);
      // The same question: what was cut off is not part of the conversation.
      expect(llm.requests[1]?.messages).toEqual(llm.requests[0]?.messages);
      expect(outcome).toMatchObject({ status: RunStatus.COMPLETED, modelCalls: 2 });
      expect(shownText(events)).toBe('It is confirmed.');
    });

    it('gives the extra room to that one call only', async () => {
      const { llm } = await run({
        tools: [stubTool()],
        script: [cutOffInTool, uses('stub'), says('Done.')],
      });

      expect(llm.requests.map(({ maxTokens }) => maxTokens)).toEqual([
        MAX_OUTPUT_TOKENS,
        MAX_OUTPUT_TOKENS_ON_RETRY,
        MAX_OUTPUT_TOKENS,
      ]);
    });

    it('gives up when it is cut off again', async () => {
      const { outcome, llm, events } = await run({
        tools: [stubTool()],
        script: [cutOffInTool, cutOffInTool],
      });

      expect(llm.requests).toHaveLength(2);
      expect(outcome).toMatchObject({
        status: RunStatus.FAILED,
        flags: [RunFlag.UNEXPECTED_STOP],
        toolCalls: 0,
      });
      expect(shownText(events)).toBe(CUSTOMER_MESSAGES.FAILED);
    });

    it('shows an answer that was cut short, with a note', async () => {
      const { outcome, events } = await run({
        script: [response('max_tokens', [{ type: 'text', text: 'Your orders are' }])],
      });

      const expected = `Your orders are\n\n${CUSTOMER_MESSAGES.CUT_SHORT}`;
      expect(outcome).toMatchObject({ status: RunStatus.COMPLETED, answer: expected });
      expect(shownText(events)).toBe(expected);
      // The conversation keeps the model's own words only.
      expect(last(outcome.messages)?.content).toEqual([{ type: 'text', text: 'Your orders are' }]);
    });
  });

  describe('when the model declines', () => {
    const refusal = response('refusal', [
      { type: 'text', text: 'To build that, first' },
      toolUse('stub'),
    ]);

    it('says so politely, flags the run and shows nothing of the declined answer', async () => {
      const { outcome, events } = await run({ tools: [stubTool()], script: [refusal] });

      expect(outcome).toMatchObject({
        status: RunStatus.COMPLETED,
        answer: CUSTOMER_MESSAGES.REFUSED,
        flags: [RunFlag.REFUSAL],
      });
      expect(shownText(events)).toBe(CUSTOMER_MESSAGES.REFUSED);
    });

    it('never runs the tools of a declined answer', async () => {
      const runTool = vi.fn<AgentTool['run']>();

      await run({ tools: [stubTool({ run: runTool })], script: [refusal] });

      expect(runTool).not.toHaveBeenCalled();
    });

    it('leaves the turn out of the conversation, so the next one starts clean', async () => {
      const { outcome } = await run({ tools: [stubTool()], script: [refusal] });

      expect(outcome.messages).toEqual([]);
    });
  });

  it.each<[StopReason, ModelResponse]>([
    ['pause_turn', response('pause_turn', [{ type: 'text', text: 'Hm' }])],
    ['stop_sequence', response('stop_sequence', [{ type: 'text', text: 'Hm' }])],
    ['model_context_window_exceeded', response('model_context_window_exceeded', [])],
    ['tool_use', response('tool_use', [{ type: 'text', text: 'Hm' }])],
  ])('fails and flags the run when the model stops unexpectedly (%s)', async (_reason, stop) => {
    const { outcome, events } = await run({ script: [stop] });

    expect(outcome).toMatchObject({
      status: RunStatus.FAILED,
      answer: CUSTOMER_MESSAGES.FAILED,
      flags: [RunFlag.UNEXPECTED_STOP],
    });
    expect(shownText(events)).toBe(CUSTOMER_MESSAGES.FAILED);
    expect(events.at(-1)).toEqual({ type: 'run_failed' });
  });

  describe('limits', () => {
    const forever = (count: number) =>
      Array.from({ length: count }, (_, i) => uses('stub', {}, `toolu_${i}`));

    it('stops after 10 model calls', async () => {
      const { outcome, llm, events } = await run({ tools: [stubTool()], script: forever(20) });

      expect(llm.requests).toHaveLength(10);
      expect(outcome).toMatchObject({
        status: RunStatus.STOPPED_BUDGET,
        answer: CUSTOMER_MESSAGES.STOPPED,
        modelCalls: 10,
      });
      expect(events.at(-1)).toEqual({ type: 'run_completed', status: RunStatus.STOPPED_BUDGET });
    });

    it('still gives an answer that comes with the 10th call', async () => {
      const { outcome } = await run({
        tools: [stubTool()],
        script: [...forever(9), says('Finally.')],
      });

      expect(outcome).toMatchObject({ status: RunStatus.COMPLETED, modelCalls: 10 });
    });

    const toolUses = (from: number, count: number) =>
      response(
        'tool_use',
        Array.from({ length: count }, (_, i) => toolUse('stub', {}, `toolu_${from + i}`)),
      );

    it('runs 15 tools', async () => {
      const { outcome } = await run({
        tools: [stubTool()],
        script: [toolUses(0, 10), toolUses(10, 5), says('Done.')],
      });

      expect(outcome).toMatchObject({ status: RunStatus.COMPLETED, toolCalls: 15 });
    });

    it('runs none of the tools of a turn that would pass 15', async () => {
      const runTool = vi
        .fn<AgentTool['run']>()
        .mockResolvedValue({ content: 'done', isError: false });

      const { outcome } = await run({
        tools: [stubTool({ run: runTool })],
        script: [toolUses(0, 10), toolUses(10, 6)],
      });

      expect(runTool).toHaveBeenCalledTimes(10);
      expect(outcome).toMatchObject({ status: RunStatus.STOPPED_BUDGET, toolCalls: 10 });
    });

    it('stops once the run has used its tokens, cached ones included', async () => {
      const usage = { inputTokens: 1, outputTokens: 1, cacheReadTokens: 50, cacheWriteTokens: 48 };

      const { outcome, llm } = await run({
        tools: [stubTool()],
        limits: { maxTokens: 100 },
        script: [response('tool_use', [toolUse('stub')], usage), says('Too late.')],
      });

      expect(llm.requests).toHaveLength(1);
      expect(outcome.status).toBe(RunStatus.STOPPED_BUDGET);
    });

    it('stops when one tool has failed 3 times', async () => {
      const failing = stubTool({ run: () => Promise.resolve({ content: 'No.', isError: true }) });

      const { outcome, llm } = await run({ tools: [failing], script: forever(10) });

      expect(llm.requests).toHaveLength(3);
      expect(outcome).toMatchObject({ status: RunStatus.STOPPED_BUDGET, toolCalls: 3 });
    });

    it('counts the failures of each tool on its own', async () => {
      const failing = (name: string) =>
        stubTool({ name, run: () => Promise.resolve({ content: 'No.', isError: true }) });

      const { outcome } = await run({
        tools: [failing('a'), failing('b')],
        script: [uses('a'), uses('b'), uses('a'), uses('b'), says('Neither works.')],
      });

      expect(outcome.status).toBe(RunStatus.COMPLETED);
    });
  });

  describe('when something breaks', () => {
    it('apologises when the model cannot be reached, keeping what it had done', async () => {
      const { outcome, events } = await run({
        tools: [stubTool()],
        script: [uses('stub'), new LlmError('The Claude API call failed: overloaded', 529)],
      });

      expect(outcome).toMatchObject({
        status: RunStatus.FAILED,
        answer: CUSTOMER_MESSAGES.FAILED,
        modelCalls: 1,
        toolCalls: 1,
      });
      // The question, the tool use, its result, and the apology.
      expect(outcome.messages).toHaveLength(4);
      expect(shownText(events)).toBe(CUSTOMER_MESSAGES.FAILED);
      expect(events.at(-1)).toEqual({ type: 'run_failed' });
      expect(Logger.prototype.error).toHaveBeenCalled();
    });

    it('takes back an answer that broke off half way', async () => {
      const { events } = await run({
        script: [
          ({ onText }) => {
            onText?.('Your order is');
            return Promise.reject(new LlmError('connection lost'));
          },
        ],
      });

      expect(shownText(events)).toBe(CUSTOMER_MESSAGES.FAILED);
    });

    it('fails the run, not the caller, when the code itself has a bug', async () => {
      const broken = stubTool({ run: () => Promise.reject(new TypeError('x is undefined')) });

      const { outcome } = await run({ tools: [broken], script: [uses('stub')] });

      expect(outcome.status).toBe(RunStatus.FAILED);
      expect(Logger.prototype.error).toHaveBeenCalledWith(
        expect.stringContaining('x is undefined'),
        expect.any(String),
      );
    });

    it('stops when the run is aborted, and answers the tools it did not finish', async () => {
      const abort = new AbortController();
      const aborting = stubTool({
        run: () => {
          abort.abort(new Error('the service is stopping'));
          abort.signal.throwIfAborted();
          return Promise.reject(new Error('not reached'));
        },
      });

      const { outcome } = await run({
        tools: [aborting],
        script: [uses('stub', {}, 'toolu_1')],
        signal: abort.signal,
      });

      expect(outcome.status).toBe(RunStatus.FAILED);
      expect(outcome.messages.at(-2)?.content).toEqual([
        {
          type: 'tool_result',
          tool_use_id: 'toolu_1',
          content: 'Not run: the run was stopped.',
          is_error: true,
        },
      ]);
      // Nobody needs waking up for it.
      expect(Logger.prototype.error).not.toHaveBeenCalled();
    });
  });
});
