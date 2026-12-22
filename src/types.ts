// Generated from OpenAPI 0.8.0 (071b9ec9fb9e). Do not edit manually.

export interface RemoveBackgroundRequest {
  image_url?: string;
  format?: "image/png" | "image/webp" | "image/jpeg" | "png" | "webp" | "jpeg" | "jpg" | "auto";
  width?: number;
  height?: number;
  fit?: "scale-down" | "contain" | "cover";
  quality?: number;
  bg_color?: string;
  bg_image_url?: string;
  crop?: boolean;
  crop_margin?: number | string;
  size?: "preview" | "small" | "regular" | "medium" | "hd" | "full" | "4k" | "50MP" | "auto";
  channels?: "rgba";
  type?: "auto" | "person" | "product" | "car" | "animal" | "graphic" | "transportation";
  type_level?: "1" | "2" | "none" | "latest";
  semitransparency?: boolean;
  add_shadow?: boolean;
  shadow_type?: string;
  shadow_opacity?: number | string;
  roi?: string;
  scale?: string;
  position?: string;
  image_file_b64?: string;
  store?: boolean;
  webhook_url?: string;
  webhook_format?: WebhookFormat;
}

export interface RemoveBackgroundResponse {
  job_id: string;
  status: "succeeded";
  idempotent_replay: boolean;
  url: string | null;
  expires_at: string | null;
  content_type: string;
  output_bytes: number;
  /** True when the image came back in a different format from the one requested; see the content type. */
  format_fallback?: boolean;
  credits_used: number;
  balance_remaining: number;
  latency_ms: number;
}

export interface TransformImageRequest {
  image_url?: string;
  width?: number;
  height?: number;
  fit?: "scale-down" | "contain" | "cover" | "crop" | "pad" | "scale-up";
  format?: "png" | "jpeg" | "webp" | "avif";
  quality?: number;
  background?: string;
  rotate?: number;
  blur?: number;
  sharpen?: number;
  upscale?: boolean;
  watermark_url?: string;
  watermark_position?: "top-left" | "top-right" | "bottom-left" | "bottom-right" | "center" | "tile";
  watermark_opacity?: number;
  watermark_width?: number;
  watermark_padding?: number;
  image_file_b64?: string;
  store?: boolean;
  webhook_url?: string;
  webhook_format?: WebhookFormat;
}

export interface TransformImageResponse {
  job_id: string;
  status: "succeeded";
  idempotent_replay: boolean;
  url: string | null;
  expires_at: string | null;
  content_type: string;
  output_bytes: number;
  /** True when the image came back in a different format from the one requested; see the content type. */
  format_fallback?: boolean;
  credits_used: number;
  balance_remaining: number;
  latency_ms: number;
}

export interface HtmlToPdfRequest {
  url?: string;
  html?: string;
  format?: string;
  landscape?: boolean;
  print_background?: boolean;
  wait_until?: "load" | "domcontentloaded" | "networkidle0" | "networkidle2";
  block_banners?: boolean;
  margin?: {
    top?: string;
    right?: string;
    bottom?: string;
    left?: string;
  };
  scale?: number;
  page_ranges?: string;
  width?: string;
  height?: string;
  header_html?: string;
  footer_html?: string;
  prefer_css_page_size?: boolean;
  media?: "screen" | "print";
  wait_for_selector?: string;
  delay_ms?: number;
  timeout_ms?: number;
  headers?: Record<string, string>;
  cookies?: Array<{
    name: string;
    value: string;
    domain?: string;
    path?: string;
    secure?: boolean;
    http_only?: boolean;
  }>;
  basic_auth?: {
    username: string;
    password: string;
  };
  user_agent?: string;
  hide_selectors?: string[];
  css?: string;
  block_ads?: boolean;
  store?: boolean;
  webhook_url?: string;
  webhook_format?: WebhookFormat;
}

