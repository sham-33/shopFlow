import type { RunStatus } from '../domain/enums.js';

/** What a run does, as it happens, for whoever shows or records it. */
export type RunEvent =
  | { type: 'run_started'; runId: string }
  /** More text for the customer. */
  | { type: 'text_delta'; text: string }
  /** Forget the text since the last tool or the start: the model's answer was no use. */
  | { type: 'text_discarded' }
  | { type: 'tool_started'; toolUseId: string; tool: string }
  | { type: 'tool_finished'; toolUseId: string; tool: string; isError: boolean }
  | { type: 'run_completed'; status: RunStatus.COMPLETED | RunStatus.STOPPED_BUDGET }
  | { type: 'run_failed' };

export type RunEventListener = (event: RunEvent) => void;
