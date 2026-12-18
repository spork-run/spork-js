# @spork-run/sdk

Official zero-dependency TypeScript & JavaScript SDK for [Spork API](https://spork.run) — 8 pay-as-you-go web, document, image, audio, and FLUX.2 generation tools on one prepaid credit balance.

- **Zero runtime dependencies** — uses standard Web `fetch` and `crypto.subtle` (Node 20+, Bun, Deno, Cloudflare Workers, Vercel Edge, browsers).
- **Drop-in HTTP client** — pass a custom `fetchImpl` for proxies, OpenTelemetry tracing, Cloudflare Service Bindings, or test mocks.
- **Safe retries** — retries `429` (respecting `Retry-After`) and `502`/`503` only on `GET` or requests carrying an `Idempotency-Key`.
- **Concurrency helper** — `spork.batch(items, fn, { concurrency: 8 })` keeps bulk workloads aligned with Spork's concurrency tiers.
- **Zero-storage binary mode** — stream PNG, WebP, AVIF, and PDF bytes straight into S3/R2 with `store: false`.

## Install

```bash
npm install @spork-run/sdk
```

## Quickstart

```ts
import { SporkClient } from "@spork-run/sdk";

const spork = new SporkClient({
  // Reads SPORK_API_KEY from env automatically when omitted
  autoIdempotencyKey: true,
});

// Take a website screenshot (1 credit = $0.005)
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

const pages = await spork.batch(
  urls,
  (url) => spork.urlToMarkdown({ url, only_main_content: true }),
  { concurrency: 8 }
);
```

## Custom HTTP Client (`fetchImpl`)

```ts
const spork = new SporkClient({
  apiKey: process.env.SPORK_API_KEY!,
  fetchImpl: myInstrumentedFetch,
});
```

## Verify Webhook Signatures

```ts
import { verifyWebhookSignature } from "@spork-run/sdk";

const ok = await verifyWebhookSignature(
  rawBody,
  request.headers.get("x-spork-signature"),
  process.env.SPORK_WEBHOOK_SECRET!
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

## Error Handling for Queue Workers

```ts
import { SporkApiError } from "@spork-run/sdk";

try {
  await spork.screenshot({ url: "https://example.com" });
} catch (err) {
  if (err instanceof SporkApiError) {
    if (err.isInsufficientCredits) { /* alert billing */ }
    if (err.isRetryable) { /* requeue after err.retryAfterSeconds */ }
  }
}
```

## All 8 Tools & Helpers

- `spork.screenshot` / `spork.screenshotBinary` (`POST /v1/screenshot`)
- `spork.urlToMarkdown` (`POST /v1/markdown`)
- `spork.urlToJson` (`POST /v1/extract`)
- `spork.htmlToPdf` / `spork.htmlToPdfBinary` (`POST /v1/pdf`)
- `spork.removeBackground` / `spork.removeBackgroundBinary` / `spork.removeBackgroundFile` / `spork.removeBackgroundFileBinary` (`POST /v1/bg-remove`)
- `spork.imageTransform` / `spork.imageTransformBinary` / `spork.imageTransformFile` / `spork.imageTransformFileBinary` (`POST /v1/image`)
- `spork.transcribe` / `spork.transcribeRaw` / `spork.transcribeFile` / `spork.transcribeFileRaw` (`POST /v1/transcribe`)
- `spork.generateImage` / `spork.generateImageBinary` (`POST /v1/image-generate`)
- `spork.getBalance`, `spork.estimateCost`, `spork.listJobs`, `spork.getJob`, `spork.deleteJob`, `spork.downloadJob`, `spork.getUsage`, `spork.getBillingPacks`
- `spork.getWebhookSecret`, `spork.rotateWebhookSecret`, `spork.testWebhook`, `spork.listWebhookDeliveries`

## Links

- Docs & API Reference: https://spork.run/docs/quickstart
- OpenAPI 3.1 Spec: https://api.spork.run/openapi.json
- MCP Server for AI Agents: https://spork.run/mcp
- License: MIT