export interface HtmlToPdfResponse {
  job_id: string;
  status: "succeeded";
  idempotent_replay: boolean;
  url: string | null;
  expires_at: string | null;
  content_type: string;
  output_bytes: number;
  /** True when the page was still loading at the wait limit, so late content may be missing. */
  partial_load?: boolean;
  credits_used: number;
  balance_remaining: number;
  latency_ms: number;
}

export interface ScreenshotWebsiteRequest {
  url?: string;
  html?: string;
  full_page?: boolean;
  viewport_preset?: "desktop" | "tablet" | "mobile";
  width?: number;
  height?: number;
  device_scale_factor?: number;
  omit_background?: boolean;
  block_banners?: boolean;
  wait_until?: "load" | "domcontentloaded" | "networkidle0" | "networkidle2";
  quality?: number;
  type?: "png" | "jpeg" | "webp";
  selector?: string;
  clip?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  scroll_page?: boolean;
  media?: "screen" | "print";
  wait_for_selector?: string;
  delay_ms?: number;
  timeout_ms?: number;
  headers?: Record<string, string>;
  cookies?: Array<{
    name: string;
    value: string;
    domain?: string;
    path?: string;
    secure?: boolean;
    http_only?: boolean;
  }>;
  basic_auth?: {
    username: string;
    password: string;
  };
  user_agent?: string;
  hide_selectors?: string[];
  css?: string;
  block_ads?: boolean;
  store?: boolean;
  webhook_url?: string;
  webhook_format?: WebhookFormat;
}

export interface ScreenshotWebsiteResponse {
  job_id: string;
  status: "succeeded";
  idempotent_replay: boolean;
  url: string | null;
  expires_at: string | null;
  content_type: string;
  output_bytes: number;
  /** True when the page was still loading at the wait limit, so late content may be missing. */
  partial_load?: boolean;
  credits_used: number;
  balance_remaining: number;
  latency_ms: number;
}

export interface UrlToMarkdownRequest {
  url: string;
  source?: "auto" | "page" | "document";
  only_main_content?: boolean;
  wait_for_selector?: string;
  delay_ms?: number;
  timeout_ms?: number;
  headers?: Record<string, string>;
  cookies?: Array<{
    name: string;
    value: string;
    domain?: string;
    path?: string;
    secure?: boolean;
    http_only?: boolean;
  }>;
  basic_auth?: {
    username: string;
    password: string;
  };
  user_agent?: string;
  hide_selectors?: string[];
  css?: string;
  block_ads?: boolean;
  store?: boolean;
  webhook_url?: string;
  webhook_format?: WebhookFormat;
}

export interface UrlToMarkdownResponse {
  job_id: string;
  status: "succeeded";
  idempotent_replay: boolean;
  markdown: string;
  url: string | null;
  expires_at: string | null;
  /** True when the page was still loading at the wait limit, so late content may be missing. */
  partial_load?: boolean;
  /** HTTP status the page answered with, when the browser reported one. */
  http_status?: number;
  credits_used: number;
  balance_remaining: number;
  latency_ms: number;
}

export interface UrlToJsonRequest {
  url: string;
  schema: Record<string, unknown>;
  instructions?: string;
  wait_for_selector?: string;
  delay_ms?: number;
  timeout_ms?: number;
  headers?: Record<string, string>;
  cookies?: Array<{
    name: string;
    value: string;
    domain?: string;
    path?: string;
    secure?: boolean;
    http_only?: boolean;
  }>;
  basic_auth?: {
    username: string;
    password: string;
  };
  user_agent?: string;
  hide_selectors?: string[];
  css?: string;
  block_ads?: boolean;
  store?: boolean;
  webhook_url?: string;
  webhook_format?: WebhookFormat;
}

export interface UrlToJsonResponse {
  job_id: string;
  status: "succeeded";
  idempotent_replay: boolean;
  data: Record<string, unknown>;
  url: string | null;
  expires_at: string | null;
  /** True when the page was still loading at the wait limit, so late content may be missing. */
  partial_load?: boolean;
  /** HTTP status the page answered with, when the browser reported one. */
  http_status?: number;
  credits_used: number;
  balance_remaining: number;
  latency_ms: number;
}

