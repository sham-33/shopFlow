import { Logger } from '@nestjs/common';
import { z } from 'zod';
import type { RunContext } from '../../src/harness/run-context.js';
import { ShopFlowUnavailableError } from '../../src/shopflow/shopflow-client.js';
import { ToolError, type ToolRisk } from '../../src/tools/agent-tool.js';
import { BaseTool } from '../../src/tools/base.tool.js';
import { aRunContext } from '../builders/run.builder.js';

const inputSchema = z.strictObject({ count: z.int().min(1).max(10) });
type Work = (input: { count: number }, ctx: RunContext) => Promise<unknown>;

class TestTool extends BaseTool<typeof inputSchema> {
  public readonly name = 'test_tool';
  public readonly description = 'A tool for tests.';
  public readonly inputSchema = inputSchema;

  constructor(
    private readonly work: Work,
    public readonly risk: ToolRisk = 'read',
  ) {
    super();
  }

  protected execute(input: { count: number }, ctx: RunContext): Promise<unknown> {
    return this.work(input, ctx);
  }
}

const NOT_RESPONDING = {
  isError: true,
  content: expect.stringContaining('ShopFlow is not responding') as string,
};

describe('BaseTool', () => {
  let work: ReturnType<typeof vi.fn<Work>>;

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.useFakeTimers();
    work = vi.fn<Work>();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('gives the result as JSON', async () => {
    work.mockResolvedValue({ status: 'CONFIRMED', total: 2499 });

    await expect(new TestTool(work).run({ count: 3 }, aRunContext())).resolves.toEqual({
      content: '{"status":"CONFIRMED","total":2499}',
      isError: false,
    });
    expect(work).toHaveBeenCalledExactlyOnceWith(
      { count: 3 },
      expect.objectContaining({ runId: 'run-1', customerId: aRunContext().customerId }),
    );
    // No timer is left behind.
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['a number out of range', { count: 11 }, 'count'],
    ['a missing field', {}, 'count'],
    ['an unknown field', { count: 1, customerId: 'someone-else' }, 'customerId'],
    ['no object at all', 'three', 'object'],
  ])('does nothing with %s, and says what is wrong', async (_case, input, mentioned) => {
    const outcome = await new TestTool(work).run(input, aRunContext());

    expect(outcome.isError).toBe(true);
    expect(outcome.content).toContain(mentioned);
    expect(work).not.toHaveBeenCalled();
  });

  it('passes on what the tool wants the model to know', async () => {
    work.mockRejectedValue(new ToolError('Order o-1 was not found.'));

    await expect(new TestTool(work).run({ count: 1 }, aRunContext())).resolves.toEqual({
      content: 'Order o-1 was not found.',
      isError: true,
    });
    expect(work).toHaveBeenCalledOnce();
  });

  it('hides the details of a bug from the model, and logs them', async () => {
    work.mockRejectedValue(new TypeError('cannot read db_password of undefined'));

    const outcome = await new TestTool(work).run({ count: 1 }, aRunContext());

    expect(outcome.isError).toBe(true);
    expect(outcome.content).not.toContain('db_password');
    expect(work).toHaveBeenCalledOnce();
    expect(Logger.prototype.error).toHaveBeenCalledWith(
      expect.stringContaining('db_password'),
      expect.any(String),
    );
  });

  describe('when ShopFlow does not answer', () => {
    it('tries a read once more, after half a second', async () => {
      work
        .mockRejectedValueOnce(new ShopFlowUnavailableError('502'))
        .mockResolvedValueOnce({ ok: true });

      const running = new TestTool(work).run({ count: 1 }, aRunContext());
      await vi.advanceTimersByTimeAsync(499);
      expect(work).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(1);

      await expect(running).resolves.toEqual({ content: '{"ok":true}', isError: false });
      expect(work).toHaveBeenCalledTimes(2);
    });

    it('gives up after the second time', async () => {
      work.mockRejectedValue(new ShopFlowUnavailableError('502'));

      const running = new TestTool(work).run({ count: 1 }, aRunContext());
      await vi.runAllTimersAsync();

      await expect(running).resolves.toEqual(NOT_RESPONDING);
      expect(work).toHaveBeenCalledTimes(2);
    });

    it('never repeats a write: it may have gone through', async () => {
      work.mockRejectedValue(new ShopFlowUnavailableError('502'));

      const running = new TestTool(work, 'write').run({ count: 1 }, aRunContext());
      await vi.runAllTimersAsync();

      await expect(running).resolves.toEqual(NOT_RESPONDING);
      expect(work).toHaveBeenCalledOnce();
    });

    it('waits 5 seconds each time, and tells the work to stop', async () => {
      const signals: AbortSignal[] = [];
      // Work that never ends, and does not listen to its signal.
      work.mockImplementation((_input, { signal }) => {
        signals.push(signal);
        return new Promise(() => undefined);
      });

      const running = new TestTool(work).run({ count: 1 }, aRunContext());
      await vi.advanceTimersByTimeAsync(4_999);
      expect(signals[0]?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(signals[0]?.aborted).toBe(true);
      await vi.advanceTimersByTimeAsync(500 + 5_000);

      await expect(running).resolves.toEqual(NOT_RESPONDING);
      expect(signals).toHaveLength(2);
    });
  });

  describe('when the run is stopped', () => {
    it('stops at once, and says so by throwing', async () => {
      const run = new AbortController();
      work.mockReturnValue(new Promise(() => undefined));

      const running = new TestTool(work).run({ count: 1 }, aRunContext({ signal: run.signal }));
      const stopped = expect(running).rejects.toThrow('the service is stopping');
      run.abort(new Error('the service is stopping'));

      await stopped;
      expect(vi.getTimerCount()).toBe(0);
    });

    it('does not try again', async () => {
      const run = new AbortController();
      work.mockRejectedValue(new ShopFlowUnavailableError('502'));

      const running = new TestTool(work).run({ count: 1 }, aRunContext({ signal: run.signal }));
      const stopped = expect(running).rejects.toThrow('the service is stopping');
      await vi.advanceTimersByTimeAsync(100);
      run.abort(new Error('the service is stopping'));
      await vi.runAllTimersAsync();

      await stopped;
      expect(work).toHaveBeenCalledOnce();
    });
  });
});
