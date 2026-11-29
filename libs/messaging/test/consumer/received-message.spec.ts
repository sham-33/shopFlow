import type { KafkaMessage } from 'kafkajs';
import { toReceivedMessage } from '../../src/consumer/received-message.js';

describe('toReceivedMessage', () => {
  const kafkaMessage = (
    headers: Record<string, Buffer | string | (Buffer | string)[] | undefined>,
  ) => ({
    key: Buffer.from('order-1'),
    value: Buffer.from('{}'),
    offset: '7',
    timestamp: '0',
    attributes: 0,
    headers,
  });

  it('keeps the topic, partition, key and value, and turns the headers into text', () => {
    expect(
      toReceivedMessage(
        'orders.events',
        2,
        kafkaMessage({ 'x-attempt': Buffer.from('2'), 'x-error': 'boom' }),
      ),
    ).toEqual({
      topic: 'orders.events',
      partition: 2,
      key: Buffer.from('order-1'),
      value: Buffer.from('{}'),
      headers: { 'x-attempt': '2', 'x-error': 'boom' },
    });
  });

  it('takes the first value of a header sent more than once, and drops empty ones', () => {
    const received = toReceivedMessage(
      'orders.events',
      0,
      kafkaMessage({
        'x-attempt': [Buffer.from('1'), Buffer.from('2')],
        'x-none': undefined,
        'x-empty': [],
      }),
    );

    expect(received.headers).toEqual({ 'x-attempt': '1' });
  });

  it('reads a message without headers', () => {
    expect(
      toReceivedMessage('orders.events', 0, {
        ...kafkaMessage({}),
        headers: undefined,
      } as unknown as KafkaMessage).headers,
    ).toEqual({});
  });
});