export interface TranscribeAudioRequest {
  audio_url?: string;
  language?: string;
  task?: "transcribe" | "translate";
  vad_filter?: boolean;
  timestamps?: "none" | "segment" | "word";
  response_format?: "json" | "text" | "srt" | "vtt";
  prompt?: string;
  prefix?: string;
  timestamp_offset_seconds?: number;
  audio_b64?: string;
  response?: "json" | "binary" | "raw";
  store?: boolean;
  webhook_url?: string;
  webhook_format?: WebhookFormat;
}

export interface TranscribeAudioResponse {
  job_id: string;
  status: "succeeded";
  idempotent_replay: boolean;
  text: string;
  format?: "json" | "text" | "srt" | "vtt";
  srt?: string;
  vtt?: string;
  segments?: Array<{
    start: number;
    end: number;
    text: string;
    words?: Array<{
      word: string;
      start: number;
      end: number;
    }>;
  }>;
  words?: Array<{
    word: string;
    start: number;
    end: number;
  }>;
  duration_seconds: number;
  language: string | null;
  url: string | null;
  expires_at: string | null;
  credits_used: number;
  balance_remaining: number;
  latency_ms: number;
}

export interface GenerateImageRequest {
  prompt: string;
  model?: "klein-4b" | "klein-9b" | "dev";
  aspect_ratio?: "1:1" | "16:9" | "9:16" | "4:3" | "3:4" | "3:2" | "2:3" | "4:5" | "5:4" | "21:9";
  resolution?: "standard" | "hd";
  width?: number;
  height?: number;
  transparent_background?: boolean;
  steps?: number;
  seed?: number;
  reference_image_urls?: string[];
  store?: boolean;
  webhook_url?: string;
  webhook_format?: WebhookFormat;
}

export interface GenerateImageResponse {
  job_id: string;
  status: "succeeded";
  idempotent_replay: boolean;
  url: string | null;
  expires_at: string | null;
  content_type: string;
  output_bytes: number;
  credits_used: number;
  balance_remaining: number;
  latency_ms: number;
  model: "klein-4b" | "klein-9b" | "dev";
  width?: number;
  height?: number;
  aspect_ratio?: "1:1" | "16:9" | "9:16" | "4:3" | "3:4" | "3:2" | "2:3" | "4:5" | "5:4" | "21:9";
  seed?: number;
  transparent_background?: boolean;
}

export interface EstimateCostRequest {
  tool?: "bg_remove" | "image_transform" | "html_to_pdf" | "screenshot" | "url_to_markdown" | "url_to_json" | "transcribe" | "image_generate";
  quantity?: number;
  items?: Array<{
    tool: "bg_remove" | "image_transform" | "html_to_pdf" | "screenshot" | "url_to_markdown" | "url_to_json" | "transcribe" | "image_generate";
    quantity?: number;
    model?: "klein-4b" | "klein-9b" | "dev";
    full_page?: boolean;
    duration_seconds?: number;
    width?: number;
    height?: number;
    aspect_ratio?: "1:1" | "16:9" | "9:16" | "4:3" | "3:4" | "3:2" | "2:3" | "4:5" | "5:4" | "21:9";
    resolution?: "standard" | "hd";
    transparent_background?: boolean;
    steps?: number;
    reference_images?: number;
  }>;
  model?: "klein-4b" | "klein-9b" | "dev";
  full_page?: boolean;
  duration_seconds?: number;
  width?: number;
  height?: number;
  aspect_ratio?: "1:1" | "16:9" | "9:16" | "4:3" | "3:4" | "3:2" | "2:3" | "4:5" | "5:4" | "21:9";
  resolution?: "standard" | "hd";
  transparent_background?: boolean;
  steps?: number;
  reference_images?: number;
}

