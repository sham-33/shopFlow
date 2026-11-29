import type { CorrelationScope } from '@app/common';
import {
  type AnyEvent,
  deadLetterTopic,
  InvalidEventError,
  parseEvent,
  retryTopic,
  type ServiceName,
} from '@app/contracts';
import { Logger } from '@nestjs/common';
import { FAILURE_ERROR_MAX_LENGTH, FAILURE_HEADERS, RETRY_MAX_ATTEMPTS } from '../constants.js';
import type { EventDispatcher } from '../dispatcher/event-dispatcher.js';
import type { EventPublisher } from '../kafka/event-publisher.js';
import type { BackoffStrategy } from '../retry/backoff.js';

/** A Kafka message as the consumers receive it, with its headers as text. */
export interface ReceivedMessage {
  readonly topic: string;
  readonly partition: number;
  readonly key: Buffer | null;
  readonly value: Buffer | null;
  readonly headers: Readonly<Record<string, string>>;
}

/**
 * Handles one Kafka message, from a business topic or from this service's
 * retry topic: reads it as an event and dispatches it (docs/plan.md,
 * section 4.7).
 *
 * - A message that breaks the contract can never succeed: it goes straight to
 *   this service's dead-letter topic.
 * - When the handler fails, the message is copied to this service's retry
 *   topic, due after the backoff delay. After RETRY_MAX_ATTEMPTS retries it
 *   goes to the dead-letter topic instead.
 *
 * Either way the consumer carries on: one bad message never blocks the ones
 * behind it. Only when the copy cannot be sent does this throw, so the
 * message is not committed and is read again.
 */
export class MessageProcessor {
  private readonly logger = new Logger(MessageProcessor.name);

  constructor(
    private readonly service: ServiceName,
    private readonly dispatcher: EventDispatcher,
    private readonly publisher: EventPublisher,
    private readonly correlation: CorrelationScope,
    private readonly backoff: BackoffStrategy,
    private readonly now: () => number = Date.now,
  ) {}

  public async process(message: ReceivedMessage): Promise<void> {
    let event;
    try {
      event = parseEvent(message.value);
    } catch (error) {
      if (error instanceof InvalidEventError) {
        const reason = describeInvalid(error);
        this.logger.warn(
          `Moved a message from ${message.topic} to the dead-letter topic: ${reason}`,
        );
        await this.deadLetter(message, reason);
        return;
      }
      throw error;
    }
    try {
      // Everything the handler logs, and every event it writes, carries the event's journey.
      await this.correlation.run(event.correlationId, async () => {
        const handled = await this.dispatcher.dispatch(event);
        if (handled) {
          this.logger.log(`Handled ${event.eventType} ${event.eventId}`);
        } else {
          this.logger.debug(
            `Ignored ${event.eventType} ${event.eventId}: no handler in this service`,
          );
        }
      });
    } catch (error) {
      await this.retryLater(message, event, describeError(error));
    }
  }

  private async retryLater(
    message: ReceivedMessage,
    event: AnyEvent,
    reason: string,
  ): Promise<void> {
    const attempt = attemptOf(message) + 1;
    if (attempt > RETRY_MAX_ATTEMPTS) {
      this.logger.error(
        `Moved ${event.eventType} ${event.eventId} to ${deadLetterTopic(this.service)} after ${RETRY_MAX_ATTEMPTS} retries: ${reason}`,
      );
      await this.deadLetter(message, reason);
      return;
    }
    const delay = this.backoff.nextDelay(attempt);
    this.logger.warn(
      `${event.eventType} ${event.eventId} failed; retry ${attempt} of ${RETRY_MAX_ATTEMPTS} in ${delay} ms: ${reason}`,
    );
    await this.copyTo(retryTopic(this.service), message, {
      [FAILURE_HEADERS.ATTEMPT]: String(attempt),
      [FAILURE_HEADERS.ERROR]: reason,
      [FAILURE_HEADERS.RETRY_AT]: String(this.now() + delay),
    });
  }

  private deadLetter(message: ReceivedMessage, reason: string): Promise<void> {
    return this.copyTo(deadLetterTopic(this.service), message, {
      [FAILURE_HEADERS.ATTEMPT]: String(attemptOf(message)),
      [FAILURE_HEADERS.ERROR]: reason,
    });
  }

  /**
   * Sends the message on with its key (so one order's retries stay in one
   * partition), its own headers (event ID, type, correlation ID, so AKHQ
   * searches still find it) and where it first came from.
   */
  private copyTo(
    topic: string,
    message: ReceivedMessage,
    failure: Record<string, string>,
  ): Promise<void> {
    const { [FAILURE_HEADERS.RETRY_AT]: _due, ...kept } = message.headers;
    return this.publisher.publish([
      {
        topic,
        key: message.key?.toString() ?? '',
        value: message.value?.toString() ?? '',
        headers: {
          ...kept,
          [FAILURE_HEADERS.ORIGINAL_TOPIC]:
            message.headers[FAILURE_HEADERS.ORIGINAL_TOPIC] ?? message.topic,
          [FAILURE_HEADERS.ORIGINAL_PARTITION]:
            message.headers[FAILURE_HEADERS.ORIGINAL_PARTITION] ?? String(message.partition),
          ...failure,
        },
      },
    ]);
  }
}

/** Which retry the message is: 0 straight from its business topic. */
function attemptOf(message: ReceivedMessage): number {
  const attempt = Number(message.headers[FAILURE_HEADERS.ATTEMPT] ?? 0);
  return Number.isInteger(attempt) && attempt >= 0 ? attempt : 0;
}

function describeInvalid(error: InvalidEventError): string {
  const fields = error.problems.map(({ field }) => field).join(', ');
  return truncate(fields ? `${error.message}: ${fields}` : error.message);
}

function describeError(error: unknown): string {
  return truncate(error instanceof Error ? error.message : String(error));
}

function truncate(text: string): string {
  return text.slice(0, FAILURE_ERROR_MAX_LENGTH);
}
