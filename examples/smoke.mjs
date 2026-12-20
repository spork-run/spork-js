import assert from 'node:assert/strict';
import http from 'node:http';
import {
  AspectRatio,
  constructWebhookEvent,
  FluxModel,
  SporkApiError,
  SporkClient,
  Tool,
  ViewportPreset,
} from '../dist/index.js';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGP4/8gLK2IYWhIAZDKKwbLgKiQAAAAASUVORK5CYII=',
  'base64',
);

const apiKey = process.env.SPORK_API_KEY;
if (!apiKey) {
  console.error('Set SPORK_API_KEY to run the live smoke test.');
  process.exit(1);
}

const spork = new SporkClient({ apiKey, autoIdempotencyKey: true });

const balance = await spork.getBalance();
assert.ok(balance.account_id, 'balance.account_id present');
console.log('1. getBalance:', { tier: balance.tier, credits: balance.total_available_credits });

const quote = await spork.estimateCost({
  tool: Tool.IMAGE_GENERATE,
  model: FluxModel.KLEIN_4B,
  aspect_ratio: AspectRatio.R_16_9,
  transparent_background: true,
});
assert.equal(quote.credits, 3);
console.log('2. estimateCost:', { credits: quote.credits, usd: quote.usd });

const batchTools = [Tool.SCREENSHOT, Tool.HTML_TO_PDF, Tool.URL_TO_MARKDOWN];
const settled = await spork.batchSettled(batchTools, (tool) => spork.estimateCost({ tool }), { concurrency: 3 });
assert.equal(settled.length, 3);
assert.ok(settled.every((r) => r.status === 'fulfilled' && r.value.credits === 1));
console.log('3. batchSettled (3 concurrent estimates): ok');

let saw404 = false;
try {
  await spork.getJob('job_ci_nonexistent_000');
} catch (err) {
  assert.ok(err instanceof SporkApiError, 'expected SporkApiError');
  assert.equal(err.status, 404);
  assert.equal(err.isRetryable, false);
  saw404 = true;
}
assert.ok(saw404, 'expected 404 error');
console.log('4. getJob 404 error decoding: ok');

const idemKey = SporkClient.newIdempotencyKey();
const md1 = await spork.urlToMarkdown({ url: 'https://example.com', only_main_content: true }, { idempotencyKey: idemKey });
assert.ok(md1.markdown.toLowerCase().includes('example domain'));
const md2 = await spork.urlToMarkdown({ url: 'https://example.com', only_main_content: true }, { idempotencyKey: idemKey });
assert.equal(md2.job_id, md1.job_id, 'idempotency replay returned same job_id');
console.log('5. urlToMarkdown + live Idempotency-Key replay:', { job_id: md1.job_id, chars: md1.markdown.length });

const pdf = await spork.htmlToPdfBinary({
  html: '<h1>Spork Smoke Test</h1><p>Zero-storage PDF check.</p>',
  format: 'A4',
  store: false,
});
assert.equal(new TextDecoder().decode(pdf.bytes.slice(0, 5)), '%PDF-');
console.log('6. htmlToPdfBinary (store:false):', { bytes: pdf.bytes.length, job_id: pdf.jobId });

const webp = await spork.imageTransformFileBinary(
  { data: TINY_PNG, filename: 'tiny.png', contentType: 'image/png' },
  { width: 16, height: 16, format: 'webp', store: false },
);
assert.equal(new TextDecoder().decode(webp.bytes.slice(0, 4)), 'RIFF');
assert.equal(new TextDecoder().decode(webp.bytes.slice(8, 12)), 'WEBP');
console.log('7. imageTransformFileBinary (live multipart -> WebP):', { bytes: webp.bytes.length, job_id: webp.jobId });

// Optionally capture a real live Standard Webhooks `job.succeeded` delivery on step 8 (0 extra credits!)
const webhookPublicUrl = process.env.SPORK_WEBHOOK_PUBLIC_URL?.trim() || '';
const webhookListenPort = Number(process.env.SPORK_WEBHOOK_LISTEN_PORT || 0);
const webhookSecret = process.env.SPORK_WEBHOOK_SECRET?.trim() || '';