export interface EstimateCostResponse {
  tool?: "bg_remove" | "image_transform" | "html_to_pdf" | "screenshot" | "url_to_markdown" | "url_to_json" | "transcribe" | "image_generate";
  variant?: string;
  quantity?: number;
  unit_credits?: number;
  credits: number;
  usd: number;
  items?: Array<{
    tool: "bg_remove" | "image_transform" | "html_to_pdf" | "screenshot" | "url_to_markdown" | "url_to_json" | "transcribe" | "image_generate";
    variant: string;
    quantity: number;
    unit_credits: number;
    credits: number;
    usd: number;
  }>;
  recommended_pack: {
    pack_id: "2k" | "11k" | "25k" | "150k";
    name: string;
    credits_per_pack: number;
    packs_needed: number;
    total_pack_credits: number;
    total_pack_usd: number;
    effective_usd_per_credit: number;
  };
  covered_by_current_balance?: boolean;
  balance_credits?: number;
}

export interface GetBalanceResponse {
  account_id: string;
  tier: "free" | "paid";
  balance_credits: number;
  monthly_credits: number;
  total_available_credits: number;
  reserved_credits: number;
  credits_expires_at: string | null;
  usd_value: number;
  max_credits_per_call: number | null;
  daily_credit_limit: number | null;
  allowed_tools?: Array<"bg_remove" | "image_transform" | "html_to_pdf" | "screenshot" | "url_to_markdown" | "url_to_json" | "transcribe" | "image_generate"> | null;
  scopes: string[];
  limits?: {
    max_concurrent_jobs: number;
    max_concurrent_browser_jobs: number;
    rpm: number;
  };
}

export interface ListJobsResponse {
  jobs: Array<{
    job_id: string;
    tool: "bg_remove" | "image_transform" | "html_to_pdf" | "screenshot" | "url_to_markdown" | "url_to_json" | "transcribe" | "image_generate";
    variant: string | null;
    status: "running" | "succeeded" | "failed" | "expired";
    credits_used: number;
    content_type: string | null;
    output_bytes: number | null;
    latency_ms: number | null;
    error_code: string | null;
    created_at: string;
    completed_at: string | null;
  }>;
  next_cursor?: string | null;
}

export interface GetJobResponse {
  job_id: string;
  tool: "bg_remove" | "image_transform" | "html_to_pdf" | "screenshot" | "url_to_markdown" | "url_to_json" | "transcribe" | "image_generate";
  variant: string | null;
  status: "running" | "succeeded" | "failed" | "expired";
  idempotent_replay?: boolean;
  url?: string | null;
  expires_at?: string | null;
  content_type?: string | null;
  output_bytes?: number | null;
  credits_used: number;
  balance_remaining?: number;
  latency_ms?: number | null;
  error_code?: string | null;
  error_message?: string | null;
  metadata?: {
    source?: string;
    format?: string;
    viewport?: string;
    full_page?: boolean;
    url?: string;
    chars?: number;
    input_bytes?: number;
    output_bytes?: number;
    bg_color?: string;
    bg_image?: boolean;
    crop?: boolean;
    model?: string;
    width?: number;
    height?: number;
    steps?: number;
    reference_images?: number;
    duration_seconds?: number;
    language?: string | null;
    task?: string;
    timestamps?: string;
    segment_count?: number;
    word_count?: number;
    /** True when the page was still loading at the wait limit, so late content may be missing. */
    partial_load?: boolean;
    /** HTTP status the page answered with, when the browser reported one. */
    http_status?: number;
    /** True when the image came back in a different format from the one requested; see the content type. */
    format_fallback?: boolean;
  };
  created_at?: string;
  completed_at?: string | null;
}

export interface PurgeJobResponse {
  purged: true;
  job_id: string;
  r2_deleted: boolean;
}

export interface UsageResponse {
  window_days: number;
  total_jobs: number;
  succeeded_jobs: number;
  failed_jobs: number;
  total_credits_spent: number;
  by_tool: Array<{
    tool: "bg_remove" | "image_transform" | "html_to_pdf" | "screenshot" | "url_to_markdown" | "url_to_json" | "transcribe" | "image_generate";
    jobs: number;
    credits_spent: number;
  }>;
  by_day?: Array<{
    date: string;
    jobs: number;
    succeeded_jobs: number;
    credits_spent: number;
  }>;
  recent_ledger: Array<{
    id: string;
    entry_type: string;
    delta_credits: number;
    job_id: string | null;
    note: string | null;
    created_at: string;
  }>;
}

