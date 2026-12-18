export class SporkError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'SporkError';
  }
}

export class SporkTimeoutError extends SporkError {
  constructor(message = 'Spork API request timed out.', options?: ErrorOptions) {
    super(message, options);
    this.name = 'SporkTimeoutError';
  }
}

export class SporkNetworkError extends SporkError {
  constructor(message = 'Spork API network error.', options?: ErrorOptions) {
    super(message, options);
    this.name = 'SporkNetworkError';
  }
}

export class SporkApiError extends SporkError {
  public readonly retryAfterSeconds: number | null;
  public readonly rawBody: string | null;

  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly requestId: string | null,
    public readonly details: Record<string, unknown>,
    retryAfterSeconds: number | null = null,
    rawBody: string | null = null
  ) {
    super(message);
    this.name = 'SporkApiError';
    this.retryAfterSeconds = retryAfterSeconds;
    this.rawBody = rawBody;
  }

  /** True when the error is transient (429 or 5xx) and safe to retry with backoff. */
  get isRetryable(): boolean {
    return this.status === 429 || this.status === 500 || this.status === 502 || this.status === 503 || this.status === 504;
  }

  /** True when rate or concurrency limits were hit (HTTP 429). */
  get isRateLimited(): boolean {
    return this.status === 429;
  }

  /** True when the workspace needs more credits (HTTP 402). */
  get isInsufficientCredits(): boolean {
    return this.status === 402;
  }
}
