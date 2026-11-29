import {
  KafkaJSConnectionError,
  KafkaJSNumberOfRetriesExceeded,
  KafkaJSProtocolError,
} from 'kafkajs';
import { MessageRejectedError, type OutgoingMessage } from '../../src/kafka/event-publisher.js';
import { KafkaEventPublisher, type KafkaProducer } from '../../src/kafka/kafka-event-publisher.js';

const message = (topic: string, key: string): OutgoingMessage => ({
  topic,
  key,
  value: `{"k":"${key}"}`,
  headers: { 'x-event-type': 'OrderConfirmed' },
});

describe('KafkaEventPublisher', () => {
  let producer: { [K in keyof KafkaProducer]: ReturnType<typeof vi.fn<KafkaProducer[K]>> };
  let publisher: KafkaEventPublisher;

  beforeEach(() => {
    producer = {
      connect: vi.fn<KafkaProducer['connect']>().mockResolvedValue(undefined),
      disconnect: vi.fn<KafkaProducer['disconnect']>().mockResolvedValue(undefined),
      sendBatch: vi.fn<KafkaProducer['sendBatch']>().mockResolvedValue([]),
    };
    publisher = new KafkaEventPublisher(producer);
  });

  it('connects when the app starts and disconnects when it stops', async () => {
    await publisher.onModuleInit();
    await publisher.onModuleDestroy();

    expect(producer.connect).toHaveBeenCalledOnce();
    expect(producer.disconnect).toHaveBeenCalledOnce();
  });

  it('sends nothing for an empty list', async () => {
    await publisher.publish([]);

    expect(producer.sendBatch).not.toHaveBeenCalled();
  });

  it('waits for every replica to have the messages (acks: all)', async () => {
    await publisher.publish([message('orders.events', 'o1')]);

    expect(producer.sendBatch).toHaveBeenCalledWith(expect.objectContaining({ acks: -1 }));
  });

  it('sends everything in one batch, grouped by topic, keeping the order within each key', async () => {
    await publisher.publish([
      message('orders.events', 'o1'),
      message('products.events', 'p1'),
      message('orders.events', 'o2'),
    ]);

    expect(producer.sendBatch).toHaveBeenCalledOnce();
    expect(producer.sendBatch).toHaveBeenCalledWith({
      acks: -1,
      topicMessages: [
        {
          topic: 'orders.events',
          messages: [
            { key: 'o1', value: '{"k":"o1"}', headers: { 'x-event-type': 'OrderConfirmed' } },
            { key: 'o2', value: '{"k":"o2"}', headers: { 'x-event-type': 'OrderConfirmed' } },
          ],
        },
        {
          topic: 'products.events',
          messages: [
            { key: 'p1', value: '{"k":"p1"}', headers: { 'x-event-type': 'OrderConfirmed' } },
          ],
        },
      ],
    });
  });

  it('passes on a send error, so the relay keeps the events', async () => {
    const failure = new Error('The broker is not available');
    producer.sendBatch.mockRejectedValue(failure);

    await expect(publisher.publish([message('orders.events', 'o1')])).rejects.toBe(failure);
  });

  describe('when Kafka refuses', () => {
    /** A broker answer, as kafkajs builds it from the protocol error code. */
    const brokerSays = (type: string, retriable: boolean): KafkaJSProtocolError =>
      new KafkaJSProtocolError({
        message: `${type} from the broker`,
        type,
        code: 1,
        retriable,
      } as unknown as Error);

    it('reports a refusal it will never take back, such as MESSAGE_TOO_LARGE, as MessageRejectedError', async () => {
      const refusal = brokerSays('MESSAGE_TOO_LARGE', false);
      producer.sendBatch.mockRejectedValue(refusal);

      const sent = publisher.publish([message('orders.events', 'o1')]);

      await expect(sent).rejects.toBeInstanceOf(MessageRejectedError);
      await expect(sent).rejects.toMatchObject({
        message: 'Kafka refused the messages: MESSAGE_TOO_LARGE from the broker',
        cause: refusal,
      });
    });

    it.each([
      [
        'Kafka is down',
        new KafkaJSNumberOfRetriesExceeded(new KafkaJSConnectionError('Connection error'), {
          retryCount: 5,
          retryTime: 100,
        }),
      ],
      [
        'the topic does not exist yet',
        new KafkaJSNumberOfRetriesExceeded(brokerSays('UNKNOWN_TOPIC_OR_PARTITION', true), {
          retryCount: 5,
          retryTime: 100,
        }),
      ],
      ['the broker is busy', brokerSays('NOT_ENOUGH_REPLICAS', true)],
    ])(
      'passes the error on unchanged when %s, because sending again may work',
      async (_case, error) => {
        producer.sendBatch.mockRejectedValue(error);

        await expect(publisher.publish([message('orders.events', 'o1')])).rejects.toBe(error);
      },
    );
  });
});
