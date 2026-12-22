import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { createRequire } from 'node:module';
import { AspectRatio, FluxModel, SporkClient, SporkApiError, SporkError, SporkNetworkError, SporkTimeoutError, Tool, constructWebhookEvent, verifyWebhookSignature } from '../dist/index.js';

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'x-request-id': 'req_test_1', ...headers },
  });
}

test('1. sends Bearer auth, SDK header, Idempotency-Key, and redirect: manual', async () => {
  let captured;
  const client = new SporkClient({
    apiKey: 'spork_live_abc123',
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return jsonResponse({ job_id: 'job_1', status: 'succeeded', credits_used: 1, url: 'https://cdn.spork.run/1.png' });
    },
  });

  const job = await client.screenshot({ url: 'https://example.com', viewport_preset: 'desktop' }, { idempotencyKey: 'idem-001' });
  assert.equal(job.job_id, 'job_1');
  assert.equal(captured.init.redirect, 'manual');
  assert.equal(captured.init.headers.Authorization, 'Bearer spork_live_abc123');
  assert.equal(captured.init.headers['Idempotency-Key'], 'idem-001');
  assert.match(captured.init.headers['X-Spork-SDK'], /^spork-js\//);
});

test('2. reads SPORK_API_KEY from env when omitted', async () => {
  const prev = process.env.SPORK_API_KEY;
  process.env.SPORK_API_KEY = 'spork_live_from_env';
  try {
    let auth;
    const client = new SporkClient({
      fetchImpl: async (_url, init) => {
        auth = init.headers.Authorization;
        return jsonResponse({ account_id: 'acct_1', tier: 'paid', total_available_credits: 100 });
      },
    });
    await client.getBalance();
    assert.equal(auth, 'Bearer spork_live_from_env');
  } finally {
    if (prev === undefined) delete process.env.SPORK_API_KEY;
    else process.env.SPORK_API_KEY = prev;
  }
});

test('3. retries 429 with IDENTICAL Idempotency-Key across attempts', async () => {
  const keys = [];
  const client = new SporkClient({
    apiKey: 'spork_live_abc123',
    autoIdempotencyKey: true,
    maxRetries: 2,
    fetchImpl: async (_url, init) => {
      keys.push(init.headers['Idempotency-Key']);
      if (keys.length === 1) {
        return jsonResponse({ error: 'concurrency_limit_exceeded', message: 'Busy' }, 429, { 'retry-after': '0' });
      }
      return jsonResponse({ job_id: 'job_2', status: 'succeeded', markdown: '# Hello', credits_used: 1 });
    },
  });

  const res = await client.urlToMarkdown({ url: 'https://example.com' });
  assert.equal(res.markdown, '# Hello');
  assert.equal(keys.length, 2);
  assert.ok(keys[0] && keys[0] === keys[1], 'auto Idempotency-Key must be identical across retries');
});

test('4. bails out immediately when 429 Retry-After exceeds 30s', async () => {
  let calls = 0;
  const client = new SporkClient({
    apiKey: 'spork_live_abc123',
    autoIdempotencyKey: true,
    maxRetries: 3,
    fetchImpl: async () => {
      calls++;
      return jsonResponse({ error: 'rate_limit_exceeded', message: 'Slow down' }, 429, { 'retry-after': '60' });
    },
  });

  await assert.rejects(
    () => client.urlToMarkdown({ url: 'https://example.com' }),
    (err) => err instanceof SporkApiError && err.isRateLimited && err.isRetryable && err.retryAfterSeconds === 60
  );
  assert.equal(calls, 1);
});

