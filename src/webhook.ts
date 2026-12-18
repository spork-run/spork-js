import { SporkError } from './errors.js';

export const WEBHOOK_SIGNATURE_HEADER = 'x-spork-signature';

export interface VerifyWebhookOptions {
  /** Max allowed clock skew in seconds. Default 300. */
  toleranceSeconds?: number;
  /** Override current unix timestamp in seconds (testing). */
  nowSec?: number;
}

export interface WebhookEvent {
  event: 'job.succeeded' | 'webhook.test' | (string & {});
  job_id?: string;
  tool?: string;
  status?: string;
  url?: string | null;
  expires_at?: string | null;
  credits_used?: number;
  [key: string]: unknown;
}

function toRawBodyString(rawBody: string | Uint8Array | ArrayBuffer): string {
  if (typeof rawBody === 'string') return rawBody;
  const view = rawBody instanceof ArrayBuffer ? new Uint8Array(rawBody) : rawBody;
  return new TextDecoder().decode(view);
}

/**
 * Verify an X-Spork-Signature header (`t=<unix>,v1=<hex>`) in constant time.
 */
export async function verifyWebhookSignature(
  rawBody: string | Uint8Array | ArrayBuffer,
  signatureHeader: string | null | undefined,
  webhookSecret: string | null | undefined,
  toleranceOrOptions: number | VerifyWebhookOptions = 300,
  nowSecArg?: number
): Promise<boolean> {
  if (!signatureHeader || !webhookSecret) return false;
  const toleranceSeconds =
    typeof toleranceOrOptions === 'number'
      ? toleranceOrOptions
      : (toleranceOrOptions.toleranceSeconds ?? 300);
  const nowSec =
    typeof toleranceOrOptions === 'number'
      ? (nowSecArg ?? Math.floor(Date.now() / 1000))
      : (toleranceOrOptions.nowSec ?? Math.floor(Date.now() / 1000));

  let ts: number | null = null;
  const signatures: string[] = [];

  for (const part of signatureHeader.split(',')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k === 't') {
      if (ts !== null || !/^[0-9]+$/.test(v)) return false;
      const parsed = Number(v);
      if (!Number.isSafeInteger(parsed) || parsed <= 0) return false;
      ts = parsed;
    } else if (k === 'v1' && /^[0-9a-f]{64}$/i.test(v) && signatures.length < 5) {
      signatures.push(v.toLowerCase());
    }
  }
  if (!ts || signatures.length === 0) return false;
  if (!Number.isFinite(toleranceSeconds) || toleranceSeconds < 0 || !Number.isFinite(nowSec)) return false;
  if (Math.abs(nowSec - ts) > toleranceSeconds) return false;

  const bodyStr = toRawBodyString(rawBody);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(webhookSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${ts}.${bodyStr}`));
  const expected = Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');

  return signatures.some((sigHex) => {
    if (expected.length !== sigHex.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sigHex.charCodeAt(i);
    return diff === 0;
  });
}

/**
 * Verify X-Spork-Signature and parse the JSON WebhookEvent payload.
 * Throws SporkError if the signature is invalid or the body is not valid JSON.
 */
export async function constructWebhookEvent(
  rawBody: string | Uint8Array | ArrayBuffer,
  signatureHeader: string | null | undefined,
  webhookSecret: string | null | undefined,
  options?: VerifyWebhookOptions
): Promise<WebhookEvent> {
  const ok = await verifyWebhookSignature(rawBody, signatureHeader, webhookSecret, options ?? {});
  if (!ok) {
    throw new SporkError('Invalid or expired X-Spork-Signature header.');
  }
  try {
    const parsed = JSON.parse(toRawBodyString(rawBody)) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('non-object');
    }
    return parsed as WebhookEvent;
  } catch {
    throw new SporkError('Webhook payload is not a valid JSON object.');
  }
}
