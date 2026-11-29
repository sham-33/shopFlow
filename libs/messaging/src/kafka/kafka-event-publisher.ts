import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Producer } from 'kafkajs';
import { KAFKA_PROTOCOL_ERROR, PRODUCER_ACKS_ALL } from '../constants.js';
import {
  type EventPublisher,
  MessageRejectedError,
  type OutgoingMessage,
} from './event-publisher.js';

/** The part of a kafkajs Producer that the publisher uses. */
export type KafkaProducer = Pick<Producer, 'connect' | 'disconnect' | 'sendBatch'>;

export const KAFKA_PRODUCER = Symbol('KAFKA_PRODUCER');

/**
 * Publishes to Kafka with an idempotent producer and `acks: all` (docs/plan.md,
 * section 4.4): Kafka drops duplicates caused by network retries, and a send
 * succeeds only when all replicas have the messages.
 */
@Injectable()
export class KafkaEventPublisher implements EventPublisher, OnModuleInit, OnModuleDestroy {
  constructor(private readonly producer: KafkaProducer) {}

  public async onModuleInit(): Promise<void> {
    await this.producer.connect();
  }

  public async onModuleDestroy(): Promise<void> {
    await this.producer.disconnect();
  }

  public async publish(messages: readonly OutgoingMessage[]): Promise<void> {
    if (messages.length === 0) {
      return;
    }
    // One request for the whole batch. Map keeps topics in the order they first appear.
    const byTopic = new Map<
      string,
      { key: string; value: string; headers: Record<string, string> }[]
    >();
    for (const { topic, key, value, headers } of messages) {
      const group = byTopic.get(topic) ?? [];
      group.push({ key, value, headers: { ...headers } });
      byTopic.set(topic, group);
    }
    try {
      await this.producer.sendBatch({
        acks: PRODUCER_ACKS_ALL,
        topicMessages: [...byTopic].map(([topic, topicMessages]) => ({
          topic,
          messages: topicMessages,
        })),
      });
    } catch (error) {
      const refusal = finalRefusal(error);
      throw refusal ? new MessageRejectedError(refusal.message, { cause: error }) : error;
    }
  }
}

/**
 * The broker's answer when it refused for good: a protocol error that Kafka
 * marks as not retriable, such as MESSAGE_TOO_LARGE. Connection errors and
 * retriable answers (UNKNOWN_TOPIC_OR_PARTITION, NOT_ENOUGH_REPLICAS) give
 * undefined: those can pass later. kafkajs keeps the original in `cause`.
 *
 * Matched by name, not instanceof: kafkajs re-exports its error classes with
 * an object spread, which Node cannot see from an ES module, so in the built
 * app `KafkaJSProtocolError` imports as undefined.
 */
function finalRefusal(error: unknown): Error | undefined {
  for (let current = error; current instanceof Error; current = current.cause) {
    if (
      current.name === KAFKA_PROTOCOL_ERROR &&
      (current as { retriable?: unknown }).retriable === false
    ) {
      return current;
    }
  }
  return undefined;
}
