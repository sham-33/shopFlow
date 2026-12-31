import { Logger } from '@nestjs/common';

/** Keeps the expected log lines of a test out of its output. Undo with vi.restoreAllMocks(). */
export function silenceLogs(): void {
  for (const level of ['log', 'warn', 'error'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
  }
}
