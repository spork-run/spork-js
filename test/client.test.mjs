import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { AspectRatio, FluxModel, SporkClient, SporkApiError, Tool, verifyWebhookSignature } from '../dist/index.js';

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'x-request-id': 'req_test_1', ...headers },
  });
}

test('sends Bearer auth, SDK header, Idempotency-Key, and redirect: error', async () => {
  let captured;
  const client = new SporkClient({
    apiKey: 'spork_live_abc123',
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return jsonResponse({
        job_id: 'job_1',
        status: 'succeeded',
        idempotent_replay: false,
        url: 'https://cdn.spork.run/job_1.png',
        expires_at: '2026-12-19T00:00:00Z',
        content_type: 'image/png',
        output_bytes: 1234,
        credits_used: 1,
        balance_remaining: 99,
        latency_ms: 420,
      });
    },
  });

  const job = await client.screenshot(
    { url: 'https://example.com', viewport_preset: 'desktop', block_banners: true },
    { idempotencyKey: 'idem-001' }
  );

  assert.equal(job.job_id, 'job_1');
  assert.equal(captured.url, 'https://api.spork.run/v1/screenshot');
  assert.equal(captured.init.redirect, 'error');
  assert.equal(captured.init.headers.Authorization, 'Bearer spork_live_abc123');
  assert.equal(captured.init.headers['Idempotency-Key'], 'idem-001');
  assert.match(captured.init.headers['X-Spork-SDK'], /^spork-js\//);
  assert.deepEqual(JSON.parse(captured.init.body), {
    url: 'https://example.com',
    viewport_preset: 'desktop',
    block_banners: true,
    response: 'json',
  });
});

test('retries 429 on idempotent tool POST with Retry-After and succeeds', async () => {
  let calls = 0;
  const client = new SporkClient({
    apiKey: 'spork_live_abc123',
    autoIdempotencyKey: true,
    maxRetries: 2,
    fetchImpl: async () => {
      calls++;
      if (calls === 1) {
        return jsonResponse({ error: 'concurrency_limit_exceeded', message: 'Busy' }, 429, { 'retry-after': '0' });
      }
      return jsonResponse({
        job_id: 'job_2',
        status: 'succeeded',
        idempotent_replay: false,
        markdown: '# Hello',
        url: null,
        expires_at: null,
        credits_used: 1,
        balance_remaining: 98,
        latency_ms: 200,
      });
    },
  });

  const res = await client.urlToMarkdown({ url: 'https://example.com' });
  assert.equal(calls, 2);
  assert.equal(res.markdown, '# Hello');
});

test('does NOT retry non-idempotent POST without Idempotency-Key', async () => {
  let calls = 0;
  const client = new SporkClient({
    apiKey: 'spork_live_abc123',
    maxRetries: 2,
    fetchImpl: async () => {
      calls++;
      return jsonResponse({ error: 'upstream_timeout', message: 'Timed out' }, 503);
    },
  });

  await assert.rejects(
    () => client.htmlToPdf({ html: '<h1>Hi</h1>' }),
    (err) => err instanceof SporkApiError && err.status === 503 && err.code === 'upstream_timeout'
  );
  assert.equal(calls, 1);
});

test('returns binary bytes and metadata headers on binary calls', async () => {
  const bytes = new Uint8Array([137, 80, 78, 71]);
  const client = new SporkClient({
    apiKey: 'spork_live_abc123',
    fetchImpl: async () =>
      new Response(bytes, {
        status: 200,
        headers: {
          'content-type': 'image/png',
          'x-job-id': 'job_bin_1',
          'x-credits-charged': '3',
          'x-result-url': '',
        },
      }),
  });

  const out = await client.generateImageBinary({
    prompt: 'minimalist coffee mug',
    aspect_ratio: '16:9',
    transparent_background: true,
    store: false,
  });

  assert.deepEqual(Array.from(out.bytes), [137, 80, 78, 71]);
  assert.equal(out.contentType, 'image/png');
  assert.equal(out.jobId, 'job_bin_1');
  assert.equal(out.creditsCharged, 3);
});

test('batch respects concurrency limit and preserves item order', async () => {
  const client = new SporkClient({ apiKey: 'spork_live_abc123', fetchImpl: async () => jsonResponse({}) });
  let inFlight = 0;
  let maxSeen = 0;
  const items = [1, 2, 3, 4, 5, 6];
  const out = await client.batch(
    items,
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
});

test('deleteJob calls DELETE /v1/jobs/:id and listJobs builds query params', async () => {
  const seen = [];
  const client = new SporkClient({
    apiKey: 'spork_live_abc123',
    fetchImpl: async (url, init) => {
      seen.push(`${init.method} ${url}`);
      return jsonResponse({ purged: true, job_id: 'job_99', r2_deleted: true, jobs: [], next_cursor: null });
    },
  });
  await client.listJobs({ limit: 10, tool: Tool.SCREENSHOT, status: 'succeeded' });
  const purged = await client.deleteJob('job_99');
  assert.equal(purged.purged, true);
  assert.equal(FluxModel.KLEIN_4B, 'klein-4b');
  assert.equal(AspectRatio.R_16_9, '16:9');
  assert.equal(seen[0], 'GET https://api.spork.run/v1/jobs?limit=10&tool=screenshot&status=succeeded');
  assert.equal(seen[1], 'DELETE https://api.spork.run/v1/jobs/job_99');
});

test('verifyWebhookSignature validates valid HMAC and rejects tampered or expired payloads', async () => {
  const secret = 'whsec_test_123456';
  const body = JSON.stringify({ event: 'job.succeeded', job_id: 'job_1' });
  const now = 1_760_000_000;
  const sig = crypto.createHmac('sha256', secret).update(`${now}.${body}`).digest('hex');

  assert.equal(await verifyWebhookSignature(body, `t=${now},v1=${sig}`, secret, 300, now + 10), true);
  assert.equal(await verifyWebhookSignature(body + ' ', `t=${now},v1=${sig}`, secret, 300, now + 10), false);
  assert.equal(await verifyWebhookSignature(body, `t=${now - 500},v1=${sig}`, secret, 300, now), false);
});
