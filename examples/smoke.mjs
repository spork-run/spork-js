import assert from 'node:assert/strict';
import { AspectRatio, FluxModel, SporkClient, Tool, ViewportPreset } from '../dist/index.js';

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

const md = await spork.urlToMarkdown({ url: 'https://example.com', only_main_content: true });
assert.ok(md.markdown.toLowerCase().includes('example domain'));
console.log('3. urlToMarkdown:', { job_id: md.job_id, chars: md.markdown.length, credits: md.credits_used });

const pdf = await spork.htmlToPdfBinary({
  html: '<h1>Spork Smoke Test</h1><p>Zero-storage PDF check.</p>',
  format: 'A4',
  store: false,
});
assert.equal(new TextDecoder().decode(pdf.bytes.slice(0, 5)), '%PDF-');
console.log('4. htmlToPdfBinary (store:false):', { bytes: pdf.bytes.length, job_id: pdf.jobId, credits: pdf.creditsCharged });

const shot = await spork.screenshot({ url: 'https://example.com', viewport_preset: ViewportPreset.DESKTOP });
assert.ok(shot.url);
console.log('5. screenshot:', { job_id: shot.job_id, bytes: shot.output_bytes, credits: shot.credits_used });

const purged = await spork.deleteJob(shot.job_id);
assert.equal(purged.purged, true);
console.log('6. deleteJob:', purged);

console.log('ALL LIVE SMOKE CHECKS PASSED');
