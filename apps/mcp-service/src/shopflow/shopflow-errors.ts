export interface Refusal {
  status: number;
  /** ShopFlow's error code, for example ORDER_NOT_FOUND. */
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

/** ShopFlow answered, and said no. Sending the same request again gives the same answer. */
export class ShopFlowRefusedError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor({ status, code, message, details }: Refusal) {
    super(message);
    this.name = ShopFlowRefusedError.name;
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * ShopFlow could not be reached, took too long or failed (5xx). A read can be
 * tried again. A write may have gone through all the same.
 */
export class ShopFlowUnavailableError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = ShopFlowUnavailableError.name;
  }
}
