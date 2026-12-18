/**
 * Official zero-dependency TypeScript & JavaScript SDK for Spork API (`@spork-run/sdk`).
 *
 * Uses only standard Web `fetch` and `crypto.subtle` — runs identically in
 * Node 18+, Bun, Deno, Cloudflare Workers, Vercel Edge, and browsers.
 */
import type {
  BalanceResponse,
  BatchOptions,
  BgRemoveInput,
  BillingPacksResponse,
  BinaryResult,
  CallOptions,
  CreditQuoteResponse,
  DeleteJobResponse,
  EstimateInput,
  ImageGenerateInput,
  ImageGenerateJobResponse,
  ImageTransformInput,
  JobDetailResponse,
  ListJobsOptions,
  ListJobsResponse,
  MarkdownInput,
  MarkdownJobResponse,
  MediaJobResponse,
  PdfInput,
  ScreenshotInput,
  SporkClientOptions,
  TranscribeInput,
  TranscribeJobResponse,
  UrlJsonInput,
  UrlJsonJobResponse,
  UsageResponse,
  WebhookDeliveryRecord,
  WebhookTestResponse,
} from './types';

export * from './types';

export const SDK_VERSION = '0.1.0';
const SDK_HEADER = `spork-js/${SDK_VERSION}`;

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

const IDEMPOTENT_TOOL_PATHS = new Set([
  '/v1/bg-remove',
  '/v1/image',
  '/v1/pdf',
  '/v1/screenshot',
  '/v1/markdown',
  '/v1/extract',
  '/v1/transcribe',
  '/v1/image-generate',
]);

