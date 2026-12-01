import type { OutboxRepository } from '../../src/outbox/outbox.repository.js';
import { OutboxService } from '../../src/outbox/outbox.service.js';
import { aManager, anEvent } from '../builders/outbox.builder.js';

describe('OutboxService', () => {
  const manager = aManager();
  let add: ReturnType<typeof vi.fn<OutboxRepository['add']>>;
  let service: OutboxService;

  /** The row stored for an event. */
  const rowOf = (event: ReturnType<typeof anEvent>) => ({
    id: event.eventId,
    topic: 'orders.events',
    messageKey: event.aggregateId,
    eventType: 'OrderConfirmed',
    payload: event,
  });

  beforeEach(() => {
    add = vi.fn<OutboxRepository['add']>().mockResolvedValue(undefined);
    service = new OutboxService({ add } as unknown as OutboxRepository);
  });

  it('stores the event with the topic and key from its definition, in the caller’s transaction', async () => {
    const event = anEvent();

    await service.add(manager, event);

    expect(add).toHaveBeenCalledExactlyOnceWith([rowOf(event)], manager);
  });

  it('stores many events with one write, in the order given', async () => {
    const events = [
      anEvent('7d1e5c2a-4b3f-4e8a-9c1d-2f3a4b5c6d7e'),
      anEvent('8e2f6d3b-5c40-4f9b-8d2e-3a4b5c6d7e8f'),
    ];

    await service.addMany(manager, events);

    expect(add).toHaveBeenCalledExactlyOnceWith(events.map(rowOf), manager);
  });

  it('writes nothing for no events', async () => {
    await service.addMany(manager, []);

    expect(add).not.toHaveBeenCalled();
  });
});
