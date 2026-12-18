export class SporkApiError extends Error {
  public readonly retryAfterSeconds: number | null;

  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly requestId: string | null,
    public readonly details: Record<string, unknown>,
    retryAfterSeconds: number | null = null
  ) {
    super(message);
    this.name = 'SporkApiError';
    this.retryAfterSeconds = retryAfterSeconds;
  }

  /** True when the error is transient (429, 502, 503, 504) and safe to retry with backoff. */
  get isRetryable(): boolean {
    return this.status === 429 || this.status === 502 || this.status === 503 || this.status === 504;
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
