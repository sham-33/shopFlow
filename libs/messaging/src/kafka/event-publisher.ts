/** One Kafka message, ready to send. */
export interface OutgoingMessage {
  readonly topic: string;
  /** Messages with the same key go to the same partition, in the order sent. */
  readonly key: string;
  /** The event envelope as JSON. */
  readonly value: string;
  readonly headers: Readonly<Record<string, string>>;
}

/**
 * Kafka answered and refused the messages for good, for example because one is
 * larger than the broker accepts (MESSAGE_TOO_LARGE). Sending the same
 * messages again cannot succeed, unlike after a connection error.
 */
export class MessageRejectedError extends Error {
  public override readonly name = 'MessageRejectedError';

  constructor(reason: string, options: { cause: unknown }) {
    super(`Kafka refused the messages: ${reason}`, options);
  }
}

/** Sends messages to Kafka. The outbox relay is its only caller: services never publish directly. */
export interface EventPublisher {
  /**
   * Resolves when Kafka has stored every message; rejects when it may not have.
   * Rejects with MessageRejectedError when Kafka refused them for good.
   */
  publish(messages: readonly OutgoingMessage[]): Promise<void>;
}

export const EVENT_PUBLISHER = Symbol('EVENT_PUBLISHER');
