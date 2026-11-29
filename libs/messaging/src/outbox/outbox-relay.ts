import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  MESSAGE_HEADERS,
  OUTBOX_BATCH_SIZE,
  OUTBOX_PARK_REASON_MAX_LENGTH,
  OUTBOX_RETENTION_MS,
} from '../constants.js';
import {
  EVENT_PUBLISHER,
  type EventPublisher,
  MessageRejectedError,
  type OutgoingMessage,
} from '../kafka/event-publisher.js';
import type { EntityManager } from 'typeorm';
import type { OutboxEvent } from './outbox-event.entity.js';
import { OUTBOX_REPOSITORY, type OutboxRepository } from './outbox.repository.js';

/**
 * Sends outbox events to Kafka. It may send an event twice, if the service
 * crashes after Kafka has it but before the row is marked published. That is
 * fine: consumers skip duplicates (IdempotentConsumer).
 *
 * When Kafka is down, events wait and go out in order once it is back. When
 * Kafka refuses an event for good (MessageRejectedError), that one event is
 * parked, so it cannot hold up every event behind it.
 */
@Injectable()
export class OutboxRelay {
  private readonly logger = new Logger(OutboxRelay.name);

  constructor(
    @Inject(OUTBOX_REPOSITORY) private readonly outbox: OutboxRepository,
    @Inject(EVENT_PUBLISHER) private readonly publisher: EventPublisher,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  /**
   * Sends one batch and returns how many events it sent. The batch is claimed,
   * sent and marked in one transaction: if Kafka refuses, the rows stay
   * unpublished for the next run and this throws.
   */
  public async relayBatch(): Promise<number> {
    let claimedIds: string[] = [];
    try {
      return await this.dataSource.transaction(async (manager) => {
        const events = await this.outbox.claimUnpublished(OUTBOX_BATCH_SIZE, manager);
        if (events.length === 0) {
          return 0;
        }
        claimedIds = events.map(({ id }) => id);
        try {
          await this.publisher.publish(events.map(toMessage));
        } catch (error) {
          if (!(error instanceof MessageRejectedError)) {
            throw error;
          }
          return this.relayOneByOne(events, manager);
        }
        await this.outbox.markPublished(claimedIds, manager);
        return events.length;
      });
    } catch (error) {
      await this.countFailedAttempt(claimedIds);
      throw error;
    }
  }

  /**
   * Kafka refused the batch as a whole, which does not say which event it
   * will not take. Sends them again one at a time, in order, parking each one
   * it refuses. Any other error rolls everything back, and the events already
   * sent go again later.
   */
  private async relayOneByOne(events: OutboxEvent[], manager: EntityManager): Promise<number> {
    const sentIds: string[] = [];
    for (const event of events) {
      try {
        await this.publisher.publish([toMessage(event)]);
        sentIds.push(event.id);
      } catch (error) {
        if (!(error instanceof MessageRejectedError)) {
          throw error;
        }
        await this.outbox.park(
          event.id,
          error.message.slice(0, OUTBOX_PARK_REASON_MAX_LENGTH),
          manager,
        );
        this.logger.error(
          `Parked outbox event ${event.id} (${event.eventType} to ${event.topic}): ${error.message}`,
        );
      }
    }
    if (sentIds.length > 0) {
      await this.outbox.markPublished(sentIds, manager);
    }
    return sentIds.length;
  }

  /** Deletes events published more than the retention time ago. Returns how many. */
  public async cleanup(now: Date = new Date()): Promise<number> {
    return this.outbox.deletePublishedBefore(new Date(now.getTime() - OUTBOX_RETENTION_MS));
  }

  /** Counting is best effort: it must never hide the error that caused it. */
  private async countFailedAttempt(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    try {
      await this.outbox.recordFailedAttempt(ids);
    } catch {
      // The relay's caller logs the original error; the next run counts again.
    }
  }
}

function toMessage(event: OutboxEvent): OutgoingMessage {
  const { eventId, eventType, correlationId } = event.payload;
  return {
    topic: event.topic,
    key: event.messageKey,
    value: JSON.stringify(event.payload),
    headers: {
      [MESSAGE_HEADERS.EVENT_ID]: eventId,
      [MESSAGE_HEADERS.EVENT_TYPE]: eventType,
      [MESSAGE_HEADERS.CORRELATION_ID]: correlationId,
    },
  };
}
