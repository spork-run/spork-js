// Generated from OpenAPI 0.8.0 (fcf704e4e868). Do not edit manually.

export const API_VERSION = "0.8.0" as const;
export const DEFAULT_BASE_URL = 'https://api.spork.run' as const;

export const Endpoints = {
  BALANCE: "/v1/balance",
  ESTIMATE: "/v1/estimate",
  JOBS: "/v1/jobs",
  USAGE: "/v1/usage",
  BILLING_PACKS: "/v1/billing/packs",
  BILLING_CHECKOUT: "/v1/billing/checkout",
  BILLING_PORTAL: "/v1/billing/portal",
  BILLING_SUBSCRIPTIONS: "/v1/billing/subscriptions",
  BG_REMOVE: "/v1/bg-remove",
  IMAGE: "/v1/image",
  PDF: "/v1/pdf",
  SCREENSHOT: "/v1/screenshot",
  MARKDOWN: "/v1/markdown",
  EXTRACT: "/v1/extract",
  TRANSCRIBE: "/v1/transcribe",
  IMAGE_GENERATE: "/v1/image-generate",
  WEBHOOK_SECRET: "/v1/webhooks/secret",
  WEBHOOK_SECRET_ROTATE: "/v1/webhooks/secret/rotate",
  WEBHOOK_TEST: "/v1/webhooks/test",
  WEBHOOK_DELIVERIES: "/v1/webhooks/deliveries",
} as const;

export const Tool = {
  BG_REMOVE: "bg_remove",
  IMAGE_TRANSFORM: "image_transform",
  HTML_TO_PDF: "html_to_pdf",
  SCREENSHOT: "screenshot",
  URL_TO_MARKDOWN: "url_to_markdown",
  URL_TO_JSON: "url_to_json",
  TRANSCRIBE: "transcribe",
  IMAGE_GENERATE: "image_generate",
} as const;
export type Tool = (typeof Tool)[keyof typeof Tool];

export const JobStatus = {
  RUNNING: "running",
  SUCCEEDED: "succeeded",
  FAILED: "failed",
  EXPIRED: "expired",
} as const;
export type JobStatus = (typeof JobStatus)[keyof typeof JobStatus];

export const FluxModel = {
  KLEIN_4B: "klein-4b",
  KLEIN_9B: "klein-9b",
  DEV: "dev",
} as const;
export type FluxModel = (typeof FluxModel)[keyof typeof FluxModel];

export const AspectRatio = {
  R_1_1: "1:1",
  R_16_9: "16:9",
  R_9_16: "9:16",
  R_4_3: "4:3",
  R_3_4: "3:4",
  R_3_2: "3:2",
  R_2_3: "2:3",
  R_4_5: "4:5",
  R_5_4: "5:4",
  R_21_9: "21:9",
} as const;
export type AspectRatio = (typeof AspectRatio)[keyof typeof AspectRatio];

export const ImageResolution = {
  STANDARD: "standard",
  HD: "hd",
} as const;
export type ImageResolution = (typeof ImageResolution)[keyof typeof ImageResolution];

export const ViewportPreset = {
  DESKTOP: "desktop",
  TABLET: "tablet",
  MOBILE: "mobile",
} as const;
export type ViewportPreset = (typeof ViewportPreset)[keyof typeof ViewportPreset];

export const ImageFormat = {
  PNG: "png",
  JPEG: "jpeg",
  WEBP: "webp",
  AVIF: "avif",
} as const;
export type ImageFormat = (typeof ImageFormat)[keyof typeof ImageFormat];

export const ScreenshotType = {
  PNG: "png",
  JPEG: "jpeg",
  WEBP: "webp",
} as const;
export type ScreenshotType = (typeof ScreenshotType)[keyof typeof ScreenshotType];

export const FitMode = {
  SCALE_DOWN: "scale-down",
  CONTAIN: "contain",
  COVER: "cover",
  CROP: "crop",
  PAD: "pad",
  SCALE_UP: "scale-up",
} as const;
export type FitMode = (typeof FitMode)[keyof typeof FitMode];

export const WatermarkPosition = {
  TOP_LEFT: "top-left",
  TOP_RIGHT: "top-right",
  BOTTOM_LEFT: "bottom-left",
  BOTTOM_RIGHT: "bottom-right",
  CENTER: "center",
  TILE: "tile",
} as const;
export type WatermarkPosition = (typeof WatermarkPosition)[keyof typeof WatermarkPosition];

export const WaitUntil = {
  LOAD: "load",
  DOMCONTENTLOADED: "domcontentloaded",
  NETWORKIDLE0: "networkidle0",
  NETWORKIDLE2: "networkidle2",
} as const;
export type WaitUntil = (typeof WaitUntil)[keyof typeof WaitUntil];

export const MediaType = {
  SCREEN: "screen",
  PRINT: "print",
} as const;
export type MediaType = (typeof MediaType)[keyof typeof MediaType];

export const MarkdownSource = {
  AUTO: "auto",
  PAGE: "page",
  DOCUMENT: "document",
} as const;
export type MarkdownSource = (typeof MarkdownSource)[keyof typeof MarkdownSource];

export const TranscribeTask = {
  TRANSCRIBE: "transcribe",
  TRANSLATE: "translate",
} as const;
export type TranscribeTask = (typeof TranscribeTask)[keyof typeof TranscribeTask];

export const TranscribeTimestamps = {
  NONE: "none",
  SEGMENT: "segment",
  WORD: "word",
} as const;
export type TranscribeTimestamps = (typeof TranscribeTimestamps)[keyof typeof TranscribeTimestamps];

export const TranscribeFormat = {
  JSON: "json",
  TEXT: "text",
  SRT: "srt",
  VTT: "vtt",
} as const;
export type TranscribeFormat = (typeof TranscribeFormat)[keyof typeof TranscribeFormat];
