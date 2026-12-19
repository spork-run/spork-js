import { batch, batchSettled, type BatchOptions } from './batch.js';
import { DEFAULT_BASE_URL, Endpoints, type JobStatus, type Tool } from './constants.js';
import { SporkApiError, SporkNetworkError, SporkTimeoutError } from './errors.js';
import type {
  BillingPacksResponse,
  EstimateCostRequest,
  EstimateCostResponse,
  GenerateImageRequest,
  GenerateImageResponse,
  GetBalanceResponse,
  GetJobResponse,
  HtmlToPdfRequest,
  HtmlToPdfResponse,
  ListJobsResponse,
  ListWebhookDeliveriesResponse,
  PurgeJobResponse,
  RemoveBackgroundRequest,
  RemoveBackgroundResponse,
  RotateWebhookSecretResponse,
  ScreenshotWebsiteRequest,
  ScreenshotWebsiteResponse,
  TestWebhookResponse,
  WebhookFormat,
  TranscribeAudioRequest,
  TranscribeAudioResponse,
  TransformImageRequest,
  TransformImageResponse,
  UrlToJsonRequest,
  UrlToJsonResponse,
  UrlToMarkdownRequest,
  UrlToMarkdownResponse,
  UsageResponse,
  WebhookSecretResponse,
} from './types.js';

export const SDK_VERSION = '0.2.0';
const SDK_HEADER = `spork-js/${SDK_VERSION}`;

const IDEMPOTENT_TOOL_PATHS = new Set<string>([
  Endpoints.BG_REMOVE,
  Endpoints.IMAGE,
  Endpoints.PDF,
  Endpoints.SCREENSHOT,
  Endpoints.MARKDOWN,
  Endpoints.EXTRACT,
  Endpoints.TRANSCRIBE,
  Endpoints.IMAGE_GENERATE,
]);

export interface SporkClientOptions {
  /** Spork API key. Falls back to process.env.SPORK_API_KEY when omitted in Node/Bun/Deno. */
  apiKey?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxRetries?: number;
  autoIdempotencyKey?: boolean;
}

export interface CallOptions {
  idempotencyKey?: string;
  signal?: AbortSignal;
}

export interface ListJobsOptions {
  limit?: number;
  tool?: Tool;
  status?: JobStatus;
  cursor?: string;
}

export interface FileUpload {
  data: Uint8Array | ArrayBuffer | Blob;
  filename: string;
  contentType?: string;
}

export interface BinaryResult {
  bytes: Uint8Array;
  contentType: string;
  jobId: string | null;
  creditsCharged: number;
  resultUrl: string | null;
}

export interface RawTextResult {
  text: string;
  contentType: string;
  jobId: string | null;
  creditsCharged: number;
}

function readEnvApiKey(): string | undefined {
  const g = globalThis as { process?: { env?: Record<string, string | undefined> } };
  return g.process?.env?.SPORK_API_KEY;
}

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

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  const n = Number(trimmed);
  if (Number.isFinite(n) && n >= 0) return n;
  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    return Math.max(0, Math.ceil((parsedDate - Date.now()) / 1000));
  }
  return null;
}

function combineSignals(timeoutMs: number, callerSignal?: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!callerSignal) return timeoutSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([callerSignal, timeoutSignal]);
  }
  return callerSignal;
}

function buildMultipartForm(
  fieldName: string,
  file: FileUpload,
  fields?: Record<string, unknown>
): FormData {
  const form = new FormData();
  let blob: Blob;
  if (file.data instanceof Blob) {
    blob = file.data;
  } else if (file.data instanceof ArrayBuffer) {
    blob = new Blob([file.data], { type: file.contentType ?? 'application/octet-stream' });
  } else {
    const copy = new Uint8Array(file.data.byteLength);
    copy.set(file.data);
    blob = new Blob([copy], { type: file.contentType ?? 'application/octet-stream' });
  }
  form.append(fieldName, blob, file.filename);
  if (fields) {
    for (const [k, v] of Object.entries(fields)) {
      if (v === undefined || v === null) continue;
      form.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    }
  }
  return form;
}

