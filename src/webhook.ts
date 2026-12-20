import { SporkError } from './errors.js';

export const WEBHOOK_ID_HEADER = 'webhook-id';
export const WEBHOOK_TIMESTAMP_HEADER = 'webhook-timestamp';
export const WEBHOOK_SIGNATURE_HEADER = 'webhook-signature';

export type WebhookHeaders =
  | Headers
  | Record<string, string | string[] | undefined>;

export interface VerifyWebhookOptions {
  /** Max allowed clock skew in seconds. Default 300. */
  toleranceSeconds?: number;
  /** Override current unix timestamp in seconds (testing). */
  nowSec?: number;
}

/** Event payload: the tool's JSON response for `job.succeeded`. */
export interface WebhookEventData {
  job_id?: string;
  tool?: string;
  status?: string;
  url?: string | null;
  expires_at?: string | null;
  credits_used?: number;
  credits_charged?: number;
  latency_ms?: number;
  [key: string]: unknown;
}

/**
 * Signed Spork webhook (`spork` format): `{ id, event, timestamp, data }`.
 * `constructWebhookEvent` also copies `data.job_id`, `tool`, `status`, `url`, `expires_at`
 * and `credits_used` onto the top level for convenience.
 */
export interface WebhookEvent {
  id?: string;
  event: 'job.succeeded' | 'webhook.test' | (string & {});
  timestamp?: string;
  data?: WebhookEventData;
  job_id?: string;
  tool?: string;
  status?: string;
  url?: string | null;
  expires_at?: string | null;
  credits_used?: number;
  [key: string]: unknown;
}

function toRawBodyBytes(rawBody: string | Uint8Array | ArrayBuffer): Uint8Array {
  if (typeof rawBody === 'string') return new TextEncoder().encode(rawBody);
  return rawBody instanceof ArrayBuffer ? new Uint8Array(rawBody) : rawBody;
}

function toRawBodyString(rawBody: string | Uint8Array | ArrayBuffer): string {
  if (typeof rawBody === 'string') return rawBody;
  const view = rawBody instanceof ArrayBuffer ? new Uint8Array(rawBody) : rawBody;
  return new TextDecoder().decode(view);
}

const MAX_WEBHOOK_ID_LENGTH = 256;
const MAX_SIGNATURE_HEADER_LENGTH = 4096;
const INVALID_WEBHOOK_ID_RE = /[\x00-\x20\x7f]/;

function getHeader(headers: WebhookHeaders | null | undefined, name: string): string | null {
  if (!headers) return null;
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    return headers.get(name);
  }
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers as Record<string, string | string[] | undefined>)) {
    if (k.toLowerCase() !== target) continue;
    if (Array.isArray(v)) return v[0] ?? null;
    return typeof v === 'string' ? v : null;
  }
  return null;
}

