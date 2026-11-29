import type { KafkaConsumer } from '../../src/consumer/kafka-event-consumer.js';
import { KafkaRetryConsumer } from '../../src/consumer/kafka-retry-consumer.js';
import type { MessageProcessor } from '../../src/consumer/message-processor.js';

const NOW = 1_795_000_000_000;

describe('KafkaRetryConsumer', () => {
  let consumer: { [K in keyof KafkaConsumer]: ReturnType<typeof vi.fn<KafkaConsumer[K]>> };
  let process: ReturnType<typeof vi.fn<MessageProcessor['process']>>;
  let clock: number;
  let sleeps: number[];
  let heartbeat: ReturnType<typeof vi.fn<() => Promise<void>>>;
  let retryConsumer: KafkaRetryConsumer;

  /** A message in the retry topic, due at `retryAt` (no header when undefined). */
  const deliver = async (retryAt: number | undefined): Promise<void> => {
    const eachMessage = consumer.run.mock.calls[0]?.[0]?.eachMessage;
    await eachMessage?.({
      topic: 'order-service.retry',
      partition: 1,
      message: {
        key: Buffer.from('order-1'),
        value: Buffer.from('{}'),
        offset: '3',
        timestamp: '0',
        attributes: 0,
        headers: retryAt === undefined ? {} : { 'x-retry-at': String(retryAt) },
      },
      heartbeat,
      pause: () => () => undefined,
    });
  };

  beforeEach(async () => {
    consumer = {
      connect: vi.fn<KafkaConsumer['connect']>().mockResolvedValue(undefined),
      subscribe: vi.fn<KafkaConsumer['subscribe']>().mockResolvedValue(undefined),
      run: vi.fn<KafkaConsumer['run']>().mockResolvedValue(undefined),
      disconnect: vi.fn<KafkaConsumer['disconnect']>().mockResolvedValue(undefined),
    };
    process = vi.fn<MessageProcessor['process']>().mockResolvedValue(undefined);
    clock = NOW;
    sleeps = [];
    heartbeat = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    // A clock that moves on only when the consumer sleeps.
    retryConsumer = new KafkaRetryConsumer(
      consumer,
      'order-service.retry',
      { process } as unknown as MessageProcessor,
      (ms) => {
        sleeps.push(ms);
        clock += ms;
        return Promise.resolve();
      },
      () => clock,
    );
    await retryConsumer.onApplicationBootstrap();
  });

  it("reads the service's retry topic from the start", () => {
    expect(consumer.connect).toHaveBeenCalledOnce();
    expect(consumer.subscribe).toHaveBeenCalledExactlyOnceWith({
      topic: 'order-service.retry',
      fromBeginning: true,
    });
  });

  it('processes a retry that is already due straight away', async () => {
    await deliver(NOW - 1);

    expect(sleeps).toEqual([]);
    expect(process).toHaveBeenCalledWith(
      expect.objectContaining({
        topic: 'order-service.retry',
        headers: { 'x-retry-at': String(NOW - 1) },
      }),
    );
  });

  it('waits until the retry is due, telling Kafka it is alive every 3 s, then processes it', async () => {
    let processedAt = 0;
    process.mockImplementation(() => {
      processedAt = clock;
      return Promise.resolve();
    });

    await deliver(NOW + 7000);

    expect(sleeps).toEqual([3000, 3000, 1000]);
    expect(heartbeat).toHaveBeenCalledTimes(3);
    expect(processedAt).toBe(NOW + 7000);
  });

  it('processes a message without a due time straight away', async () => {
    await deliver(undefined);

    expect(sleeps).toEqual([]);
    expect(process).toHaveBeenCalledOnce();
  });

  it('stops waiting when the app stops, without processing, so the retry is read again', async () => {
    const sleep = vi.fn((ms: number) => {
      clock += ms;
      return Promise.resolve();
    });
    retryConsumer = new KafkaRetryConsumer(
      consumer,
      'order-service.retry',
      { process } as unknown as MessageProcessor,
      sleep,
      () => clock,
    );
    await retryConsumer.onApplicationBootstrap();
    await retryConsumer.onModuleDestroy();
    const eachMessage = consumer.run.mock.calls[1]?.[0]?.eachMessage;

    await expect(
      eachMessage?.({
        topic: 'order-service.retry',
        partition: 1,
        message: {
          key: null,
          value: null,
          offset: '3',
          timestamp: '0',
          attributes: 0,
          headers: { 'x-retry-at': String(NOW + 60_000) },
        },
        heartbeat,
        pause: () => () => undefined,
      }),
    ).rejects.toThrow('Stopping: this retry will be read again');
    expect(process).not.toHaveBeenCalled();
  });

  it('disconnects when the app stops', async () => {
    await retryConsumer.onModuleDestroy();

    expect(consumer.disconnect).toHaveBeenCalledOnce();
  });
});