export class SporkClient {
  readonly #apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly autoIdempotencyKey: boolean;

  constructor(options: SporkClientOptions = {}) {
    const rawKey = (options.apiKey ?? readEnvApiKey() ?? '').replace(/^[ \t]+|[ \t]+$/g, '');
    if (!rawKey) {
      throw new Error('SporkClient requires an apiKey (or SPORK_API_KEY env var).');
    }
    if (/[\x00-\x1f\x7f]/.test(rawKey)) {
      throw new Error('SporkClient apiKey must not contain control characters.');
    }
    this.#apiKey = rawKey;
    const rawBaseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
    if (/[\x00-\x1f\x7f]/.test(rawBaseUrl)) {
      throw new Error('SporkClient baseUrl must not contain control characters.');
    }
    const url = new URL(rawBaseUrl.trim().replace(/\/+$/, ''));
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new Error('SporkClient baseUrl must use https:// or http://.');
    }
    this.baseUrl = url.toString().replace(/\/+$/, '');
    this.fetchFn = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = Math.max(1_000, Math.floor(options.timeoutMs ?? 60_000));
    this.maxRetries = Math.min(5, Math.max(0, Math.floor(options.maxRetries ?? 2)));
    this.autoIdempotencyKey = Boolean(options.autoIdempotencyKey);
  }

  toJSON(): Record<string, unknown> {
    return {
      baseUrl: this.baseUrl,
      timeoutMs: this.timeoutMs,
      maxRetries: this.maxRetries,
      autoIdempotencyKey: this.autoIdempotencyKey,
      apiKey: '[REDACTED]',
    };
  }

  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return `SporkClient(baseUrl=${this.baseUrl}, apiKey=[REDACTED])`;
  }

  static newIdempotencyKey(): string {
    return crypto.randomUUID();
  }

  batch<TItem, TOut>(
    items: readonly TItem[],
    worker: (item: TItem, index: number) => Promise<TOut>,
    options?: BatchOptions
  ): Promise<TOut[]> {
    return batch(items, worker, options);
  }

  batchSettled<TItem, TOut>(
    items: readonly TItem[],
    worker: (item: TItem, index: number) => Promise<TOut>,
    options?: BatchOptions
  ): Promise<PromiseSettledResult<TOut>[]> {
    return batchSettled(items, worker, options);
  }

  private resolveIdempotencyKey(method: string, cleanPath: string, opts?: CallOptions): string | undefined {
    if (opts?.idempotencyKey) return opts.idempotencyKey;
    if (this.autoIdempotencyKey && method === 'POST' && IDEMPOTENT_TOOL_PATHS.has(cleanPath)) {
      return SporkClient.newIdempotencyKey();
    }
    return undefined;
  }

  private async fetchWithRetry(
    url: string,
    makeInit: () => RequestInit,
    canRetry: boolean,
    callerSignal?: AbortSignal
  ): Promise<Response> {
    const attempts = canRetry ? 1 + this.maxRetries : 1;
    let lastRes: Response | null = null;
    const fetchFn = this.fetchFn;
    for (let i = 0; i < attempts; i++) {
      const attemptSignal = combineSignals(this.timeoutMs, callerSignal);
      try {
        const res = await fetchFn(url, { ...makeInit(), redirect: 'manual', signal: attemptSignal });
        lastRes = res;
        const retryableStatus = res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504;
        if (!canRetry || i === attempts - 1 || !retryableStatus) {
          return res;
        }
        const retryAfterSec = parseRetryAfter(res.headers.get('retry-after'));
        if (retryAfterSec !== null && retryAfterSec > 30) {
          return res;
        }
        await res.body?.cancel().catch(() => {});
        const jitterMs = Math.floor(Math.random() * 400);
        const waitMs =
          retryAfterSec !== null && retryAfterSec > 0
            ? retryAfterSec * 1000 + jitterMs
            : Math.min(4_000, 300 * 2 ** i + jitterMs);
        await abortableSleep(waitMs, callerSignal);
      } catch (err) {
        if (callerSignal?.aborted) throw err;
        const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
        if (!canRetry || i === attempts - 1) {
          if (isTimeout) {
            throw new SporkTimeoutError(`Spork API request timed out after ${this.timeoutMs}ms.`, { cause: err });
          }
          throw new SporkNetworkError(
            err instanceof Error ? err.message : 'Spork API network error.',
            { cause: err }
          );
        }
        await abortableSleep(Math.min(4_000, 300 * 2 ** i), callerSignal);
      }
    }
    return lastRes!;
  }

  private async decodeError(res: Response): Promise<SporkApiError> {
    const rawText = await res.text().catch(() => '');
    let data: Record<string, unknown> = {};
    if (rawText) {
      try {
        const parsed = JSON.parse(rawText) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          data = parsed as Record<string, unknown>;
        }
      } catch {
        // Non-JSON body (e.g. HTML 502) — preserved on rawBody
      }
    }
    return new SporkApiError(
      res.status,
      typeof data.error === 'string' ? data.error : `http_${res.status}`,
      typeof data.message === 'string' ? data.message : `Spork API error (HTTP ${res.status})`,
      res.headers.get('x-request-id'),
      data,
      parseRetryAfter(res.headers.get('retry-after')),
      rawText ? rawText.slice(0, 2_000) : null
    );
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
      Authorization: `Bearer ${this.#apiKey}`,
      Accept: 'application/json',
      'X-Spork-SDK': SDK_HEADER,
    };
    const encoded = body !== undefined ? JSON.stringify(body) : undefined;
    if (encoded !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

    const canRetry = method === 'GET' || (Boolean(idempotencyKey) && IDEMPOTENT_TOOL_PATHS.has(cleanPath));
    const res = await this.fetchWithRetry(
      `${this.baseUrl}${path}`,
      () => ({ method, headers, ...(encoded !== undefined ? { body: encoded } : {}) }),
      canRetry,
      opts?.signal
    );
    if (!res.ok) throw await this.decodeError(res);

    const reqId = res.headers.get('x-request-id');
    const retryAfter = parseRetryAfter(res.headers.get('retry-after'));
    try {
      const parsed = (await res.json()) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('non-object');
      return parsed as T;
    } catch {
      throw new SporkApiError(res.status, 'invalid_response', 'Non-JSON response on 2xx status.', reqId, {}, retryAfter);
    }
  }

  private async requestMultipartJson<T>(
    path: string,
    fileField: string,
    file: FileUpload,
    fields?: Record<string, unknown>,
    opts?: CallOptions
  ): Promise<T> {
    const cleanPath = path.split('?')[0] ?? path;
    const idempotencyKey = this.resolveIdempotencyKey('POST', cleanPath, opts);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.#apiKey}`,
      Accept: 'application/json',
      'X-Spork-SDK': SDK_HEADER,
    };
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

    const canRetry = Boolean(idempotencyKey) && IDEMPOTENT_TOOL_PATHS.has(cleanPath);
    const res = await this.fetchWithRetry(
      `${this.baseUrl}${path}`,
      () => ({ method: 'POST', headers, body: buildMultipartForm(fileField, file, fields) }),
      canRetry,
      opts?.signal
    );
    if (!res.ok) throw await this.decodeError(res);
    const reqId = res.headers.get('x-request-id');
    const retryAfter = parseRetryAfter(res.headers.get('retry-after'));
    try {
      const parsed = (await res.json()) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('non-object');
      return parsed as T;
    } catch {
      throw new SporkApiError(res.status, 'invalid_response', 'Non-JSON response on 2xx status.', reqId, {}, retryAfter);
    }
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
      Authorization: `Bearer ${this.#apiKey}`,
      Accept: 'application/octet-stream, image/*, application/pdf',
      'X-Spork-SDK': SDK_HEADER,
    };
    const encoded = body !== undefined ? JSON.stringify(body) : undefined;
    if (encoded !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

    const canRetry = method === 'GET' || (Boolean(idempotencyKey) && IDEMPOTENT_TOOL_PATHS.has(cleanPath));
    const res = await this.fetchWithRetry(
      `${this.baseUrl}${path}`,
      () => ({ method, headers, ...(encoded !== undefined ? { body: encoded } : {}) }),
      canRetry,
      opts?.signal
    );
    if (!res.ok) throw await this.decodeError(res);
    const resultUrl = res.headers.get('x-result-url');
    return {
      bytes: new Uint8Array(await res.arrayBuffer()),
      contentType: res.headers.get('content-type') ?? 'application/octet-stream',
      jobId: res.headers.get('x-job-id'),
      creditsCharged: Number(res.headers.get('x-credits-charged') ?? 0),
      resultUrl: resultUrl ? resultUrl : null,
    };
  }

  private async requestMultipartBinary(
    path: string,
    fileField: string,
    file: FileUpload,
    fields?: Record<string, unknown>,
    opts?: CallOptions
  ): Promise<BinaryResult> {
    const cleanPath = path.split('?')[0] ?? path;
    const idempotencyKey = this.resolveIdempotencyKey('POST', cleanPath, opts);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.#apiKey}`,
      Accept: 'application/octet-stream, image/*, application/pdf',
      'X-Spork-SDK': SDK_HEADER,
    };
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

    const canRetry = Boolean(idempotencyKey) && IDEMPOTENT_TOOL_PATHS.has(cleanPath);
    const res = await this.fetchWithRetry(
      `${this.baseUrl}${path}`,
      () => ({ method: 'POST', headers, body: buildMultipartForm(fileField, file, fields) }),
      canRetry,
      opts?.signal
    );
    if (!res.ok) throw await this.decodeError(res);
    const resultUrl = res.headers.get('x-result-url');
    return {
      bytes: new Uint8Array(await res.arrayBuffer()),
      contentType: res.headers.get('content-type') ?? 'application/octet-stream',
      jobId: res.headers.get('x-job-id'),
      creditsCharged: Number(res.headers.get('x-credits-charged') ?? 0),
      resultUrl: resultUrl ? resultUrl : null,
    };
  }

  private async requestRawText(
    path: string,
    makeBody: () => { body: BodyInit; contentType?: string },
    opts?: CallOptions
  ): Promise<RawTextResult> {
    const cleanPath = path.split('?')[0] ?? path;
    const idempotencyKey = this.resolveIdempotencyKey('POST', cleanPath, opts);
    const canRetry = Boolean(idempotencyKey) && IDEMPOTENT_TOOL_PATHS.has(cleanPath);
    const res = await this.fetchWithRetry(
      `${this.baseUrl}${path}`,
      () => {
        const built = makeBody();
        const headers: Record<string, string> = {
          Authorization: `Bearer ${this.#apiKey}`,
          Accept: 'text/plain, text/vtt, application/x-subrip',
          'X-Spork-SDK': SDK_HEADER,
        };
        if (built.contentType) headers['Content-Type'] = built.contentType;
        if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
        return { method: 'POST', headers, body: built.body };
      },
      canRetry,
      opts?.signal
    );
    if (!res.ok) throw await this.decodeError(res);
    return {
      text: await res.text(),
      contentType: res.headers.get('content-type') ?? 'text/plain; charset=utf-8',
      jobId: res.headers.get('x-job-id'),
      creditsCharged: Number(res.headers.get('x-credits-charged') ?? 0),
    };
  }

  getBalance(opts?: CallOptions): Promise<GetBalanceResponse> {
    return this.requestJson('GET', Endpoints.BALANCE, undefined, opts);
  }

  estimateCost(input: EstimateCostRequest, opts?: CallOptions): Promise<EstimateCostResponse> {
    return this.requestJson('POST', Endpoints.ESTIMATE, input, opts);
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
    return this.requestJson('GET', qs ? `${Endpoints.JOBS}?${qs}` : Endpoints.JOBS, undefined, opts);
  }

  getJob(jobId: string, opts?: CallOptions): Promise<GetJobResponse> {
    return this.requestJson('GET', `${Endpoints.JOBS}/${encodeURIComponent(jobId)}`, undefined, opts);
  }

  deleteJob(jobId: string, opts?: CallOptions): Promise<PurgeJobResponse> {
    return this.requestJson('DELETE', `${Endpoints.JOBS}/${encodeURIComponent(jobId)}`, undefined, opts);
  }

  downloadJob(jobId: string, opts?: CallOptions): Promise<BinaryResult> {
    return this.requestBinary('GET', `${Endpoints.JOBS}/${encodeURIComponent(jobId)}/download`, undefined, opts);
  }

  getUsage(days = 30, opts?: CallOptions): Promise<UsageResponse> {
    return this.requestJson('GET', `${Endpoints.USAGE}?days=${Math.min(30, Math.max(1, Math.floor(days)))}`, undefined, opts);
  }

  getBillingPacks(opts?: CallOptions): Promise<BillingPacksResponse> {
    return this.requestJson('GET', Endpoints.BILLING_PACKS, undefined, opts);
  }

  removeBackground(input: RemoveBackgroundRequest, opts?: CallOptions): Promise<RemoveBackgroundResponse> {
    return this.requestJson('POST', Endpoints.BG_REMOVE, { ...input, response: 'json' }, opts);
  }

  removeBackgroundBinary(input: RemoveBackgroundRequest, opts?: CallOptions): Promise<BinaryResult> {
    return this.requestBinary('POST', Endpoints.BG_REMOVE, { ...input, response: 'binary' }, opts);
  }

  removeBackgroundFile(
    file: FileUpload,
    input: Omit<RemoveBackgroundRequest, 'image_url' | 'image_file_b64'> = {},
    opts?: CallOptions
  ): Promise<RemoveBackgroundResponse> {
    return this.requestMultipartJson(Endpoints.BG_REMOVE, 'image_file', file, { ...input, response: 'json' }, opts);
  }

  removeBackgroundFileBinary(
    file: FileUpload,
    input: Omit<RemoveBackgroundRequest, 'image_url' | 'image_file_b64'> = {},
    opts?: CallOptions
  ): Promise<BinaryResult> {
    return this.requestMultipartBinary(Endpoints.BG_REMOVE, 'image_file', file, { ...input, response: 'binary' }, opts);
  }

  imageTransform(input: TransformImageRequest, opts?: CallOptions): Promise<TransformImageResponse> {
    return this.requestJson('POST', Endpoints.IMAGE, { ...input, response: 'json' }, opts);
  }

  imageTransformBinary(input: TransformImageRequest, opts?: CallOptions): Promise<BinaryResult> {
    return this.requestBinary('POST', Endpoints.IMAGE, { ...input, response: 'binary' }, opts);
  }

  imageTransformFile(
    file: FileUpload,
    input: Omit<TransformImageRequest, 'image_url' | 'image_file_b64'> = {},
    opts?: CallOptions
  ): Promise<TransformImageResponse> {
    return this.requestMultipartJson(Endpoints.IMAGE, 'image_file', file, { ...input, response: 'json' }, opts);
  }

  imageTransformFileBinary(
    file: FileUpload,
    input: Omit<TransformImageRequest, 'image_url' | 'image_file_b64'> = {},
    opts?: CallOptions
  ): Promise<BinaryResult> {
    return this.requestMultipartBinary(Endpoints.IMAGE, 'image_file', file, { ...input, response: 'binary' }, opts);
  }

  htmlToPdf(input: HtmlToPdfRequest, opts?: CallOptions): Promise<HtmlToPdfResponse> {
    return this.requestJson('POST', Endpoints.PDF, { ...input, response: 'json' }, opts);
  }

  htmlToPdfBinary(input: HtmlToPdfRequest, opts?: CallOptions): Promise<BinaryResult> {
    return this.requestBinary('POST', Endpoints.PDF, { ...input, response: 'binary' }, opts);
  }

  screenshot(input: ScreenshotWebsiteRequest, opts?: CallOptions): Promise<ScreenshotWebsiteResponse> {
    return this.requestJson('POST', Endpoints.SCREENSHOT, { ...input, response: 'json' }, opts);
  }

  screenshotBinary(input: ScreenshotWebsiteRequest, opts?: CallOptions): Promise<BinaryResult> {
    return this.requestBinary('POST', Endpoints.SCREENSHOT, { ...input, response: 'binary' }, opts);
  }

  urlToMarkdown(input: UrlToMarkdownRequest, opts?: CallOptions): Promise<UrlToMarkdownResponse> {
    return this.requestJson('POST', Endpoints.MARKDOWN, input, opts);
  }

  urlToJson(input: UrlToJsonRequest, opts?: CallOptions): Promise<UrlToJsonResponse> {
    return this.requestJson('POST', Endpoints.EXTRACT, input, opts);
  }

  transcribe(input: Omit<TranscribeAudioRequest, 'response'>, opts?: CallOptions): Promise<TranscribeAudioResponse> {
    return this.requestJson('POST', Endpoints.TRANSCRIBE, { ...input, response: 'json' }, opts);
  }

  transcribeRaw(
    input: Omit<TranscribeAudioRequest, 'response' | 'response_format'> & { response_format?: 'text' | 'srt' | 'vtt' },
    opts?: CallOptions
  ): Promise<RawTextResult> {
    return this.requestRawText(
      Endpoints.TRANSCRIBE,
      () => ({ body: JSON.stringify({ ...input, response: 'raw' }), contentType: 'application/json' }),
      opts
    );
  }

  transcribeFile(
    file: FileUpload,
    input: Omit<TranscribeAudioRequest, 'audio_url' | 'audio_b64' | 'response'> = {},
    opts?: CallOptions
  ): Promise<TranscribeAudioResponse> {
    return this.requestMultipartJson(Endpoints.TRANSCRIBE, 'file', file, { ...input, response: 'json' }, opts);
  }

  transcribeFileRaw(
    file: FileUpload,
    input: Omit<TranscribeAudioRequest, 'audio_url' | 'audio_b64' | 'response' | 'response_format'> & { response_format?: 'text' | 'srt' | 'vtt' } = {},
    opts?: CallOptions
  ): Promise<RawTextResult> {
    return this.requestRawText(
      Endpoints.TRANSCRIBE,
      () => ({ body: buildMultipartForm('file', file, { ...input, response: 'raw' }) }),
      opts
    );
  }

  generateImage(input: GenerateImageRequest, opts?: CallOptions): Promise<GenerateImageResponse> {
    return this.requestJson('POST', Endpoints.IMAGE_GENERATE, { ...input, response: 'json' }, opts);
  }

  generateImageBinary(input: GenerateImageRequest, opts?: CallOptions): Promise<BinaryResult> {
    return this.requestBinary('POST', Endpoints.IMAGE_GENERATE, { ...input, response: 'binary' }, opts);
  }

  getWebhookSecret(opts?: CallOptions): Promise<WebhookSecretResponse> {
    return this.requestJson('GET', Endpoints.WEBHOOK_SECRET, undefined, opts);
  }

  rotateWebhookSecret(opts?: CallOptions): Promise<RotateWebhookSecretResponse> {
    return this.requestJson('POST', Endpoints.WEBHOOK_SECRET_ROTATE, {}, opts);
  }

  testWebhook(
    webhookUrl: string,
    opts?: CallOptions & { webhook_format?: WebhookFormat }
  ): Promise<TestWebhookResponse> {
    const { webhook_format, ...callOpts } = opts ?? {};
    return this.requestJson(
      'POST',
      Endpoints.WEBHOOK_TEST,
      { webhook_url: webhookUrl, ...(webhook_format ? { webhook_format } : {}) },
      callOpts
    );
  }

  listWebhookDeliveries(limit = 25, opts?: CallOptions): Promise<ListWebhookDeliveriesResponse> {
    return this.requestJson('GET', `${Endpoints.WEBHOOK_DELIVERIES}?limit=${Math.min(100, Math.max(1, Math.floor(limit)))}`, undefined, opts);
  }
}