function decodeBase64Strict(b64: string): Uint8Array | null {
  if (!b64 || b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function decodeWebhookSecret(webhookSecret: string): Uint8Array {
  if (webhookSecret.startsWith('whsec_')) {
    const raw = webhookSecret.slice(6);
    const decoded = decodeBase64Strict(raw);
    if (decoded && decoded.length > 0) return decoded;
  }
  return new TextEncoder().encode(webhookSecret);
}

const HOISTED_FIELDS = ['job_id', 'tool', 'status', 'url', 'expires_at', 'credits_used'] as const;

function hoistWebhookData(evt: WebhookEvent): WebhookEvent {
  const data = evt.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return evt;
  for (const key of HOISTED_FIELDS) {
    if (evt[key] === undefined && data[key] !== undefined) {
      (evt as Record<string, unknown>)[key] = data[key];
    }
  }
  if (evt.credits_used === undefined && typeof data.credits_charged === 'number') {
    evt.credits_used = data.credits_charged;
  }
  return evt;
}

/**
 * Verify Standard Webhooks headers (`webhook-id`, `webhook-timestamp`, `webhook-signature`)
 * in constant time using HMAC-SHA256 over `${id}.${timestamp}.${rawBody}`.
 */
export async function verifyWebhookSignature(
  rawBody: string | Uint8Array | ArrayBuffer,
  headers: WebhookHeaders | null | undefined,
  webhookSecret: string | null | undefined,
  toleranceOrOptions: number | VerifyWebhookOptions = 300,
  nowSecArg?: number
): Promise<boolean> {
  if (!headers || !webhookSecret) return false;
  const webhookId = getHeader(headers, WEBHOOK_ID_HEADER)?.trim() ?? '';
  const webhookTs = getHeader(headers, WEBHOOK_TIMESTAMP_HEADER)?.trim() ?? '';
  const webhookSig = getHeader(headers, WEBHOOK_SIGNATURE_HEADER)?.trim() ?? '';
  if (!webhookId || !webhookTs || !webhookSig) return false;
  if (
    webhookId.length > MAX_WEBHOOK_ID_LENGTH ||
    INVALID_WEBHOOK_ID_RE.test(webhookId) ||
    webhookSig.length > MAX_SIGNATURE_HEADER_LENGTH
  ) {
    return false;
  }

  const toleranceSeconds =
    typeof toleranceOrOptions === 'number'
      ? toleranceOrOptions
      : (toleranceOrOptions.toleranceSeconds ?? 300);
  const nowSec =
    typeof toleranceOrOptions === 'number'
      ? (nowSecArg ?? Math.floor(Date.now() / 1000))
      : (toleranceOrOptions.nowSec ?? Math.floor(Date.now() / 1000));

  if (!/^[0-9]+$/.test(webhookTs)) return false;
  const ts = Number(webhookTs);
  if (!Number.isSafeInteger(ts) || ts <= 0) return false;
  if (!Number.isFinite(toleranceSeconds) || toleranceSeconds < 0 || !Number.isFinite(nowSec)) return false;
  if (Math.abs(nowSec - ts) > toleranceSeconds) return false;

  const signatures: Uint8Array[] = [];
  for (const part of webhookSig.split(/\s+/)) {
    const comma = part.indexOf(',');
    if (comma <= 0) continue;
    const version = part.slice(0, comma);
    const b64 = part.slice(comma + 1);
    if (version !== 'v1') continue;
    const decoded = decodeBase64Strict(b64);
    if (decoded && decoded.length === 32) {
      signatures.push(decoded);
      if (signatures.length >= 5) break;
    }
  }
  if (signatures.length === 0) return false;

  const prefixBytes = new TextEncoder().encode(`${webhookId}.${webhookTs}.`);
  const bodyBytes = toRawBodyBytes(rawBody);
  const signedBytes = new Uint8Array(prefixBytes.length + bodyBytes.length);
  signedBytes.set(prefixBytes, 0);
  signedBytes.set(bodyBytes, prefixBytes.length);

  const keyBytes = decodeWebhookSecret(webhookSecret);
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );

  for (const sigBytes of signatures) {
    if (await crypto.subtle.verify('HMAC', key, sigBytes as BufferSource, signedBytes)) {
      return true;
    }
  }
  return false;
}

/**
 * Verify Standard Webhooks headers (`webhook-id`, `webhook-timestamp`, `webhook-signature`)
 * and parse the JSON WebhookEvent payload.
 * Throws SporkError if the signature is invalid or the body is not valid JSON.
 */
export async function constructWebhookEvent(
  rawBody: string | Uint8Array | ArrayBuffer,
  headers: WebhookHeaders | null | undefined,
  webhookSecret: string | null | undefined,
  options?: VerifyWebhookOptions
): Promise<WebhookEvent> {
  const ok = await verifyWebhookSignature(rawBody, headers, webhookSecret, options ?? {});
  if (!ok) {
    throw new SporkError('Invalid or expired Standard Webhooks signature.');
  }
  try {
    const parsed = JSON.parse(toRawBodyString(rawBody)) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('non-object');
    }
    return hoistWebhookData(parsed as WebhookEvent);
  } catch {
    throw new SporkError('Webhook payload is not a valid JSON object.');
  }
}
