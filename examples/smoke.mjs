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

const shot = await spork.screenshot({ url: 'https://example.com', viewport_preset: ViewportPreset.DESKTOP });
assert.ok(shot.url);
console.log('8. screenshot:', { job_id: shot.job_id, bytes: shot.output_bytes });

const purged = await spork.deleteJob(shot.job_id);
assert.equal(purged.purged, true);
console.log('9. deleteJob:', purged);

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

if (process.env.SPORK_WEBHOOK_PUBLIC_URL && process.env.SPORK_WEBHOOK_LISTEN_PORT) {
  const port = Number(process.env.SPORK_WEBHOOK_LISTEN_PORT);
  const publicUrl = process.env.SPORK_WEBHOOK_PUBLIC_URL;
  const healthUrl = new URL('/health', publicUrl).toString();
  let captured = null;
  let resolveCaptured;
  const capturedPromise = new Promise((resolve) => {
    resolveCaptured = resolve;
  });

  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
      return;
    }
    if (req.method === 'POST' && req.url === '/webhook') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        captured = { rawBody: Buffer.concat(chunks), headers: req.headers };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
        resolveCaptured(captured);
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  try {
    let tunnelReady = false;
    for (let i = 0; i < 25; i++) {
      try {
        const probe = await fetch(healthUrl, { signal: AbortSignal.timeout(3000) });
        if (probe.ok && (await probe.text()) === 'ok') {
          tunnelReady = true;
          break;
        }
      } catch {
        // Tunnel DNS/routing still warming up
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    assert.ok(tunnelReady, `Quick Tunnel did not become reachable at ${healthUrl}`);

    const { webhook_signing_secret } = await spork.getWebhookSecret();
    assert.ok(webhook_signing_secret.startsWith('whsec_'), 'expected whsec_ signing secret');

    const ping = await spork.testWebhook(publicUrl);
    assert.equal(ping.delivered, true, `expected delivered=true, got ${JSON.stringify(ping)}`);
    assert.equal(ping.http_status, 200);

    const received = await Promise.race([
      capturedPromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('timed out waiting for webhook POST')), 10_000)),
    ]);
    assert.equal(received.headers['x-spork-signature'], undefined, 'legacy X-Spork-Signature must not be sent');
    assert.equal(received.headers['webhook-id'], ping.delivery_id);

    const evt = await constructWebhookEvent(received.rawBody, received.headers, webhook_signing_secret);
    assert.equal(evt.event, 'webhook.test');
    console.log('14. live Standard Webhooks delivery + verification:', {
      delivery_id: ping.delivery_id,
      http_status: ping.http_status,
      latency_ms: ping.latency_ms,
      event: evt.event,
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
} else {
  console.log('14. live Standard Webhooks delivery: skipped (set SPORK_WEBHOOK_PUBLIC_URL + SPORK_WEBHOOK_LISTEN_PORT)');
}

console.log('ALL LIVE SMOKE CHECKS PASSED');
