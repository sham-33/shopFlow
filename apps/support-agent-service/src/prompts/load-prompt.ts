import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Injection token for the system prompt's text. */
export const SYSTEM_PROMPT = Symbol('SYSTEM_PROMPT');

/**
 * The system prompt of this version: support-agent.<version>.md, next to this
 * file in the source and next to main.js once built (rspack.config.mjs).
 */
export function loadPrompt(version: string): string {
  return readFileSync(join(import.meta.dirname, `support-agent.${version}.md`), 'utf8').trim();
}
