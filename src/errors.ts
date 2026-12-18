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
}