test('5. never retries non-idempotent POST on 503 and exposes queue error helpers', async () => {
  let calls = 0;
  const client = new SporkClient({
    apiKey: 'spork_live_abc123',
    maxRetries: 2,
    fetchImpl: async () => {
      calls++;
      if (calls === 1) {
        return jsonResponse({ error: 'service_unavailable', message: 'Upstream busy' }, 503);
      }
      return jsonResponse({ error: 'insufficient_credits', message: 'Top up' }, 402);
    },
  });

  // 503 is retryable, but POST without Idempotency-Key MUST NOT retry even with maxRetries=2
  await assert.rejects(
    () => client.htmlToPdf({ html: '<h1>Hi</h1>' }),
    (err) => err instanceof SporkApiError && err.status === 503 && err.isRetryable && !err.isRateLimited && !err.isInsufficientCredits
  );
  assert.equal(calls, 1);

  // 402 exposes isInsufficientCredits and is never retryable
  await assert.rejects(
    () => client.htmlToPdf({ html: '<h1>Hi</h1>' }),
    (err) => err instanceof SporkApiError && err.status === 402 && err.isInsufficientCredits && !err.isRetryable && !err.isRateLimited
  );
  assert.equal(calls, 2);
});

test('6. handles HTML 502 error page and non-JSON 200 cleanly', async () => {
  const client502 = new SporkClient({
    apiKey: 'spork_live_abc123',
    maxRetries: 0,
    fetchImpl: async () => new Response('<html>502 Bad Gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } }),
  });

  await assert.rejects(
    () => client502.getBalance(),
    (err) => err instanceof SporkApiError && err.status === 502 && err.code === 'http_502' && err.isRetryable
  );

  const clientHtml200 = new SporkClient({
    apiKey: 'spork_live_abc123',
    maxRetries: 0,
    fetchImpl: async () => new Response('<html>not json</html>', { status: 200, headers: { 'content-type': 'text/html' } }),
  });

  await assert.rejects(
    () => clientHtml200.getBalance(),
    (err) => err instanceof SporkApiError && err.status === 200 && err.code === 'invalid_response'
  );
});

test('7. multipart file upload for bg-remove, image-transform, and transcribe', async () => {
  const seen = [];
  const client = new SporkClient({
    apiKey: 'spork_live_abc123',
    fetchImpl: async (url, init) => {
      assert.ok(init.body instanceof FormData, 'expected FormData body');
      const entries = Object.fromEntries(init.body.entries());
      seen.push({ url, keys: Object.keys(entries).sort(), response: entries.response });
      return jsonResponse({ job_id: 'job_up', status: 'succeeded', text: 'hello', credits_used: 1 });
    },
  });

  const png = new Uint8Array([137, 80, 78, 71]);
  await client.removeBackgroundFile({ data: png, filename: 'shoe.png', contentType: 'image/png' }, { crop: true });
  await client.imageTransformFile({ data: png, filename: 'shoe.png', contentType: 'image/png' }, { format: 'webp', width: 800 });
  await client.transcribeFile({ data: new Uint8Array([0, 1, 2]), filename: 'clip.mp3', contentType: 'audio/mpeg' }, { response_format: 'srt' });

  assert.equal(seen[0].url, 'https://api.spork.run/v1/bg-remove');
  assert.ok(seen[0].keys.includes('image_file'));
  assert.equal(seen[1].url, 'https://api.spork.run/v1/image');
  assert.ok(seen[1].keys.includes('image_file'));
  assert.equal(seen[2].url, 'https://api.spork.run/v1/transcribe');
  assert.ok(seen[2].keys.includes('file'));
});

test('8. transcribeRaw and transcribeFileRaw return plain SRT/VTT text', async () => {
  const client = new SporkClient({
    apiKey: 'spork_live_abc123',
    fetchImpl: async () =>
      new Response('1\n00:00:00,000 --> 00:00:02,000\nHello world\n', {
        status: 200,
        headers: { 'content-type': 'application/x-subrip', 'x-job-id': 'job_srt', 'x-credits-charged': '1' },
      }),
  });

  const raw = await client.transcribeRaw({ audio_url: 'https://example.com/a.mp3', response_format: 'srt' });
  assert.ok(raw.text.includes('Hello world'));
  assert.equal(raw.jobId, 'job_srt');
  assert.equal(raw.creditsCharged, 1);

  const fileRaw = await client.transcribeFileRaw(
    { data: new Uint8Array([1, 2, 3]), filename: 'a.mp3' },
    { response_format: 'srt' }
  );
  assert.ok(fileRaw.text.includes('Hello world'));
});

test('9. returns binary bytes and metadata headers on binary calls', async () => {
  const bytes = new Uint8Array([137, 80, 78, 71]);
  const client = new SporkClient({
    apiKey: 'spork_live_abc123',
    fetchImpl: async () =>
      new Response(bytes, {
        status: 200,
        headers: { 'content-type': 'image/png', 'x-job-id': 'job_bin_1', 'x-credits-charged': '3', 'x-result-url': '' },
      }),
  });

  const out = await client.generateImageBinary({
    prompt: 'minimalist coffee mug',
    aspect_ratio: AspectRatio.R_16_9,
    model: FluxModel.KLEIN_4B,
    transparent_background: true,
    store: false,
  });
  assert.deepEqual(Array.from(out.bytes), [137, 80, 78, 71]);
  assert.equal(out.jobId, 'job_bin_1');
  assert.equal(out.creditsCharged, 3);
});

test('10. batch preserves order, bounds concurrency, and surfaces errors', async () => {
  const client = new SporkClient({ apiKey: 'spork_live_abc123', fetchImpl: async () => jsonResponse({}) });
  let inFlight = 0;
  let maxSeen = 0;
  const out = await client.batch(
    [1, 2, 3, 4, 5, 6],
    async (n) => {
      inFlight++;
      maxSeen = Math.max(maxSeen, inFlight);
      await new Promise((r) => setTimeout(r, (7 - n) * 5));
      inFlight--;
      return n * 10;
    },
    { concurrency: 2 }
  );
  assert.deepEqual(out, [10, 20, 30, 40, 50, 60]);
  assert.ok(maxSeen <= 2);

  await assert.rejects(
    () => client.batch([1, 2, 3], async (n) => { if (n === 2) throw new Error('boom'); return n; }, { concurrency: 2 }),
    /boom/
  );
});

test('11. deleteJob percent-encodes jobId and listJobs builds query params', async () => {
  const seen = [];
  const client = new SporkClient({
    apiKey: 'spork_live_abc123',
    fetchImpl: async (url, init) => {
      seen.push(`${init.method} ${url}`);
      return jsonResponse({ purged: true, job_id: 'job/99', r2_deleted: true, jobs: [], next_cursor: null });
    },
  });
  await client.listJobs({ limit: 10, tool: Tool.SCREENSHOT, status: 'succeeded' });
  const purged = await client.deleteJob('job/99');
  assert.equal(purged.purged, true);
  assert.equal(seen[0], 'GET https://api.spork.run/v1/jobs?limit=10&tool=screenshot&status=succeeded');
  assert.equal(seen[1], 'DELETE https://api.spork.run/v1/jobs/job%2F99');
});

test('12. verifyWebhookSignature handles Standard Webhooks, rotated keys, UTF-8, DoS cap, and fuzz inputs', async () => {
  const rawKey = crypto.randomBytes(32);
  const secret = `whsec_${rawKey.toString('base64')}`;
  const id = 'dlv_0123456789abcdef01234567';
  const body = JSON.stringify({ event: 'job.succeeded', text: 'café 🚀 日本語' });
  const now = 1_760_000_000;
  const sig = crypto.createHmac('sha256', rawKey).update(`${id}.${now}.${body}`).digest('base64');
  const oldSig = crypto.randomBytes(32).toString('base64');
  const mkHeaders = (sigHeader, tsVal = String(now)) => ({
    'Webhook-Id': id,
    'Webhook-Timestamp': tsVal,
    'Webhook-Signature': sigHeader,
  });

  // Valid single, Fetch Headers instance, rotated multi-v1, & legacy whsec_spork_* UTF-8 fallback
  assert.equal(await verifyWebhookSignature(body, mkHeaders(`v1,${sig}`), secret, 300, now + 300), true);
  assert.equal(await verifyWebhookSignature(body, mkHeaders(`v1,${sig}`), secret, 300, now - 300), true);
  assert.equal(await verifyWebhookSignature(body, new Headers(mkHeaders(`v1,${sig}`)), secret, 300, now), true);
  assert.equal(await verifyWebhookSignature(body, mkHeaders(`v1,${oldSig} v1,${sig}`), secret, 300, now), true);
  const evt = await constructWebhookEvent(body, mkHeaders(`v1,${sig}`), secret, { toleranceSeconds: 300, nowSec: now });
  assert.equal(evt.event, 'job.succeeded');

  const legacySecret = 'whsec_spork_legacy_hex_secret';
  const legacySig = crypto.createHmac('sha256', legacySecret).update(`${id}.${now}.${body}`).digest('base64');
  assert.equal(await verifyWebhookSignature(body, mkHeaders(`v1,${legacySig}`), legacySecret, 300, now), true);

  // Exact boundary expiry (+301 / -301) & tampered body
  assert.equal(await verifyWebhookSignature(body, mkHeaders(`v1,${sig}`), secret, 300, now + 301), false);
  assert.equal(await verifyWebhookSignature(body, mkHeaders(`v1,${sig}`), secret, 300, now - 301), false);
  assert.equal(await verifyWebhookSignature(`${body} `, mkHeaders(`v1,${sig}`), secret, 300, now), false);

  // >5 signature DoS cap ignores 6th signature
  const many = Array.from({ length: 5 }, () => `v1,${oldSig}`).join(' ');
  assert.equal(await verifyWebhookSignature(body, mkHeaders(`${many} v1,${sig}`), secret, 300, now), false);
  // Fuzz 200 malformed headers
  for (let i = 0; i < 200; i++) {
    const fuzz = crypto.randomBytes((i % 48) + 1).toString('base64');
    assert.equal(await verifyWebhookSignature(body, mkHeaders(fuzz), secret, 300, now), false);
  }
});

test('13. refuses 302 redirects and never leaks Authorization header', async () => {
  let trapHits = 0;
  const trap = http.createServer((_req, res) => {
    trapHits++;
    res.end('leaked');
  });
  await new Promise((r) => trap.listen(0, '127.0.0.1', r));
  const trapPort = trap.address().port;

  let redirectHits = 0;
  const srv = http.createServer((_req, res) => {
    redirectHits++;
    res.statusCode = 302;
    res.setHeader('Location', `http://127.0.0.1:${trapPort}/steal`);
    res.end('Found');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const srvPort = srv.address().port;

  try {
    const client = new SporkClient({ apiKey: 'spork_live_secret', baseUrl: `http://127.0.0.1:${srvPort}`, maxRetries: 2 });
    await assert.rejects(
      () => client.getBalance(),
      (err) => err instanceof SporkApiError && err.status === 302
    );
    assert.equal(trapHits, 0);
    assert.equal(redirectHits, 1);
  } finally {
    await new Promise((r) => trap.close(r));
    await new Promise((r) => srv.close(r));
  }
});

test('14. batch stops pulling items on first failure, batchSettled preserves partial results, and CJS require works', async () => {
  const client = new SporkClient({ apiKey: 'spork_live_abc', fetchImpl: async () => jsonResponse({}) });
  const started = [];
  await assert.rejects(
    () =>
      client.batch(
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
        async (n) => {
          started.push(n);
          if (n === 1) throw new Error('stop_early');
          await new Promise((r) => setTimeout(r, 15));
          return n;
        },
        { concurrency: 2 }
      ),
    /stop_early/
  );
  // Only items 1 and 2 could have started before item 1 rejected; items 3..10 must NOT run
  assert.ok(started.length <= 3, `batch leaked workers and ran ${started.length} items: ${started}`);

  const settled = await client.batchSettled(
    [1, 2, 3],
    async (n) => {
      if (n === 2) throw new Error('bad_item');
      return n * 10;
    },
    { concurrency: 2 }
  );
  assert.equal(settled[0].status, 'fulfilled');
  assert.equal(settled[0].value, 10);
  assert.equal(settled[1].status, 'rejected');
  assert.equal(settled[2].status, 'fulfilled');
  assert.equal(settled[2].value, 30);

  // Detached fetch `this` check (Cloudflare Workers / browser Illegal invocation guard)
  let capturedThis = 'unset';
  const strictFetch = async function () {
    capturedThis = this;
    return jsonResponse({ balance_credits: 10 });
  };
  const c2 = new SporkClient({ apiKey: 'spork_live_abc', fetchImpl: strictFetch });
  await c2.getBalance();
  assert.equal(capturedThis, undefined, 'fetchImpl must not be invoked with this === SporkClient');

  // constructWebhookEvent accepts Uint8Array + options object
  const rawKey = crypto.randomBytes(32);
  const secret = `whsec_${rawKey.toString('base64')}`;
  const id = 'dlv_evt_42';
  const now = 1_760_000_000;
  const payload = JSON.stringify({
    id,
    event: 'job.succeeded',
    timestamp: '2025-10-09T08:53:20.000Z',
    data: { job_id: 'job_42', status: 'succeeded', url: 'https://cdn.sporkrun.com/r/job_42.png', credits_used: 2, latency_ms: 812 },
  });
  const sig = crypto.createHmac('sha256', rawKey).update(`${id}.${now}.${payload}`).digest('base64');
  const evt = await constructWebhookEvent(
    new TextEncoder().encode(payload),
    { 'webhook-id': id, 'webhook-timestamp': String(now), 'webhook-signature': `v1,${sig}` },
    secret,
    { nowSec: now }
  );
  assert.equal(evt.id, id);
  assert.equal(evt.data?.job_id, 'job_42');
  assert.equal(evt.data?.latency_ms, 812);
  assert.equal(evt.job_id, 'job_42', 'data.job_id is copied to the top level');
  assert.equal(evt.url, 'https://cdn.sporkrun.com/r/job_42.png');
  assert.equal(evt.credits_used, 2);
  await assert.rejects(() => constructWebhookEvent(payload, undefined, secret), SporkError);

  // Dual CJS build check
  const req = createRequire(import.meta.url);
  const cjs = req('../dist/cjs/index.js');
  assert.equal(typeof cjs.SporkClient, 'function');
  assert.equal(typeof cjs.batchSettled, 'function');
});

test('15. Ephyra parity: 503 huge Retry-After bails immediately, strict webhook t=, and CRLF apiKey/baseUrl guards', async () => {
  // Constructor rejects control chars in apiKey and baseUrl
  assert.throws(() => new SporkClient({ apiKey: 'spork_live_abc\r\nX-Evil: 1' }), /control characters/i);
  assert.throws(() => new SporkClient({ apiKey: 'spork_live_abc\0null' }), /control characters/i);
  assert.throws(() => new SporkClient({ apiKey: 'spork_live_abc', baseUrl: 'https://api.spork.run\r\n' }), /control characters/i);

  // 503 with Retry-After > 30s must bail immediately on attempt 1 without sleeping
  let calls = 0;
  const start = Date.now();
  const c503 = new SporkClient({
    apiKey: 'spork_live_abc',
    maxRetries: 2,
    fetchImpl: async () => {
      calls++;
      return new Response(JSON.stringify({ error: 'service_maintenance', message: 'maintenance' }), {
        status: 503,
        headers: { 'content-type': 'application/json', 'retry-after': '86400' },
      });
    },
  });
  await assert.rejects(
    () => c503.getBalance(),
    (err) => err instanceof SporkApiError && err.status === 503 && err.retryAfterSeconds === 86400
  );
  assert.equal(calls, 1, '503 with Retry-After > 30 must not retry');
  assert.ok(Date.now() - start < 2000, '503 with Retry-After > 30 must not sleep');

  // Strict webhook-timestamp: reject missing id, malformed ts, + prefix, and unsafe integer
  const rawKey = crypto.randomBytes(32);
  const secret = `whsec_${rawKey.toString('base64')}`;
  const id = 'dlv_strict_1';
  const now = 1_760_000_000;
  const body = '{"event":"job.succeeded"}';
  const sig = crypto.createHmac('sha256', rawKey).update(`${id}.${now}.${body}`).digest('base64');
  assert.equal(await verifyWebhookSignature(body, { 'webhook-id': '', 'webhook-timestamp': String(now), 'webhook-signature': `v1,${sig}` }, secret, 300, now), false);
  assert.equal(await verifyWebhookSignature(body, { 'webhook-id': id, 'webhook-timestamp': 'bad', 'webhook-signature': `v1,${sig}` }, secret, 300, now), false);
  assert.equal(await verifyWebhookSignature(body, { 'webhook-id': id, 'webhook-timestamp': `+${now}`, 'webhook-signature': `v1,${sig}` }, secret, 300, now), false);
  assert.equal(await verifyWebhookSignature(body, { 'webhook-id': id, 'webhook-timestamp': '99999999999999999999', 'webhook-signature': `v1,${sig}` }, secret, 300, now), false);

  // v0.2.0 hardening: binary Uint8Array exact bytes, control-char webhook-id, >4096 sig header, and client secret redaction
  const binBody = new Uint8Array([0xef, 0xbb, 0xbf, 0x80, 0xff, 0x7b, 0x7d]);
  const binSig = crypto
    .createHmac('sha256', rawKey)
    .update(Buffer.concat([Buffer.from(`${id}.${now}.`, 'utf8'), Buffer.from(binBody)]))
    .digest('base64');
  assert.equal(await verifyWebhookSignature(binBody, { 'webhook-id': id, 'webhook-timestamp': String(now), 'webhook-signature': `v1,${binSig}` }, secret, 300, now), true);
  assert.equal(await verifyWebhookSignature(body, { 'webhook-id': 'dlv_bad id', 'webhook-timestamp': String(now), 'webhook-signature': `v1,${sig}` }, secret, 300, now), false);
  assert.equal(await verifyWebhookSignature(body, { 'webhook-id': id, 'webhook-timestamp': String(now), 'webhook-signature': `v1,${sig} ${'x'.repeat(4100)}` }, secret, 300, now), false);
  const redactedClient = new SporkClient({ apiKey: 'spork_live_never_leak_js', fetchImpl: async () => jsonResponse({}) });
  assert.ok(!JSON.stringify(redactedClient).includes('spork_live_never_leak_js'));
  assert.ok(!String(redactedClient[Symbol.for('nodejs.util.inspect.custom')]()).includes('spork_live_never_leak_js'));
});

test('16. binary + raw results expose X-Credits-Remaining, Idempotent-Replayed and X-Result-Url', async () => {
  const client = new SporkClient({
    apiKey: 'spork_live_abc123',
    fetchImpl: async (_url, init) => {
      const isRaw = String(init.headers.Accept).startsWith('text/');
      return new Response(isRaw ? 'hello' : new Uint8Array([1, 2]), {
        status: 200,
        headers: {
          'content-type': isRaw ? 'text/plain' : 'image/png',
          'x-job-id': 'job_h',
          'x-credits-charged': '2',
          'x-credits-remaining': '998',
          'x-result-url': 'https://api.spork.run/r/abc',
          'idempotent-replayed': 'true',
          'x-partial-load': 'true',
        },
      });
    },
  });
  const bin = await client.screenshotBinary({ url: 'https://example.com' });
  assert.equal(bin.creditsRemaining, 998);
  assert.equal(bin.idempotentReplay, true);
  assert.equal(bin.partialLoad, true);
  assert.equal(bin.resultUrl, 'https://api.spork.run/r/abc');
  const raw = await client.transcribeRaw({ audio_url: 'https://example.com/a.mp3' });
  assert.equal(raw.creditsRemaining, 998);
  assert.equal(raw.idempotentReplay, true);
  assert.equal(raw.resultUrl, 'https://api.spork.run/r/abc');

  const bare = new SporkClient({
    apiKey: 'spork_live_abc123',
    fetchImpl: async () => new Response(new Uint8Array([1]), { status: 200, headers: { 'content-type': 'image/png', 'x-job-id': 'job_d' } }),
  });
  const dl = await bare.downloadJob('job_d');
  assert.equal(dl.creditsCharged, 0);
  assert.equal(dl.creditsRemaining, null);
  assert.equal(dl.idempotentReplay, false);
  assert.equal(dl.partialLoad, false);
  assert.equal(dl.resultUrl, null);
});

test('17. transcribeRaw defaults response_format to text so the Accept header cannot force VTT', async () => {
  const bodies = [];
  const client = new SporkClient({
    apiKey: 'spork_live_abc123',
    fetchImpl: async (_url, init) => {
      bodies.push(init.body instanceof FormData ? Object.fromEntries(init.body.entries()) : JSON.parse(init.body));
      return new Response('hi', { status: 200, headers: { 'content-type': 'text/plain' } });
    },
  });
  await client.transcribeRaw({ audio_url: 'https://example.com/a.mp3' });
  await client.transcribeRaw({ audio_url: 'https://example.com/a.mp3', response_format: 'vtt' });
  await client.transcribeFileRaw({ data: new Uint8Array([1]), filename: 'a.mp3' });
  assert.equal(bodies[0].response_format, 'text');
  assert.equal(bodies[0].response, 'raw');
  assert.equal(bodies[1].response_format, 'vtt');
  assert.equal(bodies[2].response_format, 'text');
});

test('18. multipart uploads carry bg_image_file and watermark_file as files', async () => {
  const forms = [];
  const client = new SporkClient({
    apiKey: 'spork_live_abc123',
    fetchImpl: async (_url, init) => {
      forms.push(init.body);
      return jsonResponse({ job_id: 'job_mp', status: 'succeeded', credits_used: 1 });
    },
  });
  const png = { data: new Uint8Array([137, 80, 78, 71]), filename: 'a.png', contentType: 'image/png' };
  await client.removeBackgroundFile(png, { bg_image_file: { data: new Uint8Array([9]), filename: 'bg.jpg', contentType: 'image/jpeg' }, crop: true });
  await client.imageTransformFile(png, { watermark_file: { data: new Uint8Array([8]), filename: 'wm.png' }, watermark_position: 'tile' });
  await client.imageTransformFile(png, { format: 'webp' });

  const bg = forms[0].get('bg_image_file');
  assert.ok(bg instanceof Blob);
  assert.equal(bg.name, 'bg.jpg');
  assert.equal(bg.type, 'image/jpeg');
  assert.equal(forms[0].get('crop'), 'true');
  const wm = forms[1].get('watermark_file');
  assert.ok(wm instanceof Blob);
  assert.equal(wm.name, 'wm.png');
  assert.equal(forms[1].get('watermark_position'), 'tile');
  assert.equal(forms[2].has('watermark_file'), false);
});

test('19. body-read timeout/socket failures map to SporkTimeoutError/SporkNetworkError, not invalid_response', async () => {
  const failingBody = (name) =>
    new Response(
      new ReadableStream({
        start(controller) {
          const err = new Error('body failed');
          err.name = name;
          controller.error(err);
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  const timeoutClient = new SporkClient({ apiKey: 'spork_live_abc123', fetchImpl: async () => failingBody('TimeoutError') });
  await assert.rejects(() => timeoutClient.getBalance(), (err) => err instanceof SporkTimeoutError && err instanceof SporkError);
  await assert.rejects(() => timeoutClient.screenshotBinary({ url: 'https://example.com' }), SporkTimeoutError);

  const resetClient = new SporkClient({ apiKey: 'spork_live_abc123', fetchImpl: async () => failingBody('Error') });
  await assert.rejects(() => resetClient.getBalance(), SporkNetworkError);

  // Caller aborts still surface the caller's own reason.
  const ac = new AbortController();
  const reason = new Error('user cancelled');
  const abortClient = new SporkClient({
    apiKey: 'spork_live_abc123',
    fetchImpl: async () => {
      ac.abort(reason);
      return failingBody('AbortError');
    },
  });
  await assert.rejects(() => abortClient.getBalance({ signal: ac.signal }), (err) => err.name === 'AbortError' && !(err instanceof SporkError));
});

test('20. timeout still applies with a caller signal when AbortSignal.any is unavailable', async () => {
  const original = AbortSignal.any;
  AbortSignal.any = undefined;
  // AbortSignal.timeout timers are unref'd; keep the event loop alive while the fake fetch waits.
  const keepAlive = setInterval(() => {}, 1_000);
  try {
    const client = new SporkClient({
      apiKey: 'spork_live_abc123',
      timeoutMs: 1_000,
      maxRetries: 0,
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
        }),
    });
    const ac = new AbortController();
    await assert.rejects(() => client.getBalance({ signal: ac.signal }), SporkTimeoutError);

    const ac2 = new AbortController();
    const p = client.getBalance({ signal: ac2.signal });
    const reason = new Error('stop');
    ac2.abort(reason);
    await assert.rejects(() => p, (err) => err === reason);
  } finally {
    clearInterval(keepAlive);
    AbortSignal.any = original;
  }
});

test('21. job id path segments reject empty / dot segments and percent-encode the rest', async () => {
  const urls = [];
  const client = new SporkClient({
    apiKey: 'spork_live_abc123',
    fetchImpl: async (url) => {
      urls.push(url);
      return jsonResponse({ job_id: 'x', tool: 'screenshot', variant: null, status: 'succeeded', credits_used: 1 });
    },
  });
  for (const bad of ['', '.', '..']) {
    await assert.rejects(() => client.getJob(bad), TypeError);
    await assert.rejects(() => client.deleteJob(bad), TypeError);
    await assert.rejects(() => client.downloadJob(bad), TypeError);
  }
  await client.getJob('a/b?c');
  assert.equal(urls[0], 'https://api.spork.run/v1/jobs/a%2Fb%3Fc');
});

test('22. billing checkout, portal and subscriptions hit the right endpoints and never retry POSTs', async () => {
  const calls = [];
  const client = new SporkClient({
    apiKey: 'spork_live_abc123',
    autoIdempotencyKey: true,
    fetchImpl: async (url, init) => {
      calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined, idem: init.headers['Idempotency-Key'] });
      if (url.endsWith('/checkout') && calls.length === 1) return jsonResponse({ error: 'upstream' }, 503);
      if (url.endsWith('/checkout')) return jsonResponse({ checkout_url: 'https://checkout.stripe.com/x', session_id: 'cs_1', pack_id: '2k', credits: 2000, price_usd: 10 });
      if (url.endsWith('/portal')) return jsonResponse({ portal_url: 'https://billing.stripe.com/p' });
      return jsonResponse({ subscriptions: [] });
    },
  });
  const input = { pack_id: '2k', success_url: 'https://app.example/ok', cancel_url: 'https://app.example/cancel' };
  await assert.rejects(() => client.createBillingCheckout(input), (err) => err instanceof SporkApiError && err.status === 503);
  assert.equal(calls.length, 1, 'checkout POST must not be retried');
  assert.equal(calls[0].idem, undefined);
  const co = await client.createBillingCheckout(input);
  assert.equal(co.checkout_url, 'https://checkout.stripe.com/x');
  assert.deepEqual(calls[1].body, input);
  const portal = await client.createBillingPortal({ return_url: 'https://app.example' });
  assert.equal(portal.portal_url, 'https://billing.stripe.com/p');
  assert.equal(calls[2].url, 'https://api.spork.run/v1/billing/portal');
  const subs = await client.listBillingSubscriptions();
  assert.deepEqual(subs.subscriptions, []);
  assert.equal(calls[3].url, 'https://api.spork.run/v1/billing/subscriptions');
  assert.equal(calls[3].method, 'GET');
});
