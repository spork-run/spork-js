export type SporkToolName =
  | 'bg_remove'
  | 'image_transform'
  | 'html_to_pdf'
  | 'screenshot'
  | 'url_to_markdown'
  | 'url_to_json'
  | 'transcribe'
  | 'image_generate';

export type FluxModel = 'klein-4b' | 'klein-9b' | 'dev';

export type AspectRatio =
  | '1:1'
  | '16:9'
  | '9:16'
  | '4:3'
  | '3:4'
  | '3:2'
  | '2:3'
  | '4:5'
  | '5:4'
  | '21:9';

export type ImageResolution = 'standard' | 'hd';
export type ViewportPreset = 'desktop' | 'tablet' | 'mobile';
export type WaitUntil = 'load' | 'domcontentloaded' | 'networkidle0' | 'networkidle2';

export interface CookieInput {
  name: string;
  value: string;
  domain?: string;
  path?: string;
  url?: string;
  expires?: number;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: 'Strict' | 'Lax' | 'None';
}

export interface BasicAuthInput {
  username: string;
  password: string;
}

export interface BrowserOptions {
  wait_for_selector?: string;
  delay_ms?: number;
  timeout_ms?: number;
  headers?: Record<string, string>;
  cookies?: CookieInput[];
  basic_auth?: BasicAuthInput;
  user_agent?: string;
  hide_selectors?: string[];
  css?: string;
  block_ads?: boolean;
}

export interface BgRemoveInput {
  image_url?: string;
  image_file_b64?: string;
  format?: 'image/png' | 'image/webp' | 'image/jpeg' | 'png' | 'webp' | 'jpeg' | 'jpg' | 'auto';
  width?: number;
  height?: number;
  fit?: 'scale-down' | 'contain' | 'cover';
  quality?: number;
  bg_color?: string;
  bg_image_url?: string;
  crop?: boolean;
  crop_margin?: number | string;
  store?: boolean;
  webhook_url?: string;
}

export interface ImageTransformInput {
  image_url?: string;
  image_file_b64?: string;
  width?: number;
  height?: number;
  fit?: 'scale-down' | 'contain' | 'cover' | 'crop' | 'pad' | 'scale-up';
  format?: 'png' | 'jpeg' | 'webp' | 'avif';
  quality?: number;
  background?: string;
  rotate?: number;
  blur?: number;
  sharpen?: number;
  upscale?: boolean;
  watermark_url?: string;
  watermark_position?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'center' | 'tile';
  watermark_opacity?: number;
  watermark_width?: number;
  watermark_padding?: number;
  store?: boolean;
  webhook_url?: string;
}

export interface PdfMargin {
  top?: string;
  right?: string;
  bottom?: string;
  left?: string;
}

export interface PdfInput extends BrowserOptions {
  url?: string;
  html?: string;
  format?: string;
  landscape?: boolean;
  print_background?: boolean;
  wait_until?: WaitUntil;
  block_banners?: boolean;
  margin?: PdfMargin;
  scale?: number;
  page_ranges?: string;
  width?: string;
  height?: string;
  header_html?: string;
  footer_html?: string;
  prefer_css_page_size?: boolean;
  media?: 'screen' | 'print';
  store?: boolean;
  webhook_url?: string;
}

