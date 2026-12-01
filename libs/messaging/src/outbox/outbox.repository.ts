import type { AnyEvent } from '@app/contracts';
import type { EntityManager } from 'typeorm';
import type { OutboxEvent } from './outbox-event.entity.js';

/** What to store for a new event. */
export interface NewOutboxEvent {
  readonly id: string;
  readonly topic: string;
  readonly messageKey: string;
  readonly eventType: string;
  readonly payload: AnyEvent;
}

export interface OutboxRepository {
  /**
   * Stores the events with one INSERT, in the given order. Pass the manager of
   * the business transaction, so they are saved with the change.
   */
  add(events: readonly NewOutboxEvent[], manager?: EntityManager): Promise<void>;

  /**
   * The oldest unpublished events that are not parked, up to `limit`, locked
   * until the transaction ends. Events another transaction has locked are
   * skipped, so two copies of a service never send the same event.
   */
  claimUnpublished(limit: number, manager: EntityManager): Promise<OutboxEvent[]>;

  markPublished(ids: readonly string[], manager: EntityManager): Promise<void>;

  /** Adds 1 to `attempts`. Runs outside the failed transaction, so it is kept. */
  recordFailedAttempt(ids: readonly string[]): Promise<void>;

  /** Sets the event aside with Kafka's reason, so the relay sends the ones behind it. */
  park(id: string, reason: string, manager: EntityManager): Promise<void>;

  /** Deletes events published before `cutoff` and returns how many. */
  deletePublishedBefore(cutoff: Date): Promise<number>;
}

export const OUTBOX_REPOSITORY = Symbol('OUTBOX_REPOSITORY');
