// Fixed values of the messaging library.

// Outbox (docs/plan.md, section 7.1)

/** How often the relay looks for unpublished events. */
export const OUTBOX_RELAY_INTERVAL_MS = 500;

/** Most events the relay claims and publishes in one go. */
export const OUTBOX_BATCH_SIZE = 100;

/** Published events are kept this long for debugging, then deleted. */
export const OUTBOX_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/** How often published events older than the retention time are deleted. */
export const OUTBOX_CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** Longest reason stored on a parked outbox event: Kafka's error message. */
export const OUTBOX_PARK_REASON_MAX_LENGTH = 500;

// Kafka messages

/** Headers copied from the envelope, so tools such as AKHQ show them without opening the JSON. */
export const MESSAGE_HEADERS = {
  EVENT_ID: 'x-event-id',
  EVENT_TYPE: 'x-event-type',
  CORRELATION_ID: 'x-correlation-id',
} as const;

/** `acks: all` (-1): a message counts as sent only when every in-sync replica has it. */
export const PRODUCER_ACKS_ALL = -1;

/** Brokers used outside production when KAFKA_BROKERS is not set (the local Docker Kafka). */
export const LOCAL_KAFKA_BROKERS = 'localhost:9092';

/** Longest to wait for the first broker connection and for each request. */
export const KAFKA_CONNECTION_TIMEOUT_MS = 10_000;

/** Headers added to a message sent to a retry or dead-letter topic. */
export const FAILURE_HEADERS = {
  /** The business topic the message first came from; kept across retries. */
  ORIGINAL_TOPIC: 'x-original-topic',
  ORIGINAL_PARTITION: 'x-original-partition',
  /** Why the last attempt failed. */
  ERROR: 'x-error',
  /** Which retry this is: 1 for the first. 0 for a replayed dead letter. */
  ATTEMPT: 'x-attempt',
  /** When the retry is due, in milliseconds since 1970. */
  RETRY_AT: 'x-retry-at',
} as const;

/** Longest error text stored in a failure header. */
export const FAILURE_ERROR_MAX_LENGTH = 500;

// Retries (docs/plan.md, section 4.7)

/** Retries after the first failure; the next failure goes to the dead-letter topic. */
export const RETRY_MAX_ATTEMPTS = 3;

/** First wait of the exponential backoff. */
export const RETRY_INITIAL_DELAY_MS = 1000;

/** Each exponential wait is this many times the one before: 1 s, 5 s, 25 s. */
export const RETRY_BACKOFF_FACTOR = 5;

/** Longest exponential wait. */
export const RETRY_MAX_DELAY_MS = 30_000;

/** The wait of the fixed backoff (RETRY_BACKOFF=fixed). */
export const RETRY_FIXED_DELAY_MS = 5000;

/** While a retry waits, how often its consumer tells Kafka it is still alive. */
export const RETRY_HEARTBEAT_INTERVAL_MS = 3000;

/** The `name` kafkajs gives an error the broker answered with (KafkaJSProtocolError). */
export const KAFKA_PROTOCOL_ERROR = 'KafkaJSProtocolError';