async function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return;
  if (signal?.aborted) throw signal.reason ?? new Error('Aborted');
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error('Aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function parseRetryAfter(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const n = Number(headerValue.trim());
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export class SporkClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly autoIdempotencyKey: boolean;

  constructor(options: SporkClientOptions) {
    if (!options.apiKey?.trim()) {
      throw new Error('SporkClient requires a non-empty apiKey.');
    }
    this.apiKey = options.apiKey.trim();
    const url = new URL((options.baseUrl ?? 'https://api.spork.run').replace(/\/+$/, ''));
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new Error('SporkClient baseUrl must use https:// or http://.');
    }
    this.baseUrl = url.toString().replace(/\/+$/, '');
    this.fetchFn = options.fetchImpl ?? fetch;
    this.timeoutMs = Math.max(1_000, Math.floor(options.timeoutMs ?? 60_000));
    this.maxRetries = Math.min(5, Math.max(0, Math.floor(options.maxRetries ?? 2)));
    this.autoIdempotencyKey = Boolean(options.autoIdempotencyKey);
  }

  /** Generate a random Idempotency-Key suitable for safe retries. */
  static newIdempotencyKey(): string {
    return crypto.randomUUID();
  }

  private resolveIdempotencyKey(method: string, cleanPath: string, opts?: CallOptions): string | undefined {
    if (opts?.idempotencyKey) return opts.idempotencyKey;
    if (this.autoIdempotencyKey && method === 'POST' && IDEMPOTENT_TOOL_PATHS.has(cleanPath)) {
      return SporkClient.newIdempotencyKey();
    }
    return undefined;
  }

  private async fetchWithSafeRetry(
    url: string,
    init: RequestInit,
    canRetry: boolean,
    callerSignal?: AbortSignal
  ): Promise<Response> {
    const attempts = canRetry ? 1 + this.maxRetries : 1;
    let lastRes: Response | null = null;
    for (let i = 0; i < attempts; i++) {
      const attemptSignal = callerSignal ?? AbortSignal.timeout(this.timeoutMs);
      try {
        const res = await this.fetchFn(url, {
          ...init,
          redirect: 'error',
          signal: attemptSignal,
        });
        lastRes = res;
        if (!canRetry || i === attempts - 1 || (res.status !== 429 && res.status !== 502 && res.status !== 503)) {
          return res;
        }
        const retryAfterSec = parseRetryAfter(res.headers.get('retry-after'));
        if (res.status === 429 && retryAfterSec !== null && retryAfterSec > 30) {
          return res;
        }
        await res.body?.cancel().catch(() => {});
        const jitterMs = Math.floor(Math.random() * 400);
        const waitMs =
          retryAfterSec !== null && retryAfterSec > 0
            ? Math.min(15_000, retryAfterSec * 1000 + jitterMs)
            : Math.min(4_000, 300 * 2 ** i + jitterMs);
        await abortableSleep(waitMs, callerSignal);
      } catch (err) {
        if (!canRetry || i === attempts - 1 || callerSignal?.aborted) {
          throw err;
        }
        await abortableSleep(Math.min(4_000, 300 * 2 ** i), callerSignal);
      }
    }
    return lastRes!;
  }

  private async requestJson<T>(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    body?: unknown,
    opts?: CallOptions
  ): Promise<T> {
    const cleanPath = path.split('?')[0] ?? path;
    const idempotencyKey = this.resolveIdempotencyKey(method, cleanPath, opts);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: 'application/json',
      'X-Spork-SDK': SDK_HEADER,
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

    const canRetry = method === 'GET' || (Boolean(idempotencyKey) && IDEMPOTENT_TOOL_PATHS.has(cleanPath));
    const res = await this.fetchWithSafeRetry(
      `${this.baseUrl}${path}`,
      {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      },
      canRetry,
      opts?.signal
    );
    const reqId = res.headers.get('x-request-id');
    const retryAfter = parseRetryAfter(res.headers.get('retry-after'));
    let data: Record<string, unknown>;
    try {
      const parsed = (await res.json()) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('non-object');
      }
      data = parsed as Record<string, unknown>;
    } catch {
      if (res.ok) {
        throw new SporkApiError(res.status, 'invalid_response', 'Spork API returned non-JSON body on 2xx response.', reqId, {}, retryAfter);
      }
      data = {};
    }
    if (!res.ok) {
      throw new SporkApiError(
        res.status,
        typeof data.error === 'string' ? data.error : `http_${res.status}`,
        typeof data.message === 'string' ? data.message : `Spork API error (HTTP ${res.status})`,
        reqId,
        data,
        retryAfter
      );
    }
    return data as T;
  }

  private async requestBinary(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    opts?: CallOptions
  ): Promise<BinaryResult> {
    const cleanPath = path.split('?')[0] ?? path;
    const idempotencyKey = this.resolveIdempotencyKey(method, cleanPath, opts);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: 'application/octet-stream, image/*, application/pdf',
      'X-Spork-SDK': SDK_HEADER,
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

    const canRetry = method === 'GET' || (Boolean(idempotencyKey) && IDEMPOTENT_TOOL_PATHS.has(cleanPath));
    const res = await this.fetchWithSafeRetry(
      `${this.baseUrl}${path}`,
      {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      },
      canRetry,
      opts?.signal
    );
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      throw new SporkApiError(
        res.status,
        typeof data.error === 'string' ? data.error : `http_${res.status}`,
        typeof data.message === 'string' ? data.message : `Spork API error (HTTP ${res.status})`,
        res.headers.get('x-request-id'),
        data,
        parseRetryAfter(res.headers.get('retry-after'))
      );
    }
    return {
      bytes: new Uint8Array(await res.arrayBuffer()),
      contentType: res.headers.get('content-type') ?? 'application/octet-stream',
      jobId: res.headers.get('x-job-id'),
      creditsCharged: Number(res.headers.get('x-credits-charged') ?? 0),
      resultUrl: res.headers.get('x-result-url'),
    };
  }

  // --- Concurrency-capped batch helper ---

  /**
   * Process an array of inputs with bounded concurrency while preserving output order.
   * Ideal for bulk invoices, screenshots, RAG page reads, and catalog cutouts.
   */
  async batch<TItem, TOut>(
    items: readonly TItem[],
    worker: (item: TItem, index: number) => Promise<TOut>,
    options: BatchOptions = {}
  ): Promise<TOut[]> {
    const concurrency = Math.max(1, Math.floor(options.concurrency ?? 8));
    const results = new Array<TOut>(items.length);
    let nextIndex = 0;

    const runWorker = async (): Promise<void> => {
      while (true) {
        if (options.signal?.aborted) {
          throw options.signal.reason ?? new Error('Aborted');
        }
        const i = nextIndex++;
        if (i >= items.length) return;
        results[i] = await worker(items[i] as TItem, i);
      }
    };

    const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => runWorker());
    await Promise.all(workers);
    return results;
  }

  // --- 0-Credit Inspection & Job Lifecycle ---

  getBalance(opts?: CallOptions): Promise<BalanceResponse> {
    return this.requestJson('GET', '/v1/balance', undefined, opts);
  }

  estimateCost(input: EstimateInput, opts?: CallOptions): Promise<CreditQuoteResponse> {
    return this.requestJson('POST', '/v1/estimate', input, opts);
  }

  listJobs(limitOrOptions: number | ListJobsOptions = 25, opts?: CallOptions): Promise<ListJobsResponse> {
    const q = new URLSearchParams();
    if (typeof limitOrOptions === 'number') {
      q.set('limit', String(Math.min(50, Math.max(1, Math.floor(limitOrOptions)))));
    } else {
      if (limitOrOptions.limit !== undefined) {
        q.set('limit', String(Math.min(50, Math.max(1, Math.floor(limitOrOptions.limit)))));
      }
      if (limitOrOptions.tool) q.set('tool', limitOrOptions.tool);
      if (limitOrOptions.status) q.set('status', limitOrOptions.status);
      if (limitOrOptions.cursor) q.set('cursor', limitOrOptions.cursor);
    }
    const qs = q.toString();
    return this.requestJson('GET', qs ? `/v1/jobs?${qs}` : '/v1/jobs', undefined, opts);
  }

  getJob(jobId: string, opts?: CallOptions): Promise<JobDetailResponse> {
    return this.requestJson('GET', `/v1/jobs/${encodeURIComponent(jobId)}`, undefined, opts);
  }

  deleteJob(jobId: string, opts?: CallOptions): Promise<DeleteJobResponse> {
    return this.requestJson('DELETE', `/v1/jobs/${encodeURIComponent(jobId)}`, undefined, opts);
  }

  downloadJob(jobId: string, opts?: CallOptions): Promise<BinaryResult> {
    return this.requestBinary('GET', `/v1/jobs/${encodeURIComponent(jobId)}/download`, undefined, opts);
  }

  getUsage(days = 30, opts?: CallOptions): Promise<UsageResponse> {
    return this.requestJson('GET', `/v1/usage?days=${Math.min(30, Math.max(1, Math.floor(days)))}`, undefined, opts);
  }

  getBillingPacks(opts?: CallOptions): Promise<BillingPacksResponse> {
    return this.requestJson('GET', '/v1/billing/packs', undefined, opts);
  }

  // --- Paid Media & Web Tools ---

  removeBackground(input: BgRemoveInput, opts?: CallOptions): Promise<MediaJobResponse> {
    return this.requestJson('POST', '/v1/bg-remove', { ...input, response: 'json' }, opts);
  }

  removeBackgroundBinary(input: BgRemoveInput, opts?: CallOptions): Promise<BinaryResult> {
    return this.requestBinary('POST', '/v1/bg-remove', { ...input, response: 'binary' }, opts);
  }

  imageTransform(input: ImageTransformInput, opts?: CallOptions): Promise<MediaJobResponse> {
    return this.requestJson('POST', '/v1/image', { ...input, response: 'json' }, opts);
  }

  imageTransformBinary(input: ImageTransformInput, opts?: CallOptions): Promise<BinaryResult> {
    return this.requestBinary('POST', '/v1/image', { ...input, response: 'binary' }, opts);
  }

  htmlToPdf(input: PdfInput, opts?: CallOptions): Promise<MediaJobResponse> {
    return this.requestJson('POST', '/v1/pdf', { ...input, response: 'json' }, opts);
  }

  htmlToPdfBinary(input: PdfInput, opts?: CallOptions): Promise<BinaryResult> {
    return this.requestBinary('POST', '/v1/pdf', { ...input, response: 'binary' }, opts);
  }

  screenshot(input: ScreenshotInput, opts?: CallOptions): Promise<MediaJobResponse> {
    return this.requestJson('POST', '/v1/screenshot', { ...input, response: 'json' }, opts);
  }

  screenshotBinary(input: ScreenshotInput, opts?: CallOptions): Promise<BinaryResult> {
    return this.requestBinary('POST', '/v1/screenshot', { ...input, response: 'binary' }, opts);
  }

  urlToMarkdown(input: MarkdownInput, opts?: CallOptions): Promise<MarkdownJobResponse> {
    return this.requestJson('POST', '/v1/markdown', input, opts);
  }

  urlToJson<TData = Record<string, unknown>>(input: UrlJsonInput, opts?: CallOptions): Promise<UrlJsonJobResponse<TData>> {
    return this.requestJson('POST', '/v1/extract', input, opts);
  }

  transcribe(input: TranscribeInput, opts?: CallOptions): Promise<TranscribeJobResponse> {
    return this.requestJson('POST', '/v1/transcribe', input, opts);
  }

  generateImage(input: ImageGenerateInput, opts?: CallOptions): Promise<ImageGenerateJobResponse> {
    return this.requestJson('POST', '/v1/image-generate', { ...input, response: 'json' }, opts);
  }

  generateImageBinary(input: ImageGenerateInput, opts?: CallOptions): Promise<BinaryResult> {
    return this.requestBinary('POST', '/v1/image-generate', { ...input, response: 'binary' }, opts);
  }

  // --- Webhooks ---

  getWebhookSecret(opts?: CallOptions): Promise<{ webhook_signing_secret: string }> {
    return this.requestJson('GET', '/v1/webhooks/secret', undefined, opts);
  }

  rotateWebhookSecret(opts?: CallOptions): Promise<{ webhook_signing_secret: string; rotated: true }> {
    return this.requestJson('POST', '/v1/webhooks/secret/rotate', {}, opts);
  }

  testWebhook(webhookUrl: string, opts?: CallOptions): Promise<WebhookTestResponse> {
    return this.requestJson('POST', '/v1/webhooks/test', { webhook_url: webhookUrl }, opts);
  }

  listWebhookDeliveries(limit = 25, opts?: CallOptions): Promise<{ deliveries: WebhookDeliveryRecord[] }> {
    return this.requestJson(
      'GET',
      `/v1/webhooks/deliveries?limit=${Math.min(100, Math.max(1, Math.floor(limit)))}`,
      undefined,
      opts
    );
  }
}

/**
 * Verify an incoming `X-Spork-Signature` header (`t=<unix>,v1=<hex>`) in constant time.
 */
export async function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret: string,
  toleranceSeconds = 300,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<boolean> {
  if (!signatureHeader || !webhookSecret) return false;
  let ts: number | null = null;
  const signatures: string[] = [];
  for (const part of signatureHeader.split(',')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k === 't' && /^\d+$/.test(v)) ts = Number(v);
    if (k === 'v1' && /^[0-9a-f]{64}$/i.test(v) && signatures.length < 5) {
      signatures.push(v.toLowerCase());
    }
  }
  if (!ts || signatures.length === 0) return false;
  if (Math.abs(nowSec - ts) > toleranceSeconds) return false;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(webhookSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${ts}.${rawBody}`));
  const expected = Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
  return signatures.some((sigHex) => {
    if (expected.length !== sigHex.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sigHex.charCodeAt(i);
    return diff === 0;
  });
}

/** Backwards-compatible alias for `verifyWebhookSignature`. */
export const verifySporkWebhookSignature = verifyWebhookSignature;
