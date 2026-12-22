import { batch, batchSettled, type BatchOptions } from './batch.js';
import { DEFAULT_BASE_URL, Endpoints, type JobStatus, type Tool } from './constants.js';
import { SporkApiError, SporkNetworkError, SporkTimeoutError } from './errors.js';
import type {
  BillingPacksResponse,
  CreateBillingCheckoutRequest,
  CreateBillingCheckoutResponse,
  CreateBillingPortalRequest,
  CreateBillingPortalResponse,
  ListBillingSubscriptionsResponse,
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

export const SDK_VERSION = '0.3.0';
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

/** Fields for `removeBackgroundFile*`: every JSON option plus an optional uploaded background image. */
export type RemoveBackgroundFileInput = Omit<RemoveBackgroundRequest, 'image_url' | 'image_file_b64'> & {
  /** Background image to composite the cutout onto (multipart `bg_image_file`). */
  bg_image_file?: FileUpload;
};

/** Fields for `imageTransformFile*`: every JSON option plus an optional uploaded watermark image. */
export type TransformImageFileInput = Omit<TransformImageRequest, 'image_url' | 'image_file_b64'> & {
  /** Watermark image to overlay (multipart `watermark_file`). */
  watermark_file?: FileUpload;
};

export interface BinaryResult {
  bytes: Uint8Array;
  contentType: string;
  /** `X-Job-Id`. */
  jobId: string | null;
  /** `X-Credits-Charged` (0 when absent, e.g. on `downloadJob`). */
  creditsCharged: number;
  /** Signed 24h download URL from `X-Result-Url`; null when `store: false` or absent. */
  resultUrl: string | null;
  /** Spendable credits left after this call (`X-Credits-Remaining`); null when absent. */
  creditsRemaining: number | null;
  /** True when the server replayed a prior result for the same Idempotency-Key (`Idempotent-Replayed`). */
  idempotentReplay: boolean;
  /** True when the page was still loading at the wait limit (`X-Partial-Load`). */
  partialLoad: boolean;
}

export interface RawTextResult {
  text: string;
  contentType: string;
  jobId: string | null;
  creditsCharged: number;
  /** Signed 24h download URL from `X-Result-Url`; null when `store: false` or absent. */
  resultUrl: string | null;
  /** Spendable credits left after this call (`X-Credits-Remaining`); null when absent. */
  creditsRemaining: number | null;
  /** True when the server replayed a prior result for the same Idempotency-Key. */
  idempotentReplay: boolean;
}

/** Optional secondary files for multipart uploads, keyed by the server's form field name. */
type ExtraFiles = Record<string, FileUpload | undefined>;

function intHeader(res: Response, name: string): number | null {
  const raw = res.headers.get(name);
  if (raw === null || raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function resultHeaders(res: Response): Pick<BinaryResult, 'jobId' | 'creditsCharged' | 'resultUrl' | 'creditsRemaining' | 'idempotentReplay'> {
  const resultUrl = res.headers.get('x-result-url');
  return {
    jobId: res.headers.get('x-job-id'),
    creditsCharged: intHeader(res, 'x-credits-charged') ?? 0,
    resultUrl: resultUrl ? resultUrl : null,
    creditsRemaining: intHeader(res, 'x-credits-remaining'),
    idempotentReplay: (res.headers.get('idempotent-replayed') ?? '').toLowerCase() === 'true',
  };
}

/** Rejects ids that would collapse or escape the path segment (empty, "." or ".."). */
function pathSegment(name: string, value: string): string {
  if (typeof value !== 'string' || value === '' || value === '.' || value === '..') {
    throw new TypeError(`${name} must be a non-empty string.`);
  }
  return encodeURIComponent(value);
}

function isTimeoutLike(err: unknown): boolean {
  return err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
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
  // Node < 20.3 and older browsers lack AbortSignal.any: keep both the caller abort and the timeout.
  const controller = new AbortController();
  const forward = (source: AbortSignal) => () => controller.abort(source.reason);
  if (callerSignal.aborted) controller.abort(callerSignal.reason);
  else {
    callerSignal.addEventListener('abort', forward(callerSignal), { once: true });
    timeoutSignal.addEventListener('abort', forward(timeoutSignal), { once: true });
  }
  return controller.signal;
}

function toBlob(file: FileUpload): Blob {
  if (file.data instanceof Blob) return file.data;
  if (file.data instanceof ArrayBuffer) {
    return new Blob([file.data], { type: file.contentType ?? 'application/octet-stream' });
  }
  const copy = new Uint8Array(file.data.byteLength);
  copy.set(file.data);
  return new Blob([copy], { type: file.contentType ?? 'application/octet-stream' });
}

function buildMultipartForm(
  fieldName: string,
  file: FileUpload,
  fields?: Record<string, unknown>,
  extraFiles?: ExtraFiles
): FormData {
  const form = new FormData();
  form.append(fieldName, toBlob(file), file.filename);
  if (extraFiles) {
    for (const [k, extra] of Object.entries(extraFiles)) {
      if (extra) form.append(k, toBlob(extra), extra.filename);
    }
  }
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
        const isTimeout = isTimeoutLike(err);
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

  /**
   * Reads a response body under the same per-attempt deadline as the request. A deadline or
   * socket failure mid-body surfaces as SporkTimeoutError / SporkNetworkError (never as a bogus
   * invalid_response); a caller abort re-throws the caller's own reason untouched.
   */
  private async readBody<T>(read: () => Promise<T>, callerSignal?: AbortSignal): Promise<T> {
    try {
      return await read();
    } catch (err) {
      if (callerSignal?.aborted) throw err;
      if (isTimeoutLike(err)) {
        throw new SporkTimeoutError(`Spork API request timed out after ${this.timeoutMs}ms.`, { cause: err });
      }
      throw new SporkNetworkError(err instanceof Error ? err.message : 'Spork API network error.', { cause: err });
    }
  }

  private async parseJsonObject<T>(res: Response, callerSignal?: AbortSignal): Promise<T> {
    const text = await this.readBody(() => res.text(), callerSignal);
    try {
      const parsed = JSON.parse(text) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('non-object');
      return parsed as T;
    } catch {
      throw new SporkApiError(
        res.status,
        'invalid_response',
        'Non-JSON response on 2xx status.',
        res.headers.get('x-request-id'),
        {},
        parseRetryAfter(res.headers.get('retry-after')),
        text ? text.slice(0, 2_000) : null
      );
    }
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
    return this.parseJsonObject<T>(res, opts?.signal);
  }

  private async requestMultipartJson<T>(
    path: string,
    fileField: string,
    file: FileUpload,
    fields?: Record<string, unknown>,
    opts?: CallOptions,
    extraFiles?: ExtraFiles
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
      () => ({ method: 'POST', headers, body: buildMultipartForm(fileField, file, fields, extraFiles) }),
      canRetry,
      opts?.signal
    );
    if (!res.ok) throw await this.decodeError(res);
    return this.parseJsonObject<T>(res, opts?.signal);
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
    return {
      bytes: new Uint8Array(await this.readBody(() => res.arrayBuffer(), opts?.signal)),
      contentType: res.headers.get('content-type') ?? 'application/octet-stream',
      ...resultHeaders(res),
      partialLoad: (res.headers.get('x-partial-load') ?? '').toLowerCase() === 'true',
    };
  }

  private async requestMultipartBinary(
    path: string,
    fileField: string,
    file: FileUpload,
    fields?: Record<string, unknown>,
    opts?: CallOptions,
    extraFiles?: ExtraFiles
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
      () => ({ method: 'POST', headers, body: buildMultipartForm(fileField, file, fields, extraFiles) }),
      canRetry,
      opts?.signal
    );
    if (!res.ok) throw await this.decodeError(res);
    return {
      bytes: new Uint8Array(await this.readBody(() => res.arrayBuffer(), opts?.signal)),
      contentType: res.headers.get('content-type') ?? 'application/octet-stream',
      ...resultHeaders(res),
      partialLoad: (res.headers.get('x-partial-load') ?? '').toLowerCase() === 'true',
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
      text: await this.readBody(() => res.text(), opts?.signal),
      contentType: res.headers.get('content-type') ?? 'text/plain; charset=utf-8',
      ...resultHeaders(res),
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

  async getJob(jobId: string, opts?: CallOptions): Promise<GetJobResponse> {
    return this.requestJson('GET', `${Endpoints.JOBS}/${pathSegment('jobId', jobId)}`, undefined, opts);
  }

  async deleteJob(jobId: string, opts?: CallOptions): Promise<PurgeJobResponse> {
    return this.requestJson('DELETE', `${Endpoints.JOBS}/${pathSegment('jobId', jobId)}`, undefined, opts);
  }

  async downloadJob(jobId: string, opts?: CallOptions): Promise<BinaryResult> {
    return this.requestBinary('GET', `${Endpoints.JOBS}/${pathSegment('jobId', jobId)}/download`, undefined, opts);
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

  /** Multipart upload. Pass `bg_image_file` to composite onto an uploaded background image. */
  removeBackgroundFile(
    file: FileUpload,
    input: RemoveBackgroundFileInput = {},
    opts?: CallOptions
  ): Promise<RemoveBackgroundResponse> {
    const { bg_image_file, ...fields } = input;
    return this.requestMultipartJson(Endpoints.BG_REMOVE, 'image_file', file, { ...fields, response: 'json' }, opts, { bg_image_file });
  }

  /** Multipart upload returning raw image bytes. Pass `bg_image_file` to composite onto an uploaded background. */
  removeBackgroundFileBinary(
    file: FileUpload,
    input: RemoveBackgroundFileInput = {},
    opts?: CallOptions
  ): Promise<BinaryResult> {
    const { bg_image_file, ...fields } = input;
    return this.requestMultipartBinary(Endpoints.BG_REMOVE, 'image_file', file, { ...fields, response: 'binary' }, opts, { bg_image_file });
  }

  imageTransform(input: TransformImageRequest, opts?: CallOptions): Promise<TransformImageResponse> {
    return this.requestJson('POST', Endpoints.IMAGE, { ...input, response: 'json' }, opts);
  }

  imageTransformBinary(input: TransformImageRequest, opts?: CallOptions): Promise<BinaryResult> {
    return this.requestBinary('POST', Endpoints.IMAGE, { ...input, response: 'binary' }, opts);
  }

  /** Multipart upload. Pass `watermark_file` to overlay an uploaded watermark image. */
  imageTransformFile(
    file: FileUpload,
    input: TransformImageFileInput = {},
    opts?: CallOptions
  ): Promise<TransformImageResponse> {
    const { watermark_file, ...fields } = input;
    return this.requestMultipartJson(Endpoints.IMAGE, 'image_file', file, { ...fields, response: 'json' }, opts, { watermark_file });
  }

  /** Multipart upload returning raw image bytes. Pass `watermark_file` to overlay an uploaded watermark image. */
  imageTransformFileBinary(
    file: FileUpload,
    input: TransformImageFileInput = {},
    opts?: CallOptions
  ): Promise<BinaryResult> {
    const { watermark_file, ...fields } = input;
    return this.requestMultipartBinary(Endpoints.IMAGE, 'image_file', file, { ...fields, response: 'binary' }, opts, { watermark_file });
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
      () => ({
        body: JSON.stringify({ ...input, response_format: input.response_format ?? 'text', response: 'raw' }),
        contentType: 'application/json',
      }),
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
      () => ({
        body: buildMultipartForm('file', file, { ...input, response_format: input.response_format ?? 'text', response: 'raw' }),
      }),
      opts
    );
  }

  generateImage(input: GenerateImageRequest, opts?: CallOptions): Promise<GenerateImageResponse> {
    return this.requestJson('POST', Endpoints.IMAGE_GENERATE, { ...input, response: 'json' }, opts);
  }

  generateImageBinary(input: GenerateImageRequest, opts?: CallOptions): Promise<BinaryResult> {
    return this.requestBinary('POST', Endpoints.IMAGE_GENERATE, { ...input, response: 'binary' }, opts);
  }

  /**
   * Create a Stripe Checkout session for a one-time credit pack (`pack_id`) or a monthly plan
   * (`plan_id`) and return its `checkout_url`. Owner/billing credentials only; never retried.
   */
  createBillingCheckout(input: CreateBillingCheckoutRequest, opts?: CallOptions): Promise<CreateBillingCheckoutResponse> {
    return this.requestJson('POST', Endpoints.BILLING_CHECKOUT, input, opts);
  }

  /** Create a Stripe Billing Portal session (manage or cancel subscriptions, invoices). Owner/billing credentials only. */
  createBillingPortal(input: CreateBillingPortalRequest, opts?: CallOptions): Promise<CreateBillingPortalResponse> {
    return this.requestJson('POST', Endpoints.BILLING_PORTAL, input, opts);
  }

  /** List the workspace's monthly subscriptions. Owner/billing credentials only. */
  listBillingSubscriptions(opts?: CallOptions): Promise<ListBillingSubscriptionsResponse> {
    return this.requestJson('GET', Endpoints.BILLING_SUBSCRIPTIONS, undefined, opts);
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
