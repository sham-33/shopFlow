import { retryTopic, ServiceName } from '@app/contracts';
import { FAILURE_HEADERS, MESSAGE_HEADERS } from '../constants.js';
import type { ReceivedMessage } from '../consumer/message-processor.js';
import type { OutgoingMessage } from '../kafka/event-publisher.js';

// The pieces of scripts/replay-dlt.ts that are worth testing.

/** One dead letter as the replay script lists it. `?` where a header is missing. */
export interface DeadLetterSummary {
  /** partition:offset in the dead-letter topic. */
  position: string;
  eventId: string;
  eventType: string;
  originalTopic: string;
  attempts: string;
  error: string;
}

export function summariseDeadLetter(message: ReceivedMessage, offset: string): DeadLetterSummary {
  const header = (name: string): string => message.headers[name] ?? '?';
  return {
    position: `${message.partition}:${offset}`,
    eventId: header(MESSAGE_HEADERS.EVENT_ID),
    eventType: header(MESSAGE_HEADERS.EVENT_TYPE),
    originalTopic: header(FAILURE_HEADERS.ORIGINAL_TOPIC),
    attempts: header(FAILURE_HEADERS.ATTEMPT),
    error: header(FAILURE_HEADERS.ERROR),
  };
}

/**
 * The dead letter, sent back to the service's own retry topic as attempt 0,
 * due now: only the service that failed reads it again, and a failure starts
 * the retries over. Sending one twice is harmless: a message already handled
 * is skipped as a duplicate.
 */
export function toReplayMessage(
  service: ServiceName,
  message: ReceivedMessage,
  now: number,
): OutgoingMessage {
  const { [FAILURE_HEADERS.ERROR]: _lastError, ...headers } = message.headers;
  return {
    topic: retryTopic(service),
    key: message.key?.toString() ?? '',
    value: message.value?.toString() ?? '',
    headers: {
      ...headers,
      [FAILURE_HEADERS.ATTEMPT]: '0',
      [FAILURE_HEADERS.RETRY_AT]: String(now),
    },
  };
}

export type ReplaySelection =
  { kind: 'none' } | { kind: 'all' } | { kind: 'event'; eventId: string };

export interface ReplayArgs {
  service: ServiceName;
  /** `none` only lists the dead letters. */
  select: ReplaySelection;
}

export const REPLAY_USAGE =
  'Usage: npm run dlt:replay -- <service> [--all | --event-id <id>]\n' +
  '  Without --all or --event-id, lists the dead letters and sends nothing.';

export function parseReplayArgs(args: readonly string[]): ReplayArgs {
  const [service, ...options] = args;
  if (service === undefined) {
    throw new Error(REPLAY_USAGE);
  }
  if (!(Object.values(ServiceName) as string[]).includes(service)) {
    throw new Error(
      `Unknown service "${service}": use one of ${Object.values(ServiceName).join(', ')}`,
    );
  }
  let all = false;
  let eventId: string | undefined;
  for (let i = 0; i < options.length; i += 1) {
    const option = options[i];
    if (option === '--all') {
      all = true;
    } else if (option === '--event-id') {
      eventId = options[i + 1];
      if (eventId === undefined) {
        throw new Error('--event-id needs an event ID');
      }
      i += 1;
    } else {
      throw new Error(`Unknown option "${option}"\n${REPLAY_USAGE}`);
    }
  }
  if (all && eventId !== undefined) {
    throw new Error('Use --all or --event-id, not both');
  }
  return {
    service: service as ServiceName,
    select: all ? { kind: 'all' } : eventId ? { kind: 'event', eventId } : { kind: 'none' },
  };
}
