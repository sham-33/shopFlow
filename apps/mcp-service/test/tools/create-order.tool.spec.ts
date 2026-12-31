import type { Mocked } from 'vitest';
import { OrderStatus, PaymentMethod } from '../../src/domain/enums.js';
import type { ShopFlowClient } from '../../src/shopflow/shopflow-client.js';
import {
  ShopFlowRefusedError,
  ShopFlowUnavailableError,
} from '../../src/shopflow/shopflow-errors.js';
import { CreateOrderTool } from '../../src/tools/create-order.tool.js';
import { anOrder, aShopFlow, ORDER_ID, PRODUCT_ID } from '../builders/shopflow.builder.js';
import { CUSTOMER } from '../helpers/mcp-client.js';
import { silenceLogs } from '../helpers/silence-logs.js';

const INPUT = {
  items: [{ productId: PRODUCT_ID, quantity: 2 }],
  paymentMethod: PaymentMethod.WALLET,
};
const NO_ANSWER = new ShopFlowUnavailableError('POST /api/v1/orders got no answer');

// The retry and the wait, on a fake clock. The tool is called directly here;
// tools.spec.ts calls it through MCP.
describe('CreateOrderTool', () => {
  let shopflow: Mocked<ShopFlowClient>;
  let cancelled: AbortController;

  beforeEach(() => {
    silenceLogs();
    vi.useFakeTimers();
    shopflow = aShopFlow();
    cancelled = new AbortController();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** Runs the tool to its end, and says how long it took on the fake clock. */
  const run = async (): Promise<{ text: string; isError: boolean; ms: number }> => {
    const startedAt = Date.now();
    let endedAt = startedAt;
    const running = new CreateOrderTool(shopflow)
      .run(INPUT, { caller: CUSTOMER, signal: cancelled.signal })
      .finally(() => (endedAt = Date.now()));
    await vi.advanceTimersByTimeAsync(60_000);
    const { content, isError = false } = await running;
    const [first] = content;
    return { text: first?.type === 'text' ? first.text : '', isError, ms: endedAt - startedAt };
  };

  it('answers at once when the order is already decided', async () => {
    const { text, ms } = await run();

    expect(JSON.parse(text)).toMatchObject({ status: 'CONFIRMED' });
    expect(ms).toBe(0);
    expect(shopflow.getOrder).not.toHaveBeenCalled();
  });

  it.each([OrderStatus.CONFIRMED, OrderStatus.FAILED, OrderStatus.CANCELLED])(
    'waits for the stock check and the payment, then returns %s',
    async (status) => {
      shopflow.placeOrder.mockResolvedValue(anOrder({ status: OrderStatus.PENDING }));
      shopflow.getOrder
        .mockResolvedValueOnce(anOrder({ status: OrderStatus.PENDING }))
        .mockResolvedValueOnce(anOrder({ status: OrderStatus.AWAITING_PAYMENT }))
        .mockResolvedValueOnce(anOrder({ status }));

      const { text, isError, ms } = await run();

      expect(JSON.parse(text)).toMatchObject({ id: ORDER_ID, status });
      expect(isError).toBe(false);
      expect(ms).toBe(1500);
      expect(shopflow.getOrder).toHaveBeenCalledTimes(3);
    },
  );

  it('returns the order as it is after 10 seconds', async () => {
    shopflow.placeOrder.mockResolvedValue(anOrder({ status: OrderStatus.PENDING }));
    shopflow.getOrder.mockResolvedValue(anOrder({ status: OrderStatus.AWAITING_PAYMENT }));

    const { text, isError, ms } = await run();

    expect(JSON.parse(text)).toMatchObject({ id: ORDER_ID, status: 'AWAITING_PAYMENT' });
    expect(isError).toBe(false);
    expect(ms).toBe(10_000);
  });

  it('still says the order was placed when looking at it fails', async () => {
    shopflow.placeOrder.mockResolvedValue(anOrder({ status: OrderStatus.PENDING }));
    shopflow.getOrder.mockRejectedValue(new ShopFlowUnavailableError('no answer'));

    const { text, isError } = await run();

    expect(isError).toBe(false);
    expect(JSON.parse(text)).toMatchObject({ id: ORDER_ID, status: 'PENDING' });
  });

  it('stops waiting when the AI app gives up', async () => {
    shopflow.placeOrder.mockResolvedValue(anOrder({ status: OrderStatus.PENDING }));
    shopflow.getOrder.mockImplementation(() => {
      cancelled.abort();
      return Promise.resolve(anOrder({ status: OrderStatus.PENDING }));
    });

    await run();

    expect(shopflow.getOrder).toHaveBeenCalledOnce();
  });

  it('sends an unanswered order once more with the same key, so it cannot become two', async () => {
    shopflow.placeOrder.mockRejectedValueOnce(NO_ANSWER);

    const { text } = await run();

    expect(JSON.parse(text)).toMatchObject({ id: ORDER_ID });
    expect(shopflow.placeOrder).toHaveBeenCalledTimes(2);
    const [first, second] = shopflow.placeOrder.mock.calls;
    expect(second).toEqual(first);
  });

  it('gives up after the second try, and says to look before ordering again', async () => {
    shopflow.placeOrder.mockRejectedValue(NO_ANSWER);

    const { text, isError } = await run();

    expect(shopflow.placeOrder).toHaveBeenCalledTimes(2);
    expect(isError).toBe(true);
    expect(text).toBe(
      'ShopFlow did not answer. It may still have gone through, so do not simply try again. Look for the order with list_my_orders before you place it again.',
    );
  });

  it('does not send a refused order again', async () => {
    shopflow.placeOrder.mockRejectedValue(
      new ShopFlowRefusedError({ status: 422, code: 'INVALID_COUPON', message: 'No such coupon' }),
    );

    const { text } = await run();

    expect(shopflow.placeOrder).toHaveBeenCalledOnce();
    expect(text).toContain('No such coupon (INVALID_COUPON)');
  });

  it('uses a new key for each call, so two calls are two orders', async () => {
    await run();
    await run();

    const keys = shopflow.placeOrder.mock.calls.map(([, key]) => key);
    expect(new Set(keys).size).toBe(2);
  });
});
