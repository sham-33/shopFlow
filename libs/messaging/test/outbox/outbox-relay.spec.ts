import { Logger } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import {
  OUTBOX_BATCH_SIZE,
  OUTBOX_PARK_REASON_MAX_LENGTH,
  OUTBOX_RETENTION_MS,
} from '../../src/constants.js';
import {
  type EventPublisher,
  MessageRejectedError,
  type OutgoingMessage,
} from '../../src/kafka/event-publisher.js';
import type { OutboxRepository } from '../../src/outbox/outbox.repository.js';
import { OutboxRelay } from '../../src/outbox/outbox-relay.js';
import { aManager, anEvent, anOutboxRow } from '../builders/outbox.builder.js';

describe('OutboxRelay', () => {
  const manager = aManager();
  let outbox: { [K in keyof OutboxRepository]: ReturnType<typeof vi.fn<OutboxRepository[K]>> };
  let publish: ReturnType<typeof vi.fn<EventPublisher['publish']>>;
  let transaction: ReturnType<typeof vi.fn>;
  let relay: OutboxRelay;

  beforeEach(() => {
    outbox = {
      add: vi.fn(),
      claimUnpublished: vi.fn<OutboxRepository['claimUnpublished']>().mockResolvedValue([]),
      markPublished: vi.fn(),
      recordFailedAttempt: vi.fn(),
      park: vi.fn<OutboxRepository['park']>().mockResolvedValue(undefined),
      deletePublishedBefore: vi
        .fn<OutboxRepository['deletePublishedBefore']>()
        .mockResolvedValue(0),
    };
    publish = vi.fn<EventPublisher['publish']>().mockResolvedValue(undefined);
    // Like DataSource.transaction: runs the callback with a manager, and passes on what it returns or throws.
    transaction = vi.fn((work: (m: EntityManager) => Promise<unknown>) => work(manager));
    relay = new OutboxRelay(outbox, { publish }, { transaction } as unknown as DataSource);
  });

  describe('relayBatch', () => {
    it('does nothing when no event is waiting', async () => {
      expect(await relay.relayBatch()).toBe(0);

      expect(publish).not.toHaveBeenCalled();
      expect(outbox.markPublished).not.toHaveBeenCalled();
    });

    it('claims up to one batch inside a transaction', async () => {
      await relay.relayBatch();

      expect(outbox.claimUnpublished).toHaveBeenCalledWith(OUTBOX_BATCH_SIZE, manager);
    });

    it('publishes the claimed events in order, as Kafka messages keyed by the order', async () => {
      const first = anEvent('7d1e5c2a-4b3f-4e8a-9c1d-2f3a4b5c6d7e', 'c-1');
      const second = anEvent('8e2f6d3b-5c40-4f9b-8d2e-3a4b5c6d7e8f', 'c-2');
      outbox.claimUnpublished.mockResolvedValue([anOutboxRow(first), anOutboxRow(second)]);

      await relay.relayBatch();

      expect(publish).toHaveBeenCalledOnce();
      expect(publish).toHaveBeenCalledWith([
        {
          topic: 'orders.events',
          key: first.aggregateId,
          value: JSON.stringify(first),
          headers: {
            'x-event-id': first.eventId,
            'x-event-type': 'OrderConfirmed',
            'x-correlation-id': 'c-1',
          },
        },
        {
          topic: 'orders.events',
          key: second.aggregateId,
          value: JSON.stringify(second),
          headers: {
            'x-event-id': second.eventId,
            'x-event-type': 'OrderConfirmed',
            'x-correlation-id': 'c-2',
          },
        },
      ]);
    });

    it('marks the events published in the same transaction, after Kafka has them, and returns how many', async () => {
      const rows = [
        anOutboxRow(anEvent()),
        anOutboxRow(anEvent('8e2f6d3b-5c40-4f9b-8d2e-3a4b5c6d7e8f')),
      ];
      outbox.claimUnpublished.mockResolvedValue(rows);
      const calls: string[] = [];
      publish.mockImplementation(() => {
        calls.push('publish');
        return Promise.resolve();
      });
      outbox.markPublished.mockImplementation(() => {
        calls.push('markPublished');
        return Promise.resolve();
      });

      expect(await relay.relayBatch()).toBe(2);

      expect(calls).toEqual(['publish', 'markPublished']);
      expect(outbox.markPublished).toHaveBeenCalledWith(
        rows.map(({ id }) => id),
        manager,
      );
    });

    describe('when Kafka refuses the messages', () => {
      const kafkaDown = new Error('broker not available');

      beforeEach(() => {
        outbox.claimUnpublished.mockResolvedValue([anOutboxRow(anEvent())]);
        publish.mockRejectedValue(kafkaDown);
      });

      it('leaves the events unpublished and passes the error on', async () => {
        await expect(relay.relayBatch()).rejects.toBe(kafkaDown);

        expect(outbox.markPublished).not.toHaveBeenCalled();
      });

      it('parks nothing: once Kafka is back, the events go out in order', async () => {
        await expect(relay.relayBatch()).rejects.toBe(kafkaDown);

        expect(outbox.park).not.toHaveBeenCalled();
      });

      it('counts one more failed attempt for each event, outside the rolled-back transaction', async () => {
        const row = anOutboxRow(anEvent());
        outbox.claimUnpublished.mockResolvedValue([row]);

        await expect(relay.relayBatch()).rejects.toBe(kafkaDown);

        expect(outbox.recordFailedAttempt).toHaveBeenCalledWith([row.id]);
        expect(transaction).toHaveBeenCalledTimes(1);
      });

      it('still reports the Kafka error when the attempt cannot be counted', async () => {
        outbox.recordFailedAttempt.mockRejectedValue(new Error('database down too'));

        await expect(relay.relayBatch()).rejects.toBe(kafkaDown);
      });
    });

    describe('when Kafka refuses one event for good', () => {
      const first = anOutboxRow(anEvent('7d1e5c2a-4b3f-4e8a-9c1d-2f3a4b5c6d7e'));
      const tooLarge = anOutboxRow(anEvent('8e2f6d3b-5c40-4f9b-8d2e-3a4b5c6d7e8f'));
      const third = anOutboxRow(anEvent('9f307e4c-6d51-4fac-9e3f-4b5c6d7e8f90'));
      const refusal = (): MessageRejectedError =>
        new MessageRejectedError(
          'The request included a message larger than the max message size',
          {
            cause: new Error('MESSAGE_TOO_LARGE'),
          },
        );
      /** The event IDs of each publish call, in order. */
      const sends = (): string[][] =>
        publish.mock.calls.map(([messages]) =>
          messages.map((m: OutgoingMessage) => m.headers['x-event-id'] ?? ''),
        );

      beforeEach(() => {
        vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        outbox.claimUnpublished.mockResolvedValue([first, tooLarge, third]);
        // The batch is refused as a whole; alone, only the large event is.
        publish.mockImplementation((messages) =>
          messages.some((m) => m.headers['x-event-id'] === tooLarge.id)
            ? Promise.reject(refusal())
            : Promise.resolve(),
        );
      });

      afterEach(() => {
        vi.restoreAllMocks();
      });

      it('sends the batch again one event at a time, in order, to find the refused one', async () => {
        await relay.relayBatch();

        expect(sends()).toEqual([
          [first.id, tooLarge.id, third.id],
          [first.id],
          [tooLarge.id],
          [third.id],
        ]);
      });

      it("parks the refused event with Kafka's reason, and marks the others published", async () => {
        expect(await relay.relayBatch()).toBe(2);

        expect(outbox.park).toHaveBeenCalledExactlyOnceWith(
          tooLarge.id,
          'Kafka refused the messages: The request included a message larger than the max message size',
          manager,
        );
        expect(outbox.markPublished).toHaveBeenCalledExactlyOnceWith([first.id, third.id], manager);
        expect(outbox.recordFailedAttempt).not.toHaveBeenCalled();
      });

      it('logs the parked event as an error, so someone looks at it', async () => {
        await relay.relayBatch();

        expect(Logger.prototype.error).toHaveBeenCalledWith(
          expect.stringContaining(
            `Parked outbox event ${tooLarge.id} (OrderConfirmed to orders.events)`,
          ),
        );
      });

      it('keeps the stored reason within its column', async () => {
        outbox.claimUnpublished.mockResolvedValue([tooLarge]);
        publish.mockRejectedValue(
          new MessageRejectedError('x'.repeat(1000), { cause: new Error('MESSAGE_TOO_LARGE') }),
        );

        await relay.relayBatch();

        expect(outbox.park.mock.calls[0]?.[1]).toHaveLength(OUTBOX_PARK_REASON_MAX_LENGTH);
      });

      it('stops and passes on an error that may pass, such as Kafka going down half way', async () => {
        const kafkaDown = new Error('broker not available');
        publish
          .mockRejectedValueOnce(refusal())
          .mockResolvedValueOnce(undefined)
          .mockRejectedValueOnce(kafkaDown);

        await expect(relay.relayBatch()).rejects.toBe(kafkaDown);

        // The transaction rolls back: the event already sent goes again later,
        // which consumers skip as a duplicate.
        expect(outbox.park).not.toHaveBeenCalled();
        expect(outbox.markPublished).not.toHaveBeenCalled();
        expect(outbox.recordFailedAttempt).toHaveBeenCalledWith([first.id, tooLarge.id, third.id]);
      });
    });

    it('passes on a database error from claiming, without counting attempts', async () => {
      const failure = new Error('connection lost');
      outbox.claimUnpublished.mockRejectedValue(failure);

      await expect(relay.relayBatch()).rejects.toBe(failure);

      expect(outbox.recordFailedAttempt).not.toHaveBeenCalled();
    });
  });

  describe('cleanup', () => {
    it('deletes events published more than 7 days ago', async () => {
      const now = new Date('2026-11-26T10:00:00.000Z');
      outbox.deletePublishedBefore.mockResolvedValue(42);

      expect(await relay.cleanup(now)).toBe(42);

      expect(outbox.deletePublishedBefore).toHaveBeenCalledWith(
        new Date(now.getTime() - OUTBOX_RETENTION_MS),
      );
      expect(OUTBOX_RETENTION_MS).toBe(7 * 24 * 60 * 60 * 1000);
    });
  });
});
