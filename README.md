# @spork-run/sdk

[![CI](https://github.com/spork-run/spork-js/actions/workflows/ci.yml/badge.svg)](https://github.com/spork-run/spork-js/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/%40spork-run%2Fsdk?color=2557d6)](https://www.npmjs.com/package/@spork-run/sdk)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-2557d6.svg)](https://spork.run/sdk/typescript)
[![Runtime](https://img.shields.io/badge/runtime-Node%2020%2B%20%C2%B7%20Workers%20%C2%B7%20Edge-141413.svg)](https://spork.run/sdk/typescript)
[![License: MIT](https://img.shields.io/badge/license-MIT-16a34a.svg)](./LICENSE)

<p>
  <a href="https://spork.run/sdk/typescript">
    <img src="https://spork.run/og/sdk-typescript.png" alt="Spork TypeScript and JavaScript SDK (@spork-run/sdk)" width="720" />
  </a>
</p>

Zero-dependency TypeScript and JavaScript SDK for the [Spork API](https://spork.run): **HTML to PDF**, **website screenshots**, **URL to Markdown**, **structured JSON extraction**, **background removal**, **WebP/AVIF image transforms and upscaling**, **Whisper audio transcription (SRT/VTT)**, and **FLUX.2 image generation** over standard Web `fetch`.

No Puppeteer, Playwright, Chromium, `sharp`, or FFmpeg binary required. Works in Node 20+, Bun, Deno, Cloudflare Workers, Vercel Edge, Next.js, and modern browsers on one prepaid credit balance.

- **Zero runtime dependencies**: Standard Web `fetch` and `crypto.subtle` with no Node-only runtime imports. Ships dual ESM + CJS builds with TypeScript types and sourcemaps.
- **Drop-in HTTP client**: Pass a custom `fetchImpl` for proxies, OpenTelemetry tracing, Cloudflare Service Bindings, or mocks.
- **Safe retries**: Retries `429` (honoring numeric and HTTP-date `Retry-After` up to 30s), `502`/`503`/`504`, and network errors with jitter, only on `GET` or requests carrying an `Idempotency-Key`.
- **Bounded concurrency**: `spork.batch()` (fail-fast) and `spork.batchSettled()` (partial results preserved) keep bulk jobs aligned with Spork's concurrency tiers.
- **Zero-storage binary mode**: Stream PNG, WebP, AVIF, and PDF bytes straight into S3/R2 with `store: false`.

## Install

```bash
npm install @spork-run/sdk
```

Published on [npm](https://www.npmjs.com/package/@spork-run/sdk) · Full docs at [spork.run/sdk/typescript](https://spork.run/sdk/typescript)

## Quickstart

```ts
import { SporkClient } from "@spork-run/sdk";

// Reads SPORK_API_KEY from env automatically when apiKey is omitted
const spork = new SporkClient({ autoIdempotencyKey: true });

// Website screenshot (1 credit = $0.005)
const shot = await spork.screenshot({
  url: "https://stripe.com",
  viewport_preset: "desktop",
  block_banners: true,
});
console.log(shot.url, shot.credits_used);

// Generate a FLUX.2 image with transparent background in one call
const img = await spork.generateImage({
  prompt: "Minimalist ceramic pour-over coffee dripper, studio lighting",
  aspect_ratio: "4:5",
  transparent_background: true,
});
console.log(img.url, img.seed);

// Stream an invoice PDF with zero retention (store: false)
const pdf = await spork.htmlToPdfBinary({
  html: "<h1>Invoice #1042</h1><p>Total: $240.00</p>",
  format: "A4",
  print_background: true,
  store: false,
});
// pdf.bytes is a Uint8Array ready for S3, R2, or fs.writeFile
```

## Batching with Concurrency Control

```ts
const urls = ["https://example.com/a", "https://example.com/b", "https://example.com/c"];

// Fail-fast (stops pulling new items on first error)
const pages = await spork.batch(
  urls,
  (url) => spork.urlToMarkdown({ url, only_main_content: true }),
  { concurrency: 8 }
);

// Preserve partial results for queue / ETL pipelines
const settled = await spork.batchSettled(
  urls,
  (url) => spork.urlToMarkdown({ url, only_main_content: true }),
  { concurrency: 8 }
);
```

## Local File Uploads & Raw Captions

```ts
import { readFile } from "node:fs/promises";

// Multipart background removal (up to 20 MB)
const cutout = await spork.removeBackgroundFileBinary(
  { data: await readFile("./product.jpg"), filename: "product.jpg", contentType: "image/jpeg" },
  { crop: true, store: false }
);

// Raw SRT/VTT captions from local audio (up to 12 MB)
const srt = await spork.transcribeFileRaw(
  { data: await readFile("./clip.mp3"), filename: "clip.mp3", contentType: "audio/mpeg" },
  { response_format: "srt" }
);
console.log(srt.text);
```

## Custom HTTP Client (`fetchImpl`) & Error Handling

```ts
import { SporkApiError, SporkClient, SporkError, SporkTimeoutError } from "@spork-run/sdk";

const spork = new SporkClient({
  apiKey: process.env.SPORK_API_KEY!,
  fetchImpl: myInstrumentedFetch,
});

try {
  await spork.screenshot({ url: "https://example.com" });
} catch (err) {
  if (err instanceof SporkApiError) {
    if (err.isInsufficientCredits) { /* alert billing */ }
    if (err.isRetryable) { /* requeue after err.retryAfterSeconds */ }
  } else if (err instanceof SporkTimeoutError) {
    /* handle request timeout */
  } else if (err instanceof SporkError) {
    /* catch-all base error (includes SporkNetworkError) */
  }
}
```

## Verify Webhook Signatures

```ts
import { constructWebhookEvent } from "@spork-run/sdk";

// Verifies Standard Webhooks headers (webhook-id, webhook-timestamp, webhook-signature)
const event = await constructWebhookEvent(
  rawBody, // string | Uint8Array | ArrayBuffer
  request.headers, // Headers | Record<string, string | string[] | undefined>
  process.env.SPORK_WEBHOOK_SECRET!
);
```

## All 8 Tools & Helpers

| Capability | Methods | Endpoint | Cost |
| :--- | :--- | :--- | :--- |
| Website screenshots | `screenshot`, `screenshotBinary` | `POST /v1/screenshot` | 1 credit ($0.005) |
| URL & document to Markdown (RAG) | `urlToMarkdown` | `POST /v1/markdown` | 1 credit ($0.005) |
| Structured JSON extraction | `urlToJson` | `POST /v1/extract` | 5 credits ($0.025) |
| HTML / URL to PDF invoices | `htmlToPdf`, `htmlToPdfBinary` | `POST /v1/pdf` | 1 credit ($0.005) |
| Background removal (BiRefNet) | `removeBackground`, `removeBackgroundBinary`, `removeBackgroundFile`, `removeBackgroundFileBinary` | `POST /v1/bg-remove` | 1 credit ($0.005) |
| Image transform, WebP/AVIF & 2x upscale | `imageTransform`, `imageTransformBinary`, `imageTransformFile`, `imageTransformFileBinary` | `POST /v1/image` | 1 credit ($0.005) |
| Audio transcription (Whisper, SRT/VTT) | `transcribe`, `transcribeRaw`, `transcribeFile`, `transcribeFileRaw` | `POST /v1/transcribe` | 1 credit/min ($0.30/hr) |
| FLUX.2 image generation & editing | `generateImage`, `generateImageBinary` | `POST /v1/image-generate` | from 2 credits ($0.01) |

Account, jobs & webhooks (0 credits): `getBalance`, `estimateCost`, `listJobs`, `getJob`, `deleteJob`, `downloadJob`, `getUsage`, `getBillingPacks`, `getWebhookSecret`, `rotateWebhookSecret`, `testWebhook`, `listWebhookDeliveries`.

Billing (owner or billing credentials): `createBillingCheckout` (returns a Stripe `checkout_url` for a credit pack or monthly plan), `createBillingPortal`, `listBillingSubscriptions`.

## Security & Supply Chain

- **Zero dependencies & plain source**: Unminified TypeScript compiler output with `.d.ts` and sourcemaps. No bundler blobs, no `postinstall` scripts, and no telemetry.
- **Safe defaults**: Refuses automatic `3xx` redirects (`redirect: "manual"`) so `Authorization` headers never leak cross-origin.
- **Verified releases**: Published from public GitHub Actions via npm OIDC Trusted Publishing with provenance. See [SECURITY.md](https://github.com/spork-run/.github/blob/main/SECURITY.md).

## Links

- TypeScript SDK Guide: https://spork.run/sdk/typescript
- Docs & Quickstart: https://spork.run/docs/quickstart
- Pricing: https://spork.run/pricing
- OpenAPI 3.1 Spec: https://api.spork.run/openapi.json
- MCP Server for AI Agents: https://spork.run/mcp
- License: MIT
