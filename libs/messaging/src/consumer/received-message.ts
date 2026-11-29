import type { KafkaMessage } from 'kafkajs';
import type { ReceivedMessage } from './message-processor.js';

/** A kafkajs message as the processor reads it: headers as text, the first value of each. */
export function toReceivedMessage(
  topic: string,
  partition: number,
  message: KafkaMessage,
): ReceivedMessage {
  const headers: Record<string, string> = {};
  for (const [name, raw] of Object.entries(message.headers ?? {})) {
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (value !== undefined) {
      headers[name] = value.toString();
    }
  }
  return { topic, partition, key: message.key, value: message.value, headers };
}