export interface ScreenshotClip {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ScreenshotInput extends BrowserOptions {
  url?: string;
  html?: string;
  full_page?: boolean;
  viewport_preset?: ViewportPreset;
  width?: number;
  height?: number;
  device_scale_factor?: number;
  omit_background?: boolean;
  block_banners?: boolean;
  wait_until?: WaitUntil;
  quality?: number;
  type?: 'png' | 'jpeg' | 'webp';
  selector?: string;
  clip?: ScreenshotClip;
  scroll_page?: boolean;
  media?: 'screen' | 'print';
  store?: boolean;
  webhook_url?: string;
}

export interface MarkdownInput extends BrowserOptions {
  url: string;
  source?: 'auto' | 'page' | 'document';
  only_main_content?: boolean;
  store?: boolean;
  webhook_url?: string;
}

export interface UrlJsonInput extends BrowserOptions {
  url: string;
  schema: Record<string, unknown>;
  instructions?: string;
  store?: boolean;
  webhook_url?: string;
}

export interface TranscribeInput {
  audio_url?: string;
  audio_b64?: string;
  language?: string;
  task?: 'transcribe' | 'translate';
  vad_filter?: boolean;
  timestamps?: 'none' | 'segment' | 'word';
  response_format?: 'json' | 'text' | 'srt' | 'vtt';
  prompt?: string;
  prefix?: string;
  timestamp_offset_seconds?: number;
  response?: 'json' | 'raw';
  store?: boolean;
  webhook_url?: string;
}

export interface ImageGenerateInput {
  prompt: string;
  model?: FluxModel;
  aspect_ratio?: AspectRatio;
  resolution?: ImageResolution;
  width?: number;
  height?: number;
  transparent_background?: boolean;
  steps?: number;
  seed?: number;
  reference_image_urls?: string[];
  store?: boolean;
  webhook_url?: string;
}

export interface EstimateItemInput {
  tool: SporkToolName;
  quantity?: number;
  model?: FluxModel;
  full_page?: boolean;
  duration_seconds?: number;
  width?: number;
  height?: number;
  aspect_ratio?: AspectRatio;
  resolution?: ImageResolution;
  transparent_background?: boolean;
  steps?: number;
  reference_images?: number;
}

export interface EstimateInput extends Partial<EstimateItemInput> {
  items?: EstimateItemInput[];
}

export interface MediaJobResponse {
  job_id: string;
  status: string;
  idempotent_replay: boolean;
  url: string | null;
  expires_at: string | null;
  content_type: string;
  output_bytes: number;
  credits_used: number;
  balance_remaining: number;
  latency_ms: number;
}

export interface ImageGenerateJobResponse extends MediaJobResponse {
  model: FluxModel;
  width: number;
  height: number;
  aspect_ratio?: AspectRatio;
  seed?: number;
  transparent_background?: boolean;
}

export interface MarkdownJobResponse {
  job_id: string;
  status: string;
  idempotent_replay: boolean;
  markdown: string;
  url: string | null;
  expires_at: string | null;
  credits_used: number;
  balance_remaining: number;
  latency_ms: number;
}

export interface UrlJsonJobResponse<TData = Record<string, unknown>> {
  job_id: string;
  status: string;
  idempotent_replay: boolean;
  data: TData;
  url: string | null;
  expires_at: string | null;
  credits_used: number;
  balance_remaining: number;
  latency_ms: number;
}

export interface TranscribeWord {
  word: string;
  start: number;
  end: number;
}

export interface TranscribeSegment {
  id?: number;
  start: number;
  end: number;
  text: string;
}

export interface TranscribeJobResponse {
  job_id: string;
  status: string;
  idempotent_replay: boolean;
  text: string;
  format?: 'json' | 'text' | 'srt' | 'vtt';
  srt?: string;
  vtt?: string;
  segments?: TranscribeSegment[];
  words?: TranscribeWord[];
  duration_seconds: number;
  language: string | null;
  url: string | null;
  expires_at: string | null;
  credits_used: number;
  balance_remaining: number;
  latency_ms: number;
}

export interface BinaryResult {
  bytes: Uint8Array;
  contentType: string;
  jobId: string | null;
  creditsCharged: number;
  resultUrl: string | null;
}

export interface BalanceResponse {
  account_id: string;
  tier: 'free' | 'paid';
  balance_credits: number;
  monthly_credits: number;
  total_available_credits: number;
  reserved_credits: number;
  credits_expires_at: string | null;
  usd_value: number;
  max_credits_per_call: number | null;
  daily_credit_limit: number | null;
  allowed_tools?: SporkToolName[] | null;
  scopes: string[];
  limits?: Record<string, unknown>;
}

export interface CreditQuoteResponse {
  tool?: SporkToolName;
  variant?: string;
  quantity?: number;
  unit_credits?: number;
  credits: number;
  usd: number;
  items?: Array<Record<string, unknown>>;
  recommended_pack: Record<string, unknown>;
  covered_by_current_balance?: boolean;
  balance_credits?: number;
}

export interface JobDetailResponse {
  job_id: string;
  tool: SporkToolName;
  variant: string | null;
  status: 'running' | 'succeeded' | 'failed' | 'expired';
  idempotent_replay?: boolean;
  url: string | null;
  expires_at: string | null;
  content_type: string | null;
  output_bytes: number | null;
  credits_used: number;
  balance_remaining?: number;
  latency_ms: number | null;
  error_code: string | null;
  error_message: string | null;
  metadata?: Record<string, unknown>;
  created_at?: string;
  completed_at?: string | null;
}

export interface ListJobsOptions {
  limit?: number;
  tool?: SporkToolName;
  status?: 'running' | 'succeeded' | 'failed' | 'expired';
  cursor?: string;
}

export interface ListJobsResponse {
  jobs: JobDetailResponse[];
  next_cursor: string | null;
}

export interface DeleteJobResponse {
  deleted: boolean;
  job_id: string;
}

export interface UsageResponse {
  days: number;
  totals: Record<string, unknown>;
  by_tool?: Array<Record<string, unknown>>;
  daily?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface BillingPacksResponse {
  packs: Array<Record<string, unknown>>;
  plans?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface WebhookTestResponse {
  delivery_id: string;
  delivered: boolean;
  attempts: number;
  http_status: number | null;
  latency_ms: number;
  error_message: string | null;
}

export interface WebhookDeliveryRecord {
  delivery_id: string;
  job_id: string | null;
  event_type: string;
  target_url: string;
  attempts: number;
  http_status: number | null;
  ok: boolean;
  error_message: string | null;
  latency_ms: number | null;
  created_at: string;
}

export interface SporkClientOptions {
  apiKey: string;
  baseUrl?: string;
  /** Drop-in custom fetch implementation (proxies, tracing, Workers service bindings, test mocks). */
  fetchImpl?: typeof fetch;
  /** Default request timeout in milliseconds when CallOptions.signal is omitted. Default 60000. */
  timeoutMs?: number;
  /** Max retries on 429/502/503 or transient network errors for safe requests. Default 2 (max 5). */
  maxRetries?: number;
  /** Automatically attach a fresh UUID Idempotency-Key on tool POST calls so 429/502/503 retries are always safe. Default false. */
  autoIdempotencyKey?: boolean;
}

export interface CallOptions {
  idempotencyKey?: string;
  signal?: AbortSignal;
}

export interface BatchOptions {
  /** Max concurrent in-flight operations. Default 8 (matches Starter/Builder browser cap). */
  concurrency?: number;
  signal?: AbortSignal;
}
