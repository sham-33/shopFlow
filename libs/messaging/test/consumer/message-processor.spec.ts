import { type CorrelationScope, getCorrelationId, runWithCorrelationId } from '@app/common';
import { Logger } from '@nestjs/common';
import { EventType, ServiceName } from '@app/contracts';
import { FAILURE_ERROR_MAX_LENGTH } from '../../src/constants.js';
import type { EventDispatcher } from '../../src/dispatcher/event-dispatcher.js';
import type { EventPublisher } from '../../src/kafka/event-publisher.js';
import { MessageProcessor, type ReceivedMessage } from '../../src/consumer/message-processor.js';
import { ExponentialBackoff } from '../../src/retry/backoff.js';
import { anEvent } from '../builders/outbox.builder.js';

const messageOf = (
  value: string | null,
  overrides: Partial<ReceivedMessage> = {},
): ReceivedMessage => ({
  topic: 'orders.events',
  partition: 2,
  key: Buffer.from('order-1'),
  value: value === null ? null : Buffer.from(value),
  headers: {},
  ...overrides,
});

/** Fixed clock: the time a failure is handled. */
const NOW = 1_795_000_000_000;

describe('MessageProcessor', () => {
  let dispatch: ReturnType<typeof vi.fn<EventDispatcher['dispatch']>>;
  let publish: ReturnType<typeof vi.fn<EventPublisher['publish']>>;
  let runInScope: ReturnType<typeof vi.fn<CorrelationScope['run']>>;
  let processor: MessageProcessor;

  /** The headers of the one message sent to the dead-letter topic. */
  const sentHeaders = (): Record<string, string> => publish.mock.calls[0]?.[0][0]?.headers ?? {};

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    dispatch = vi.fn<EventDispatcher['dispatch']>().mockResolvedValue(true);
    publish = vi.fn<EventPublisher['publish']>().mockResolvedValue(undefined);
    // Sets the correlation ID like the real scope; its log binding is tested in libs/common.
    runInScope = vi.fn<CorrelationScope['run']>((correlationId, work) =>
      runWithCorrelationId(correlationId, work),
    );
    processor = new MessageProcessor(
      ServiceName.INVENTORY,
      { dispatch } as unknown as EventDispatcher,
      { publish },
      { run: runInScope } as unknown as CorrelationScope,
      // 1 s, 5 s, 25 s
      new ExponentialBackoff(1000, 5, 30_000),
      () => NOW,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gives the parsed event to the dispatcher', async () => {
    const event = anEvent();

    await processor.process(messageOf(JSON.stringify(event)));

    expect(dispatch).toHaveBeenCalledExactlyOnceWith(event);
    expect(publish).not.toHaveBeenCalled();
  });

  it('runs the handler with the correlation ID of the event, so its logs and new events carry it', async () => {
    let seen: string | undefined;
    dispatch.mockImplementation(() => {
      seen = getCorrelationId();
      return Promise.resolve(true);
    });

    await processor.process(messageOf(JSON.stringify(anEvent(undefined, 'journey-7'))));

    expect(seen).toBe('journey-7');
    expect(getCorrelationId()).toBeUndefined();
  });

  it('runs the handler in a correlation scope, so every line it logs carries the journey', async () => {
    await processor.process(messageOf(JSON.stringify(anEvent(undefined, 'journey-7'))));

    expect(runInScope).toHaveBeenCalledExactlyOnceWith('journey-7', expect.any(Function));
  });

  it('opens no scope for a message that breaks the contract: it has no journey to trust', async () => {
    await processor.process(messageOf('not json'));

    expect(runInScope).not.toHaveBeenCalled();
  });

  it('logs each event it handles, with the journey it belongs to, inside the correlation context', async () => {
    const event = anEvent(undefined, 'journey-7');
    let correlationWhenLogged: string | undefined;
    vi.mocked(Logger.prototype.log).mockImplementation(() => {
      correlationWhenLogged = getCorrelationId();
    });

    await processor.process(messageOf(JSON.stringify(event)));

    expect(Logger.prototype.log).toHaveBeenCalledWith(`Handled OrderConfirmed ${event.eventId}`);
    expect(correlationWhenLogged).toBe('journey-7');
  });

  it('accepts an event that nobody here handles', async () => {
    dispatch.mockResolvedValue(false);

    await expect(processor.process(messageOf(JSON.stringify(anEvent())))).resolves.toBeUndefined();
    expect(Logger.prototype.log).not.toHaveBeenCalled();
    expect(Logger.prototype.debug).toHaveBeenCalledWith(
      expect.stringContaining('Ignored OrderConfirmed'),
    );
  });

  describe('when the handler fails', () => {
    const event = anEvent();
    const eventHeaders = {
      'x-event-id': event.eventId,
      'x-event-type': 'OrderConfirmed',
      'x-correlation-id': 'c-91ab',
    };
    /** A copy of the message in the retry topic, at retry number `attempt`. */
    const retried = (attempt: number): ReceivedMessage =>
      messageOf(JSON.stringify(event), {
        topic: 'inventory-service.retry',
        partition: 0,
        headers: {
          ...eventHeaders,
          'x-original-topic': 'orders.events',
          'x-original-partition': '2',
          'x-attempt': String(attempt),
          'x-error': 'lock conflict',
          'x-retry-at': String(NOW - 1),
        },
      });

    beforeEach(() => {
      dispatch.mockRejectedValue(new Error('lock conflict'));
    });

    it('sends it to the retry topic for a first retry in 1 s, and carries on', async () => {
      await expect(
        processor.process(messageOf(JSON.stringify(event), { headers: eventHeaders })),
      ).resolves.toBeUndefined();

      expect(publish).toHaveBeenCalledExactlyOnceWith([
        {
          topic: 'inventory-service.retry',
          key: 'order-1',
          value: JSON.stringify(event),
          headers: {
            ...eventHeaders,
            'x-original-topic': 'orders.events',
            'x-original-partition': '2',
            'x-attempt': '1',
            'x-error': 'lock conflict',
            'x-retry-at': String(NOW + 1000),
          },
        },
      ]);
      expect(Logger.prototype.warn).toHaveBeenCalledWith(
        expect.stringContaining('retry 1 of 3 in 1000 ms'),
      );
    });

    it.each([
      [1, 2, 5000],
      [2, 3, 25_000],
    ])(
      'sends retry %s that fails back as retry %s, %s ms later, keeping where it came from',
      async (attempt, next, delay) => {
        await processor.process(retried(attempt));

        expect(sentHeaders()).toMatchObject({
          'x-original-topic': 'orders.events',
          'x-original-partition': '2',
          'x-attempt': String(next),
          'x-retry-at': String(NOW + delay),
        });
        expect(publish.mock.calls[0]?.[0][0]?.topic).toBe('inventory-service.retry');
      },
    );

    it('moves it to the dead-letter topic when the third retry fails too', async () => {
      await expect(processor.process(retried(3))).resolves.toBeUndefined();

      expect(publish).toHaveBeenCalledExactlyOnceWith([
        {
          topic: 'inventory-service.dlt',
          key: 'order-1',
          value: JSON.stringify(event),
          headers: {
            ...eventHeaders,
            'x-original-topic': 'orders.events',
            'x-original-partition': '2',
            'x-attempt': '3',
            'x-error': 'lock conflict',
          },
        },
      ]);
      expect(Logger.prototype.error).toHaveBeenCalledWith(
        expect.stringContaining(`Moved OrderConfirmed ${event.eventId} to inventory-service.dlt`),
      );
    });

    it('handles a due retry like any message, and sends nothing when it works', async () => {
      dispatch.mockResolvedValue(true);

      await processor.process(retried(2));

      expect(dispatch).toHaveBeenCalledExactlyOnceWith(event);
      expect(publish).not.toHaveBeenCalled();
    });

    it('records an error that is not an Error object as text', async () => {
      dispatch.mockRejectedValue('timeout');

      await processor.process(messageOf(JSON.stringify(event)));

      expect(sentHeaders()['x-error']).toBe('timeout');
    });

    it('passes the error on when the retry topic is unreachable, so the message is read again', async () => {
      const failure = new Error('broker down');
      publish.mockRejectedValue(failure);

      await expect(processor.process(messageOf(JSON.stringify(event)))).rejects.toBe(failure);
    });
  });

  describe('a message that can never be handled', () => {
    it.each([
      ['not JSON', 'oops'],
      ['an unknown event type', JSON.stringify({ ...anEvent(), eventType: 'OrderShipped' })],
      [
        'a payload that breaks its rules',
        JSON.stringify({ ...anEvent(), payload: { orderId: 1 } }),
      ],
    ])(
      'moves %s to the dead-letter topic of this service, and carries on',
      async (_case, value) => {
        await expect(processor.process(messageOf(value))).resolves.toBeUndefined();

        expect(dispatch).not.toHaveBeenCalled();
        expect(publish).toHaveBeenCalledOnce();
        expect(publish).toHaveBeenCalledWith([
          {
            topic: 'inventory-service.dlt',
            key: 'order-1',
            value,
            headers: {
              'x-original-topic': 'orders.events',
              'x-original-partition': '2',
              'x-attempt': '0',
              'x-error': expect.any(String) as string,
            },
          },
        ]);
      },
    );

    it('says what is wrong in the x-error header', async () => {
      await processor.process(
        messageOf(
          JSON.stringify({ ...anEvent(), eventType: EventType.ORDER_CONFIRMED, payload: {} }),
        ),
      );

      expect(sentHeaders()['x-error']).toBe(
        'The OrderConfirmed payload is invalid: payload.orderId',
      );
    });

    it('keeps the error header short', async () => {
      const manyBadItems = Array.from({ length: 100 }, () => ({ productId: 'x', quantity: 0 }));

      await processor.process(
        messageOf(
          JSON.stringify({
            ...anEvent(),
            eventType: 'OrderCreated',
            payload: { items: manyBadItems },
          }),
        ),
      );

      expect(sentHeaders()['x-error']).toHaveLength(FAILURE_ERROR_MAX_LENGTH);
    });

    it('keeps the topic it first came from when it breaks the contract on a retry', async () => {
      await processor.process(
        messageOf('oops', {
          topic: 'inventory-service.retry',
          headers: {
            'x-original-topic': 'orders.events',
            'x-original-partition': '1',
            'x-attempt': '2',
          },
        }),
      );

      expect(sentHeaders()).toMatchObject({
        'x-original-topic': 'orders.events',
        'x-original-partition': '1',
        'x-attempt': '2',
      });
    });

    it('sends a message without a value, keeping an empty string for it', async () => {
      await processor.process(messageOf(null, { key: null }));

      expect(publish).toHaveBeenCalledWith([expect.objectContaining({ key: '', value: '' })]);
    });

    it('passes on the error when even the dead-letter topic is unreachable, so nothing is lost', async () => {
      const failure = new Error('broker down');
      publish.mockRejectedValue(failure);

      await expect(processor.process(messageOf('oops'))).rejects.toBe(failure);
    });
  });
});