export interface BillingPacksResponse {
  credit_usd_value: number;
  sandbox_free_credits: number;
  free_trial_credits: number;
  credit_expiry_days: number;
  free_trial_expiry_days: number;
  tool_prices: {
    bg_remove: number;
    image_transform: number;
    html_to_pdf: number;
    screenshot_viewport: number;
    screenshot_full_page: number;
    url_to_markdown: number;
    url_to_json: number;
    transcribe_per_minute: number;
    flux_klein_4b: number;
    flux_klein_4b_ref: number;
    flux_klein_9b: number;
    flux_klein_9b_extra_mp: number;
    flux_klein_9b_ref: number;
    flux_dev: number;
    flux_dev_ref: number;
  };
  packs: Array<{
    id: "2k" | "11k" | "25k" | "150k";
    name: string;
    price_cents: number;
    price_usd: number;
    credits: number;
    effective_usd_per_credit: number;
    discount_pct: number;
    popular: boolean;
    max_concurrent_jobs?: number;
    max_concurrent_browser_jobs?: number;
    rpm?: number;
  }>;
  subscriptions: Array<{
    id: "starter" | "builder" | "growth" | "scale";
    name: string;
    price_cents: number;
    price_usd: number;
    credits_per_month: number;
    effective_usd_per_credit: number;
    popular: boolean;
    max_concurrent_jobs?: number;
    max_concurrent_browser_jobs?: number;
    rpm?: number;
  }>;
}

export interface WebhookSecretResponse {
  webhook_signing_secret: string;
}

export interface RotateWebhookSecretResponse {
  webhook_signing_secret: string;
  rotated: true;
}

export type WebhookFormat =
  | 'auto'
  | 'spork'
  | 'slack'
  | 'discord'
  | 'telegram'
  | 'teams'
  | 'google_chat'
  | 'mattermost'
  | 'ntfy';

export interface TestWebhookResponse {
  delivery_id: string;
  delivered: boolean;
  format?: WebhookFormat;
  attempts: number;
  http_status: number | null;
  latency_ms: number;
  error_message: string | null;
}

export interface ListWebhookDeliveriesResponse {
  deliveries: Array<{
    delivery_id: string;
    job_id: string | null;
    event_type: string;
    target_url: string;
    attempts: number;
    http_status: number | null;
    ok: boolean;
    /** `pending` while the delivery is in progress, `interrupted` when it was cut off. */
    status: 'delivered' | 'failed' | 'pending' | 'interrupted';
    error_message: string | null;
    latency_ms: number | null;
    created_at: string;
  }>;
}


export type CreditPackId = "2k" | "11k" | "25k" | "150k";

export type SubscriptionPlanId = "starter" | "builder" | "growth" | "scale";

/** Pass exactly one of `pack_id` (one-time credit pack) or `plan_id` (monthly subscription). */
export interface CreateBillingCheckoutRequest {
  pack_id?: CreditPackId;
  plan_id?: SubscriptionPlanId;
  success_url: string;
  cancel_url: string;
}

export interface CreateBillingCheckoutResponse {
  checkout_url: string;
  session_id: string;
  pack_id?: CreditPackId;
  plan_id?: SubscriptionPlanId;
  credits: number;
  price_usd: number;
}

export interface CreateBillingPortalRequest {
  return_url: string;
}

export interface CreateBillingPortalResponse {
  portal_url: string;
}

export interface ListBillingSubscriptionsResponse {
  subscriptions: Array<{
    plan_id: SubscriptionPlanId;
    plan_name: string;
    credits: number;
    monthly_price_cents: number;
    status: string;
    cancel_at_period_end: boolean;
    current_period_end: string | null;
  }>;
}
