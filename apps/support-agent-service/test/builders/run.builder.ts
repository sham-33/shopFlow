import type { RunContext } from '../../src/harness/run-context.js';

export const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
export const OTHER_CUSTOMER_ID = '22222222-2222-4222-8222-222222222222';

export function aRunContext(overrides: Partial<RunContext> = {}): RunContext {
  return {
    runId: 'run-1',
    conversationId: 'conversation-1',
    customerId: CUSTOMER_ID,
    correlationId: 'correlation-1',
    signal: new AbortController().signal,
    ...overrides,
  };
}
