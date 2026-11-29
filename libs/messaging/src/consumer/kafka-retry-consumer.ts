import { Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { FAILURE_HEADERS, RETRY_HEARTBEAT_INTERVAL_MS } from '../constants.js';
import type { KafkaConsumer } from './kafka-event-consumer.js';
import type { MessageProcessor, ReceivedMessage } from './message-processor.js';
import { toReceivedMessage } from './received-message.js';

export const KAFKA_RETRY_CONSUMER = Symbol('KAFKA_RETRY_CONSUMER');

const sleepFor = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Reads this service's retry topic and processes each message once it is due
 * (x-retry-at). It has a consumer group of its own, so a retry that waits
 * holds up only its partition of the retry topic, never the business topics.
 *
 * While it waits it sends heartbeats, so Kafka does not take the partition
 * away. A message is committed only after it is processed: one whose wait is
 * cut short by a shutdown is read again on the next start.
 */
@Injectable()
export class KafkaRetryConsumer implements OnApplicationBootstrap, OnModuleDestroy {
  private connected = false;
  private stopping = false;

  constructor(
    private readonly consumer: KafkaConsumer,
    private readonly topic: string,
    private readonly processor: MessageProcessor,
    private readonly sleep: (ms: number) => Promise<void> = sleepFor,
    private readonly now: () => number = Date.now,
  ) {}

  public async onApplicationBootstrap(): Promise<void> {
    await this.consumer.connect();
    this.connected = true;
    await this.consumer.subscribe({ topic: this.topic, fromBeginning: true });
    await this.consumer.run({
      eachMessage: async (payload) => {
        const received = toReceivedMessage(payload.topic, payload.partition, payload.message);
        await this.waitUntilDue(received, () => payload.heartbeat());
        await this.processor.process(received);
      },
    });
  }

  public async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    if (this.connected) {
      await this.consumer.disconnect();
    }
  }

  private async waitUntilDue(
    message: ReceivedMessage,
    heartbeat: () => Promise<void>,
  ): Promise<void> {
    // No due time (or a broken one) means now.
    const due = Number(message.headers[FAILURE_HEADERS.RETRY_AT]);
    for (let left = due - this.now(); left > 0; left = due - this.now()) {
      if (this.stopping) {
        // Throwing leaves the offset uncommitted.
        throw new Error('Stopping: this retry will be read again');
      }
      await this.sleep(Math.min(left, RETRY_HEARTBEAT_INTERVAL_MS));
      await heartbeat();
    }
  }
}
