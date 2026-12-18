# @spork-run/sdk

Official zero-dependency TypeScript and JavaScript SDK for the [Spork API](https://spork.run): 8 pay-as-you-go web, document, image, audio, and FLUX.2 generation tools on one prepaid credit balance.

- **Zero runtime dependencies**: Standard Web `fetch` and `crypto.subtle` (Node 20+, Bun, Deno, Cloudflare Workers, Vercel Edge, browsers). Ships dual ESM + CJS builds.
- **Drop-in HTTP client**: Pass a custom `fetchImpl` for proxies, OpenTelemetry tracing, Cloudflare Service Bindings, or mocks.
- **Safe retries**: Retries `429` (honoring numeric and HTTP-date `Retry-After` up to 30s), `502`/`503`/`504`, and network errors with jitter, only on `GET` or requests carrying an `Idempotency-Key`.
- **Bounded concurrency**: `spork.batch()` (fail-fast) and `spork.batchSettled()` (partial results preserved) keep bulk jobs aligned with Spork's concurrency tiers.
- **Zero-storage binary mode**: Stream PNG, WebP, AVIF, and PDF bytes straight into S3/R2 with `store: false`.

## Install

```bash
npm install @spork-run/sdk
```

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
import { constructWebhookEvent, WEBHOOK_SIGNATURE_HEADER } from "@spork-run/sdk";

// Verifies HMAC-SHA256 signature + replay window and returns parsed WebhookEvent
const event = await constructWebhookEvent(
  rawBody, // string | Uint8Array | ArrayBuffer
  request.headers.get(WEBHOOK_SIGNATURE_HEADER),
  process.env.SPORK_WEBHOOK_SECRET!
);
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

## Security & Supply Chain

- **Zero dependencies & plain source**: Unminified TypeScript compiler output with `.d.ts` and sourcemaps. No bundler blobs, no `postinstall` scripts, and no telemetry.
- **Safe defaults**: Refuses automatic `3xx` redirects (`redirect: "manual"`) so `Authorization` headers never leak cross-origin.
- **Verified releases**: Published from public GitHub Actions via npm OIDC Trusted Publishing with provenance. See [SECURITY.md](https://github.com/spork-run/.github/blob/main/SECURITY.md).

## Links

- Docs & Quickstart: https://spork.run/docs/quickstart
- Pricing: https://spork.run/pricing
- OpenAPI 3.1 Spec: https://api.spork.run/openapi.json
- MCP Server for AI Agents: https://spork.run/mcp
- License: MIT
