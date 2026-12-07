/** Whom a run acts for, and how to stop it. Everything a tool may know about the run. */
export interface RunContext {
  readonly runId: string;
  readonly conversationId: string;
  /** From the customer's session, never from the model. */
  readonly customerId: string;
  /** Sent to ShopFlow, so one run can be followed through every service's logs. */
  readonly correlationId: string;
  /** Aborted when the run must stop. */
  readonly signal: AbortSignal;
}
