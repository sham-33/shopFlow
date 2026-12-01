// Values stored in varchar columns, each limited by a CHECK constraint built
// with sqlIn(). Never rename a value: rows already contain it.

/** Where the stock held for one order line is. */
export enum ReservationStatus {
  /** Moved from available to reserved; the order waits for payment. */
  RESERVED = 'RESERVED',
  /** The order was paid: the units are sold and leave reserved_qty. */
  COMMITTED = 'COMMITTED',
  /** The order was cancelled: the units went back to available_qty. */
  RELEASED = 'RELEASED',
}

/** Where a CSV bulk import is. */
export enum ImportJobStatus {
  /** Rows are being parsed by the worker threads and inserted. */
  RUNNING = 'RUNNING',
  /** Every row was handled: added, or refused with a reason. */
  COMPLETED = 'COMPLETED',
  /** The import stopped part way (failure_reason says why); rows added before stay. */
  FAILED = 'FAILED',
}

/** Why an uploaded CSV was refused before any row was read. */
export enum ImportFileProblem {
  MISSING_FILE = 'MISSING_FILE',
  WRONG_HEADER = 'WRONG_HEADER',
  NO_ROWS = 'NO_ROWS',
  TOO_MANY_ROWS = 'TOO_MANY_ROWS',
}