let webhookServer = null;
let capturedPromise = null;
if (webhookPublicUrl && webhookListenPort > 0) {
  let resolveCaptured;
  capturedPromise = new Promise((resolve) => {
    resolveCaptured = resolve;
  });
  webhookServer = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
      return;
    }
    if (req.method === 'POST' && req.url === '/webhook') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const rawBody = Buffer.concat(chunks);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
        resolveCaptured({ rawBody, headers: req.headers });
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => webhookServer.listen(webhookListenPort, '127.0.0.1', resolve));

  const healthUrl = new URL('/health', webhookPublicUrl).toString();
  let tunnelReady = false;
  for (let i = 0; i < 25; i++) {
    try {
      const probe = await fetch(healthUrl, { signal: AbortSignal.timeout(3000) });
      if (probe.ok && (await probe.text()) === 'ok') {
        tunnelReady = true;
        break;
      }
    } catch {
      // Quick Tunnel DNS/routing still warming up
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  assert.ok(tunnelReady, `Quick Tunnel did not become reachable at ${healthUrl}`);
}

try {
  const shot = await spork.screenshot({
    url: 'https://example.com',
    viewport_preset: ViewportPreset.DESKTOP,
    ...(webhookPublicUrl && webhookServer ? { webhook_url: webhookPublicUrl } : {}),
  });
  assert.ok(shot.url);
  console.log('8. screenshot:', { job_id: shot.job_id, bytes: shot.output_bytes });

  if (capturedPromise) {
    const received = await Promise.race([
      capturedPromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('timed out waiting for live webhook POST')), 15_000)),
    ]);
    assert.equal(received.headers['x-spork-signature'], undefined, 'legacy X-Spork-Signature must not be sent');
    assert.ok(typeof received.headers['webhook-id'] === 'string' && received.headers['webhook-id'].length > 0);
    assert.ok(typeof received.headers['webhook-timestamp'] === 'string' && /^\d+$/.test(received.headers['webhook-timestamp']));
    assert.ok(
      typeof received.headers['webhook-signature'] === 'string' && /^v1,[A-Za-z0-9+/]{43}=$/.test(received.headers['webhook-signature']),
      `unexpected webhook-signature header: ${received.headers['webhook-signature']}`
    );
    if (webhookSecret) {
      const evt = await constructWebhookEvent(received.rawBody, received.headers, webhookSecret);
      const evtJobId = evt.data?.job_id;
      assert.equal(evt.event, 'job.succeeded');
      assert.equal(evt.id, received.headers['webhook-id']);
      assert.equal(evtJobId, shot.job_id, 'typed WebhookEvent.data.job_id');
      assert.equal(evt.job_id, shot.job_id, 'WebhookEvent.job_id is hoisted from data');
      console.log('8b. live Standard Webhooks delivery + HMAC signature verified:', {
        webhook_id: received.headers['webhook-id'],
        job_id: evtJobId,
      });
    } else {
      const parsed = JSON.parse(received.rawBody.toString('utf8'));
      const parsedJobId = parsed.data && typeof parsed.data === 'object' ? parsed.data.job_id : parsed.job_id;
      assert.equal(parsed.event, 'job.succeeded');
      assert.equal(parsed.id, received.headers['webhook-id']);
      assert.equal(parsedJobId, shot.job_id);
      console.log('8b. live Standard Webhooks delivery verified (set SPORK_CI_WEBHOOK_SECRET for full HMAC check):', {
        webhook_id: received.headers['webhook-id'],
        job_id: parsedJobId,
      });
    }
  }

  const purged = await spork.deleteJob(shot.job_id);
  assert.equal(purged.purged, true);
  console.log('9. deleteJob:', purged);
} finally {
  if (webhookServer) {
    await new Promise((resolve) => webhookServer.close(resolve));
  }
}

const cutout = await spork.removeBackgroundBinary({
  image_url: 'https://spork.run/samples/lamp.jpg',
  store: false,
});
assert.equal(cutout.bytes[0], 0x89);
assert.equal(cutout.bytes[1], 0x50);
console.log('10. removeBackgroundBinary:', { bytes: cutout.bytes.length, job_id: cutout.jobId });

const srt = await spork.transcribeRaw({
  audio_url: 'https://spork.run/samples/jfk-moon.mp3',
  response_format: 'srt',
});
assert.ok(srt.text.includes('-->'), 'expected SRT timestamps');
console.log('11. transcribeRaw (SRT):', { chars: srt.text.length, job_id: srt.jobId });

const extracted = await spork.urlToJson({
  url: 'https://example.com',
  schema: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] },
});
assert.ok(extracted.data && typeof extracted.data === 'object', 'expected structured JSON data');
console.log('12. urlToJson:', { job_id: extracted.job_id, data: extracted.data });

if (balance.tier !== 'free') {
  const gen = await spork.generateImageBinary({
    prompt: 'minimalist yellow spork icon on white background',
    model: FluxModel.KLEIN_4B,
    aspect_ratio: AspectRatio.R_1_1,
    store: false,
  });
  assert.ok(gen.bytes.length > 500);
  console.log('13. generateImageBinary (FLUX.2):', { bytes: gen.bytes.length, job_id: gen.jobId });
} else {
  console.log('13. generateImageBinary (FLUX.2): skipped on tier=free');
}

console.log('ALL LIVE SMOKE CHECKS PASSED');
