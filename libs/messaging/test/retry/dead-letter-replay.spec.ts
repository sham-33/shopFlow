import { ServiceName } from '@app/contracts';
import type { ReceivedMessage } from '../../src/consumer/message-processor.js';
import {
  parseReplayArgs,
  summariseDeadLetter,
  toReplayMessage,
} from '../../src/retry/dead-letter-replay.js';

const NOW = 1_795_000_000_000;

const deadLetter: ReceivedMessage = {
  topic: 'inventory-service.dlt',
  partition: 0,
  key: Buffer.from('order-1'),
  value: Buffer.from('{"eventId":"e-1"}'),
  headers: {
    'x-event-id': 'e-1',
    'x-event-type': 'OrderConfirmed',
    'x-correlation-id': 'c-91ab',
    'x-original-topic': 'orders.events',
    'x-original-partition': '2',
    'x-attempt': '3',
    'x-error': 'Stock has fewer than 2 reserved units',
  },
};

describe('summariseDeadLetter', () => {
  it('says what the message is, where it came from and why it failed', () => {
    expect(summariseDeadLetter(deadLetter, '17')).toEqual({
      position: '0:17',
      eventId: 'e-1',
      eventType: 'OrderConfirmed',
      originalTopic: 'orders.events',
      attempts: '3',
      error: 'Stock has fewer than 2 reserved units',
    });
  });

  it('marks what a message that broke the contract does not have', () => {
    expect(summariseDeadLetter({ ...deadLetter, headers: {} }, '3')).toEqual({
      position: '0:3',
      eventId: '?',
      eventType: '?',
      originalTopic: '?',
      attempts: '?',
      error: '?',
    });
  });
});

describe('toReplayMessage', () => {
  it("sends the message to the service's retry topic as a fresh attempt, due now", () => {
    expect(toReplayMessage(ServiceName.INVENTORY, deadLetter, NOW)).toEqual({
      topic: 'inventory-service.retry',
      key: 'order-1',
      value: '{"eventId":"e-1"}',
      headers: {
        'x-event-id': 'e-1',
        'x-event-type': 'OrderConfirmed',
        'x-correlation-id': 'c-91ab',
        'x-original-topic': 'orders.events',
        'x-original-partition': '2',
        'x-attempt': '0',
        'x-retry-at': String(NOW),
      },
    });
  });

  it('keeps an empty key and value as empty strings', () => {
    const replay = toReplayMessage(
      ServiceName.ORDER,
      { ...deadLetter, key: null, value: null },
      NOW,
    );

    expect(replay).toMatchObject({ topic: 'order-service.retry', key: '', value: '' });
  });
});

describe('parseReplayArgs', () => {
  it.each([
    [['inventory-service'], { service: ServiceName.INVENTORY, select: { kind: 'none' } }],
    [['payment-service', '--all'], { service: ServiceName.PAYMENT, select: { kind: 'all' } }],
    [
      ['order-service', '--event-id', 'e-1'],
      { service: ServiceName.ORDER, select: { kind: 'event', eventId: 'e-1' } },
    ],
  ])('reads %j', (args, expected) => {
    expect(parseReplayArgs(args)).toEqual(expected);
  });

  it.each([
    [[], 'Usage:'],
    [['shipping-service'], 'Unknown service "shipping-service"'],
    [['order-service', '--event-id'], '--event-id needs an event ID'],
    [['order-service', '--all', '--event-id', 'e-1'], 'Use --all or --event-id, not both'],
    [['order-service', '--everything'], 'Unknown option "--everything"'],
  ])('refuses %j', (args, message) => {
    expect(() => parseReplayArgs(args)).toThrow(message);
  });
});
