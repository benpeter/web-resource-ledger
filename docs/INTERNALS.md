# WRL Worker Internals Reference

**Last verified:** 2026-03-26

**Source files:** `wrangler.toml`, `src/index.js`, `migrations/0001–0016`, `src/db.js`, `src/kv.js`, `src/oauth.js`, `src/stripe-webhook.js`, `src/capture.js`, `src/rate-limits.js`

For request/response schemas, see `openapi.yaml`. For operational procedures, see `OPERATIONS.md`. For audit log events, see `docs/audit-log-schema.md`.

---

## System Overview

WRL is a single Cloudflare Worker (`src/index.js`) that captures web pages via a headless browser and provides a tamper-evident ledger of those captures. It exposes a REST API, a browser-based dashboard, and an MCP endpoint. Bindings: 1 D1 database (20 tables), 1 R2 bucket, 1 KV namespace, 6 rate limiters, 1 browser binding, 6 queue producers, 6 queue consumers (3 main + 3 DLQ queues). Three cron triggers drive scheduled captures, nightly URL rescans, and weekly email digests. Staging is a fully isolated duplicate with separate resources.

---

## Bindings

| Binding Name | Type | Resource | Purpose |
|---|---|---|---|
| `DB` | D1 | `wrl-metadata` | All structured metadata (tenants, captures, keys, sessions, etc.) |
| `BUCKET` | R2 | `wrl-captures` | Capture artifacts (screenshots, HTML, headers, WACZ files) |
| `KV` | KV | `b5cd6168...` | Rate limit counters, OAuth state, first-key one-time display, Stripe event dedup |
| `CAPTURE_RATE_LIMITER` | Rate Limiter | ns `1001` | Per-tenant capture ceiling: 100 req/60s (hard backstop) |
| `VERIFY_RATE_LIMITER` | Rate Limiter | ns `1002` | Per-IP verify ceiling: 60 req/60s |
| `GLOBAL_CAPTURE_LIMITER` | Rate Limiter | ns `1003` | Global capture ceiling: 200 req/60s |
| `ADMIN_RATE_LIMITER` | Rate Limiter | ns `1004` | Per-IP admin ceiling: 30 req/60s |
| `CAPTURE_IP_GUARD` | Rate Limiter | ns `1005` | Per-IP secondary abuse guard: 50 req/60s |
| `AUTH_RATE_LIMITER` | Rate Limiter | ns `1006` | Per-IP auth/account ceiling: 10 req/60s |
| `BROWSER` | Browser | — | Puppeteer headless browser for page rendering |
| `CAPTURE_QUEUE` | Queue Producer | `wrl-captures` | Enqueue capture jobs |
| `CAPTURE_DLQ` | Queue Producer | `wrl-captures-dlq` | Enqueue to capture dead-letter queue |
| `WEBHOOK_QUEUE` | Queue Producer | `wrl-webhooks` | Enqueue outbound webhook deliveries |
| `WEBHOOK_DLQ` | Queue Producer | `wrl-webhooks-dlq` | Enqueue to webhook dead-letter queue |
| `EMAIL_QUEUE` | Queue Producer | `wrl-emails` | Enqueue outbound email notifications |
| `EMAIL_DLQ` | Queue Producer | `wrl-emails-dlq` | Enqueue to email dead-letter queue |

---

## Secrets and Variables

### Secrets (set via `wrangler secret put`)

| Name | Purpose |
|---|---|
| `CAPTURE_API_KEY` | Legacy API key for initial/admin capture auth |
| `SIGNING_KEY` | Ed25519 PKCS8 private key for WACZ signing |
| `ADMIN_KEY` | Admin endpoint authentication key |
| `CORALOGIX_SEND_KEY` | Coralogix log ingestion key |
| `IP_HASH_SEED` | HMAC seed for IP pseudonymization |
| `GITHUB_CLIENT_SECRET` | GitHub OAuth App client secret |
| `SESSION_SECRET` | Hex-encoded 32+ bytes for session cookie HMAC signing |
| `STRIPE_SECRET_KEY` | Stripe secret key (`sk_live_...`) |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret (`whsec_...`) |
| `RESEND_WEBHOOK_SECRET` | Signing secret of the Resend webhook for bounces and complaints (`whsec_...`, Svix format) |
| `RESEND_API_KEY` | Resend API key for transactional email delivery |
| `GOOGLE_WEB_RISK_API_KEY` | Google Web Risk API key (optional; degrades gracefully if absent) |
| `CLOUDFLARE_CACHE_PURGE_TOKEN` | CF API token with Cache Purge permission for the zone |
| `QUALIFIED_TSA_AUTH` | Base64-encoded `user:pass` for eIDAS-qualified TSA HTTP Basic auth |
| `PIRSCH_ACCESS_KEY` | Pirsch access key for server-side events (sign-ups, captures, schedules, billing); no events are sent without it |

### Variables (from `wrangler.toml [vars]`)

| Name | Value | Purpose |
|---|---|---|
| `ENABLE_EDGE_CACHE` | `"true"` | Enable Cloudflare edge caching for capture responses |
| `ANALYTICS_EXCLUDE_TENANTS` | `"gh-398734,default"` | Tenants whose captures are not sent to Pirsch (the founder's tenant and the legacy `CAPTURE_API_KEY` tenant) |
| `OPERATOR_REPORT_EMAIL` | `"bp@ben-peter.com"` | Where the weekly operator report and the daily email about bills go (production only; staging leaves it unset and sends nothing) |
| `CLOUDFLARE_ZONE_ID` | `9b1b321a...` | Zone ID for cache purge API calls |
| `CORALOGIX_ENDPOINT` | `https://ingress.eu2.coralogix.com/logs/v1/singles` | Log ingestion endpoint |
| `APPLICATION_NAME` | `"wrl"` | Application label in Coralogix log payloads |
| `TSA_URL` | `http://timestamp.digicert.com` | Standard timestamp authority |
| `QUALIFIED_TSA_URL` | `https://timestamp.sectigo.com/qualified` | eIDAS-qualified TSA for qualified timestamps |
| `GITHUB_CLIENT_ID` | `Ov23liIG5Of9wSbgcFqW` | GitHub OAuth App client ID (public) |
| `STRIPE_CAPTURE_PRICE_ID` | see `wrangler.toml` | Stripe price for captures, on the meter `captures` |
| `STRIPE_EIDAS_PRICE_ID` | see `wrangler.toml` | Stripe price for qualified timestamps, on the meter `eidas_timestamps`. Both meters add up the reported values (formula `sum`) |
| `STRIPE_PUBLISHABLE_KEY` | `pk_live_51TDsOBR...` | Stripe publishable key (public) for Embedded Checkout in the dashboard; without it the dashboard redirects to Stripe's hosted page |
| `INVOICE_FOOTER` | see `wrangler.toml` | At the bottom of each bill: the seller's name and address, that WRL charges no VAT, and why. `src/billing.js` puts it on a new draft, `src/bills.js` on a draft without it. Unset = no note |
| `RESCAN_CRON` | `"0 3 * * *"` | Cron expression for nightly URL re-scan (must match `[triggers].crons`) |
| `CORS_ORIGINS` | _(unset)_ | Comma-separated allowed origins for CORS preflight; empty = CORS disabled |
| `VERIFICATION_BASE_URL` | _(unset)_ | Origin of the links in emails and webhook payloads (verification, email confirmation, unsubscribe, billing); unset = `https://api.webresourceledger.com` |
| `MAX_BATCH_SIZE` | _(unset)_ | URLs allowed per `POST /v1/captures/batch`; unset = 20, never more than 100 |
| `CAPTURE_RETENTION_DAYS` | _(unset)_ | Captures created more than this many days ago are deleted on the hour, 100 per run, with their R2 objects and threat checks (`src/retention.js`); unset = captures are kept. Staging sets `"30"` |
| `RUN_SLOTS` | _(unset)_ | Captures that runs of schedules and crawls may have in progress at the same time, for all accounts (`src/crawls.js`); unset = 20. Must stay below the `max_concurrency` of the capture queue, so that captures started by a person find a free consumer. Staging sets `"2"` |
| `COMPROMISED_KEYS` | _(unset)_ | JSON of signing key IDs with the time from which others may have had the key, such as `{"ab487612":"2027-01-02T08:00:00Z"}`. `/.well-known/signing-keys` shows it as `compromisedSince`. With an unknown key or no time the list answers 503 (see the key rotation runbook) |
| `CRAWLS_PAUSED` | _(unset)_ | `"1"` stops runs of schedules and crawls from starting pages, and crawls from reading robots.txt and sitemaps; captures in progress finish and all of them go on when it is removed (see OPERATIONS.md) |

---

## D1 Schema

### Core Tables

#### `tenants`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | TEXT | PK, `GLOB '[a-z0-9_-]*'`, length 1–64 | Matches `TENANT_ID_RE`. Self-serve format: `gh-{github_numeric_id}` |
| `config` | TEXT | nullable | JSON: `{ quotas: { capturesPerMonth, storageBytes }, schedules: { maxSchedules }, rateLimit: { capture: { limit, period } }, updatedAt, updatedBy }`. Per-tenant overrides, written whole by `PUT /v1/admin/tenants/{tenantId}/config` |
| `created_at` | TEXT | NOT NULL, default now | ISO 8601 |
| `updated_at` | TEXT | nullable | ISO 8601 |
| `updated_by` | TEXT | nullable | Who last updated |
| `tier` | TEXT | NOT NULL, default `'free'` | App-layer valid values: `VALID_TIERS = ['free', 'pro']` |
| `stripe_customer_id` | TEXT | nullable | Stripe `cus_xxx`. NULL until billing initiated |
| `billing_status` | TEXT | NOT NULL, default `'active'` | App-layer valid values: `VALID_BILLING_STATUSES = ['active', 'grace_period', 'blocked']` |
| `grace_period_end` | TEXT | nullable | ISO 8601. Set with `billing_status = 'grace_period'`, kept when that turns into `blocked` |
| `payment_method_added_at` | TEXT | nullable | ISO 8601. Set when `checkout.session.completed` fires, cleared when the subscription ends (`endPaidPlan`). Not NULL means a paid plan: no capture limit, usage goes to Stripe |
| `plan_ends_at` | TEXT | nullable | ISO 8601. The end of a cancelled plan, from `customer.subscription.updated` (migration 0047, phase 0364) |
| `monthly_limit_cents` | INTEGER | nullable, CHECK `>= 0` | The most the account wants to pay a month, in euro cents (migration 0047, phase 0365). NULL: no limit. Does nothing without `payment_method_added_at` |
| `eidas_qualified` | INTEGER | NOT NULL, default `0` | App-layer 0/1. Per-tenant opt-in for eIDAS qualified timestamps. The default for captures without a choice of their own, of their schedule or of their site |
| `stripe_invoice_amount_cents` | INTEGER | nullable | What Stripe has on the next bill besides this month's usage, in cents: amounts from earlier bills, credits. Read by the meter reporter when an account has new usage; only counts in the month it was read |
| `stripe_invoice_currency` | TEXT | nullable | Its currency (e.g. `eur`) |
| `stripe_invoice_cached_at` | TEXT | nullable | ISO 8601. When it was read |
| `deletion_requested_at` | TEXT | nullable | ISO 8601. Pending account deletion, asked for by the owner in Settings or by the operator: no captures, schedules skipped; the hourly job deletes the account 30 days later (`purgeDueAccounts`) |

#### `captures`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | TEXT | PK, `GLOB 'cap_[a-f0-9]*'`, length 36 | Format: `cap_` + 32 lowercase hex |
| `tenant_id` | TEXT | NOT NULL, FK → `tenants(id)` | |
| `status` | TEXT | NOT NULL, CHECK IN `('pending','complete','failed')` | API maps `quarantined=1` → `status:'quarantined'` in responses; DB remains `'complete'` |
| `url` | TEXT | NOT NULL | Target URL |
| `ip` | TEXT | nullable | Requester IP (pseudonymized) |
| `created_at` | TEXT | NOT NULL | ISO 8601 |
| `completed_at` | TEXT | nullable | ISO 8601 |
| `failed_at` | TEXT | nullable | ISO 8601 |
| `error` | TEXT | nullable | Error message string |
| `retryable` | INTEGER | nullable, CHECK IN `(0,1)` | Whether failure is retryable |
| `render_quality` | TEXT | nullable, CHECK IN `('full','partial')` | |
| `artifacts` | TEXT | nullable | JSON: `{ screenshot, screenshotBefore?, html, headers?, hidden? }` — R2 key paths. `hidden` (phase 0379) is the note of `src/hidden-text.js` about what the page hides, `{ elements, flips }`. It is not signed and in no answer |
| `wacz` | TEXT | nullable | JSON: `{ key, bundleHash, publicKeyBase64, keyId, timestampStatus, qualifiedTimestampStatus }`. Null without `SIGNING_KEY`, and on partial captures made before phase 0138 |
| `render` | TEXT | nullable | JSON: browser render metadata (`waitUntilReached`, `timedOut`, timings, and since phase 0141 `pageHeight`, `screenshotHeight`, `screenshotClipped`, since 0178 `subresourceLimitReached`, since 0180 `httpStatus`, since 0202 `sizeLimitReached`, since 0308 `windowHeight` and `screenshotFallback`, since 0329 `screenshotBlank`, since 0330 `moreScreenshots`, since 0331 `popup`, since 0373 `scrollBox`, since 0375 `screenshotScale`) |
| `capture_settings` | TEXT | nullable | JSON: `{ version, consent?: { library, libraryVersion, action, result, cmpDetected? }, browserLocation?: { colo, country }, headersSource?: 'browser', browserVersion?, pageLoad?: { steps: [{ url, status }] } }`. `pageLoad` (since phase 0343, `src/page-load.js`) has the addresses the browser went through; `status` is null when the browser went to https by itself. Without `headersSource` the headers of a page are from a request of the Worker (before phase 0342). `browserLocation` (since phase 0197) is where the browser session went out to the web, read once per session from `https://www.cloudflare.com/cdn-cgi/trace` |
| `schedule_id` | TEXT | nullable, FK → `schedules(id)` | Added in 0007. NULL for on-demand captures |
| `crawl_id` | TEXT | nullable, FK → `crawls(id)` | Added in 0031. The run that made the capture. NULL for on-demand captures, and 30 days after a run of a schedule ended |
| `quarantined` | INTEGER | NOT NULL, default `0` | App-layer 0/1. Artifact access gate; `1` blocks artifact retrieval |
| `quarantine_reason` | TEXT | nullable | Threat type string, e.g. `'MALWARE'` |
| `quarantined_at` | TEXT | nullable | ISO 8601 |
| `last_threat_check_at` | TEXT | nullable | ISO 8601. Used by re-scan cron |
| `threat_check` | TEXT | nullable | Pre-capture URL check result: `'pass'`, `'unavailable'`, or NULL (pre-0009 rows) |
| `change_summary` | TEXT | nullable | JSON: change detection vs. the previous complete capture of the same URL in the account (any source since phase 0221; scheduled only before). NULL for a first capture. `text.changed` since 0221 |
| `text_hash` | TEXT | nullable | Added in 0022 (phase 0221). `sha256:` + hex SHA-256 of the page text (`pageText` in `src/change-detection.js`) or of the file. Older captures get it when compared |
| `text_changed` | INTEGER | nullable, 0/1 | Added in 0022. 1 when `text_hash` differs from the previous capture of the URL, NULL for a first capture |
| `changed_places` | TEXT | nullable | Added in 0046. JSON: `{ previousCaptureId, addedWords, removedWords, before, after, places, placeCount, hiddenOnly }`, how the text differs from that capture. Written once by `detectChange`, read by the reports and the list of changes. Has words of another capture, so it is not in the public record, and it goes when that capture is deleted |
| `host` | TEXT | nullable | Added in 0021 (phase 0220). The URL's host for sites: lower case, punycode, port only when not the default, no trailing dot (`hostOf` in `src/sites.js`). Index `(tenant_id, host, url, created_at)` |

#### `api_keys`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `key_hash` | TEXT | PK, length 64 | SHA-256 hex of raw key. Raw key never stored |
| `tenant_id` | TEXT | NOT NULL, FK → `tenants(id)` | |
| `scopes` | TEXT | NOT NULL | JSON array, e.g. `["capture","read"]` |
| `name` | TEXT | NOT NULL | Human-readable label |
| `created_at` | TEXT | NOT NULL | ISO 8601 |
| `created_by` | TEXT | NOT NULL | Who created the key |
| `revoked` | INTEGER | NOT NULL, default `0`, CHECK IN `(0,1)` | |
| `revoked_at` | TEXT | nullable | ISO 8601 |

#### `signing_keys`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | TEXT | PK, length 8 | First 8 hex chars of SHA-256(raw public key bytes) |
| `algorithm` | TEXT | NOT NULL, default `'Ed25519'` | |
| `public_key` | TEXT | NOT NULL | Base64-encoded Ed25519 public key |
| `archived_at` | TEXT | NOT NULL | ISO 8601 |

### Billing Tables

#### `usage_counters`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `tenant_id` | TEXT | NOT NULL, FK → `tenants(id)`, PK part | |
| `period` | TEXT | NOT NULL, PK part, GLOB `'[0-9]{4}-[0-9]{2}'`, length 7 | Format: `YYYY-MM` |
| `capture_count` | INTEGER | NOT NULL, default `0`, ≥ 0 | Total captures this period |
| `storage_bytes` | INTEGER | NOT NULL, default `0`, ≥ 0 | Total R2 storage this period |
| `api_call_count` | INTEGER | NOT NULL, default `0`, ≥ 0 | |
| `created_at` | TEXT | NOT NULL, default now | ISO 8601 |
| `updated_at` | TEXT | nullable | ISO 8601 |
| `reported_capture_count` | INTEGER | NOT NULL, default `0` | Stripe meter watermark — value at last successful report |
| `last_reported_at` | TEXT | nullable | ISO 8601 of last successful Stripe meter report |
| `eidas_capture_count` | INTEGER | NOT NULL, default `0` | Captures that received a qualified eIDAS timestamp |
| `reported_eidas_count` | INTEGER | NOT NULL, default `0` | Stripe meter watermark for eIDAS captures |

### Auth Tables

#### `github_users`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `github_id` | INTEGER | PK | GitHub's stable numeric user ID |
| `github_login` | TEXT | NOT NULL | Mutable display name, refreshed on each OAuth callback |
| `tenant_id` | TEXT | NOT NULL, FK → `tenants(id)`, UNIQUE | One GitHub account per tenant |
| `tos_accepted_at` | TEXT | nullable | ISO 8601. NULL until ToS accepted |
| `tos_version` | TEXT | nullable | Retained so future ToS revisions can trigger re-consent |
| `created_at` | TEXT | NOT NULL, default now | ISO 8601 |
| `updated_at` | TEXT | nullable | ISO 8601 |

#### `sessions`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id_hash` | TEXT | PK, length 64 | SHA-256 hex of raw session cookie value. Raw cookie never stored |
| `github_id` | INTEGER | NOT NULL, FK → `github_users(github_id)` | |
| `tenant_id` | TEXT | NOT NULL, FK → `tenants(id)` | Denormalized from `github_users` to avoid JOIN on hot path |
| `created_at` | TEXT | NOT NULL, default now | ISO 8601 |
| `expires_at` | TEXT | NOT NULL | ISO 8601. Expired rows cleaned up by cron |

### Scheduling Tables

#### `schedules`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | TEXT | PK, `GLOB 'sch_[a-f0-9]*'`, length 36 | Format: `sch_` + 32 lowercase hex |
| `tenant_id` | TEXT | NOT NULL, FK → `tenants(id)` | |
| `url` | TEXT | NOT NULL, length ≤ 2048 | Target URL |
| `name` | TEXT | NOT NULL, length 1–128 | |
| `cron` | TEXT | NOT NULL, length ≤ 128 | Cron expression for recurrence |
| `next_run_at` | TEXT | NOT NULL | ISO 8601. Updated after each run |
| `paused` | INTEGER | NOT NULL, default `0`, CHECK IN `(0,1)` | |
| `qualified_timestamp` | INTEGER | nullable, CHECK IN `(0,1)` | Added in 0030. NULL follows `tenants.eidas_qualified`; `1` always requests an eIDAS qualified timestamp, `0` never |
| `crawl` | TEXT | nullable | Added in 0034. JSON: `scope`, `pathPrefix`, `maxDepth`, `maxPages`, `sitemap` and `robots` of a schedule that crawls a website; `url` or `urls` are its start addresses. NULL: it captures its URLs |
| `case_id` | TEXT | nullable, FK → `cases(id)` ON DELETE SET NULL | Added in 0038. The case that gets the changed pages. Each run copies it to its row in `crawls` |
| `last_run_at` | TEXT | nullable | ISO 8601 |
| `last_capture_id` | TEXT | nullable | Most recent capture from this schedule |
| `last_capture_status` | TEXT | nullable | Status of most recent capture |
| `created_at` | TEXT | NOT NULL, default now | ISO 8601 |
| `updated_at` | TEXT | nullable | ISO 8601 |

#### `crawls`

One run over a set of pages (added in 0031, phase 0287). Each run of a schedule is one, with scope `list`, or since phase 0312 with the scope of the schedule's `crawl`. Since phase 0292 `POST /v1/crawls` makes them too, for a website whose links are followed or for a list.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | TEXT | PK, `GLOB 'crl_[a-f0-9]*'`, length 36 | Format: `crl_` + 32 lowercase hex |
| `tenant_id` | TEXT | NOT NULL, FK → `tenants(id)` | |
| `schedule_id` | TEXT | nullable, FK → `schedules(id)` | NULL once the schedule is deleted |
| `name` | TEXT | nullable, 1-128 characters | |
| `scope` | TEXT | NOT NULL, CHECK IN `('list','host','subdomains')` | |
| `start_urls` | TEXT | nullable | JSON array. NULL for a list, whose URLs are its pages |
| `path_prefix`, `max_depth` | TEXT, INTEGER | nullable | NULL without a limit |
| `max_pages` | INTEGER | NOT NULL | The page limit. For a list, its number of pages |
| `use_sitemap`, `ignore_robots` | INTEGER | NOT NULL, default `0` | `0` for a list |
| `qualified_timestamp` | INTEGER | nullable, CHECK IN `(0,1)` | The choice of the crawl, or of the schedule when the run started. NULL follows `tenants.eidas_qualified` |
| `case_id` | TEXT | nullable, FK → `cases(id)` ON DELETE SET NULL | Added in 0038. `advanceCrawls` puts each page into it when its capture starts. In the run of a schedule the queue consumer does it when the capture is done and its text has changed (`addWatchedCapture` in `src/cases.js`) |
| `status` | TEXT | NOT NULL, CHECK IN `('running','waiting','complete','cancelled','stopped')` | Stays `running` until the last capture in progress is done, also when the run was cancelled. The API shows the final status before that (`SHOWN_STATUS` in `src/crawl-store.js`). `waiting`: a crawl that isn't the run of a schedule has no captures left and waits up to 7 days |
| `end_reason` | TEXT | nullable | `all_pages_done`, `page_limit`, `quota`, `account`, `site_refused`, `time_limit` or `cancelled`. Set as soon as pages are left out |
| `waiting_since` | TEXT | nullable | ISO 8601, start of the last wait. Kept when the crawl goes on, because a crawl that waited may take 14 days in all, and others 7 |
| `compared` | TEXT | nullable | JSON written by `compareRuns` one tick after a run of a schedule that crawls has ended: `previousCrawlId`, `previousStartedAt`, `newPages`, `changedPages`, `gonePages` and `at`. Without a run to compare with, `previousCrawlId` is null. NULL for all other crawls and lists |
| `pages_notified_at` | TEXT | nullable | Added in 0034. NULL after the comparison while an email about new and gone pages has to go out, else the time it went out, or of the comparison when there was nothing to tell |
| `hosts` | TEXT | nullable | JSON by host, see [Crawls that follow links](#crawls-that-follow-links). Changed only with `json_patch` (`mergeHosts`), because ticks can overlap |
| `outside_links`, `not_listed` | INTEGER | NOT NULL, default `0` | Links outside the scope, and pages over the limit of stored pages (`max_pages` + 10,000) |
| `skipped_starts` | INTEGER | NOT NULL, default `0` | Times the schedule was due while pages of this run waited |
| `counts` | TEXT | nullable | JSON: pages by state, written when the run ends. Not for runs of schedules: the pages left out by reason, in `reasons` |
| `manifest_state` | TEXT | nullable | `due` for each crawl that isn't the run of a schedule with a list, `done` when the [signed list](#the-signed-list-of-a-crawl) is stored, `failed` when WRL gave up. Retention deletes only runs where it is NULL |
| `manifest_hash` | TEXT | nullable | What WRL signed: `sha256:` + 64 hex. Part of the R2 key of the list |
| `list_tries` | INTEGER | NOT NULL, default `0` | migration 0037. Counted before each try to make the list |
| `notified_at` | TEXT | nullable | When a crawl that a user started had to wait for the first time. The email about it goes out only then |
| `created_at`, `finished_at` | TEXT | | ISO 8601, the times of the ticks |

Active runs are found with `idx_crawls_active`, a partial index. A query for them has to name it (`INDEXED BY`) and repeat its condition `status IN ('running', 'waiting')`, else SQLite reads all runs. `test/crawl-engine.test.js` checks the query plans of a tick.

#### `crawl_pages`

The pages of a run, one row each, in the order of the list or in the order they were found.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `crawl_id`, `n` | TEXT, INTEGER | PK | `n` counts from 1 |
| `url`, `host` | TEXT | NOT NULL | `host` as in `captures.host` |
| `url_key` | TEXT | NOT NULL, UNIQUE per crawl | What two addresses of the same page have in common (`urlKey` in `src/crawl-urls.js`). For a list, the URL itself |
| `depth` | INTEGER | NOT NULL, default `0` | Links away from the start. `0` for a list, `1` for pages from the sitemap |
| `found_by` | TEXT | NOT NULL, CHECK IN `('start','link','sitemap')` | `start` for a list |
| `found_on` | INTEGER | nullable | `n` of the page that has the link |
| `state` | TEXT | NOT NULL, CHECK IN `('queued','capturing','captured','failed','left_out')` | |
| `reason` | TEXT | nullable | Left out: a value of `CrawlPageReason` in `openapi.yaml`. Failed: `no_result` after 90 minutes, `not_started` after an error; NULL when the capture has its own error. Queued: `unchecked` until a tick has compared the page with robots.txt; the API shows NULL |
| `capture_id` | TEXT | nullable | No foreign key: the capture can be deleted |
| `started_at` | TEXT | nullable | ISO 8601, the time of the tick that started it |
| `http_status`, `final_url` | INTEGER, TEXT | nullable | From the capture |
| `links_read` | INTEGER | NOT NULL, default `0` | `1` once the links of the page are pages of the crawl. A crawl ends only when all links are read |

| `change` | TEXT | nullable | `new`, `changed` or `gone` since the run before, written by `compareRuns`. A gone page that no link leads to any more is a row of its own, `left_out` with the reason `not_linked`. The API shows it only with a filter, and it is not in `counts` or in the signed list |

### Deleted Captures

#### `deleted_captures`

What stays of a capture that its owner deleted (migration 0045, phase 0355). `deleteOwnCapture` in `src/retention.js` writes the row in the transaction that deletes the capture, and the public capture routes answer 410 with it. `ON DELETE CASCADE` to the tenant, for the reason given under Case Tables. Captures that a retention job or an operator deletes leave no row.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | TEXT | PK | The ID of the capture |
| `tenant_id` | TEXT | NOT NULL, FK → `tenants(id)` ON DELETE CASCADE | Another account gets a 404 |
| `crawl_id` | TEXT | nullable, indexed | The signed list of the crawl names the capture under `deleted` |
| `completed_at` | TEXT | nullable | ISO 8601. NULL for a capture that failed |
| `bundle_hash`, `wacz_sha256` | TEXT | nullable | `sha256:` and hex. NULL without a signed bundle |
| `deleted_at` | TEXT | NOT NULL | ISO 8601 |

### Case Tables

`cases` and `case_items` came with migration 0036 (phase 0299), `case_records` with 0040 (phase 0333). They and `deleted_captures` are the only tables with `ON DELETE CASCADE`: `src/retention.js` and `deleteTenantRows` delete captures and accounts, and those deletes must also work after a rollback to a Worker that doesn't know cases.

#### `cases`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | TEXT | PK | Format: `case_` + 32 lowercase hex |
| `tenant_id` | TEXT | NOT NULL, FK → `tenants(id)` ON DELETE CASCADE | |
| `name` | TEXT | NOT NULL | One line, 1 to 120 characters, checked in `src/cases.js` |
| `description` | TEXT | NOT NULL, default `''` | Up to 2,000 characters |
| `next_item_no` | INTEGER | NOT NULL, default `1` | Number of the next capture or file record. Never goes down, so a number is not used twice |
| `share_token` | TEXT | nullable, unique when set | NULL: sharing is off. Used from phase 0302 on |
| `share_notes` | INTEGER | NOT NULL, default `0`, CHECK IN `(0,1)` | Whether the shared page shows the notes |
| `shared_at` | TEXT | nullable | ISO 8601 |
| `created_at` | TEXT | NOT NULL | ISO 8601 |
| `updated_at` | TEXT | NOT NULL | ISO 8601. Changes when the owner changes the case, its captures or a note, not when a capture finishes |

#### `case_items`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `case_id` | TEXT | PK part, FK → `cases(id)` ON DELETE CASCADE | |
| `capture_id` | TEXT | PK part, FK → `captures(id)` ON DELETE CASCADE | A capture can be in several cases of its account |
| `item_no` | INTEGER | NOT NULL, unique per case | Starts at 1 |
| `note` | TEXT | NOT NULL, default `''` | Up to 2,000 characters |
| `added_at` | TEXT | NOT NULL | ISO 8601 |

`createCapture` writes the capture row and its case item in one `db.batch`, and `addCaseItemStatements` takes the account of the case and of the capture from the rows, so an item of another account can't be written. Crawls and schedules use `addCaseItemIfRoomStatements`, which writes nothing once the case has 500 captures.

#### `case_records`

The file records in a case (`src/case-files.js`). A table of its own, because `case_items.capture_id` is NOT NULL. `item_no` comes from `cases.next_item_no` like that of a capture, and both tables together hold at most 500 rows per case.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `case_id` | TEXT | PK part, FK → `cases(id)` ON DELETE CASCADE | |
| `record_id` | TEXT | PK part, FK → `file_records(id)` ON DELETE CASCADE | Indexed. A record can be in several cases of its account |
| `item_no` | INTEGER | NOT NULL, unique per case | Not used by a capture of the case either |
| `note` | TEXT | NOT NULL, default `''` | Up to 2,000 characters |
| `added_at` | TEXT | NOT NULL | ISO 8601 |

### File Record Tables

#### `file_records`

Hashes of files the account has, signed and timestamped (`src/records.js`). WRL never gets the files. Only the account reads its rows, and every query has `tenant_id` in it. The one public place is the shared page of a case, which lists the records its owner put in, without the signature files.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | TEXT | PK | Format: `rec_` + 32 lowercase hex |
| `tenant_id` | TEXT | NOT NULL, FK → `tenants(id)` | Indexed with `created_at` and `id` for the list |
| `created_at` | TEXT | NOT NULL | ISO 8601, the same time as in `datapackage` |
| `tool` | TEXT | NOT NULL | `webpage` or the app, as the account stated it |
| `note` | TEXT | nullable | For the account only; not in the signed files |
| `file_count` | INTEGER | NOT NULL | 1 to 20 |
| `total_bytes` | INTEGER | NOT NULL | At most 524288000 |
| `bundle_hash` | TEXT | NOT NULL | `sha256:` + 64 hex, what the signature and the timestamps cover |
| `key_id` | TEXT | NOT NULL | Signing key |
| `timestamp_status` | TEXT | NOT NULL | Always `present`: without the timestamp there is no row |
| `qualified_timestamp_status` | TEXT | NOT NULL | `present`, `failed` or `skipped` |
| `datapackage` | TEXT | NOT NULL | datapackage.json as text, exactly as served. For a web page, `wrlRecord.page` has the address and the time the account typed in; the API's `pageUrl` and `seenAt` are read from it |
| `digest` | TEXT | NOT NULL | datapackage-digest.json as text, exactly as served |

### Change Notification Tables

#### `change_watches`

What an account set for the changes of a schedule, a site or a page (added in 0035, phase 0310, `src/change-watches.js`). The API calls it a change notification. At most 5,000 rows per account.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | TEXT | PK | Format: `wat_` + 32 hex |
| `tenant_id` | TEXT | NOT NULL, FK → `tenants(id)` | |
| `scope`, `target` | TEXT | NOT NULL, UNIQUE with `tenant_id`, `scope` IN `('schedule','site','page')` | `target` is the schedule ID, the host as in `captures.host`, or the URL. No foreign key: `deleteSchedule` deletes the row |
| `email` | TEXT | NOT NULL, default `'off'`, CHECK IN `('off','daily','immediate')` | |
| `weekly` | INTEGER | NOT NULL, default `0`, CHECK IN `(0,1)` | Added in 0046. `1` with `email = 'daily'` is the choice `weekly` of the API. The Worker from before 0046 then sends a daily email |
| `min_words` | INTEGER | NOT NULL, default `1`, 1 to 10000 | |
| `ignore_numbers`, `muted` | INTEGER | NOT NULL, default `0`, CHECK IN `(0,1)` | `muted` only for a page |
| `ignore_hidden` | INTEGER | NOT NULL, default `0`, CHECK IN `(0,1)` | Added in 0048. `1` leaves out text that the page hides |
| `ignore_selectors` | TEXT | nullable | JSON array of CSS selectors, checked with `HTMLRewriter` when saved |
| `last_change_at` | TEXT | nullable | ISO 8601, the newest row in `change_events` |
| `last_email_at` | TEXT | nullable | ISO 8601. When the last email of `email = 'immediate'` went out; the next one waits an hour. With `weekly = 1` the end of the last week that was reported, at first the time of the choice |
| `created_at`, `updated_at` | TEXT | NOT NULL | ISO 8601. The first comparison uses the last capture from before `created_at` |

#### `change_events`

A change that was reported for a watch (`src/change-notifications.js`). The newest row of a watch and page is the version the next capture is compared with, so the retention job keeps it.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | TEXT | PK | Format: `chg_` + 32 hex |
| `tenant_id` | TEXT | NOT NULL, FK → `tenants(id)` | |
| `watch_id`, `capture_id` | TEXT | NOT NULL, UNIQUE together | A capture is reported once. No foreign keys: the capture can be deleted |
| `previous_capture_id` | TEXT | NOT NULL | The capture it was compared with |
| `crawl_id` | TEXT | nullable | The run that made the capture |
| `url` | TEXT | NOT NULL | |
| `kind` | TEXT | NOT NULL, CHECK IN `('text','error','back')` | |
| `added_words`, `removed_words` | INTEGER | nullable | NULL for an error, a file and a text over 500 KB |
| `before_text`, `after_text` | TEXT | nullable, at most 200 characters | The first place that differs, without web addresses |
| `places` | TEXT | nullable | Added in 0046. JSON: `{ count, shown: [{ before, after }] }`, up to three places that differ, those with a price first (`src/changed-places.js`). NULL for an error, a file, a text over 500 KB and older rows |
| `http_status`, `previous_status` | INTEGER | nullable | |
| `created_at` | TEXT | NOT NULL | ISO 8601 |
| `emailed_at` | TEXT | nullable | NULL: waits for an email. `src/change-emails.js` sets it before it sends, so a change is never sent twice. For a watch with `email = 'off'` the time of the change |

### Webhook Tables

#### `webhooks`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | TEXT | PK, `GLOB 'whk_[a-f0-9]*'`, length 36 | Format: `whk_` + 32 lowercase hex |
| `tenant_id` | TEXT | NOT NULL, FK → `tenants(id)` | |
| `url` | TEXT | NOT NULL, length ≤ 2048 | Delivery endpoint |
| `name` | TEXT | NOT NULL | Human label |
| `secret` | TEXT | NOT NULL | HMAC signing secret for delivery payloads |
| `events` | TEXT | NOT NULL | JSON array, e.g. `["capture.complete","capture.failed"]` |
| `active` | INTEGER | NOT NULL, default `1`, CHECK IN `(0,1)` | |
| `created_at` | TEXT | NOT NULL, default now | ISO 8601 |
| `updated_at` | TEXT | nullable | ISO 8601 |

### Notification Tables

#### `notification_preferences`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `tenant_id` | TEXT | PK, FK → `tenants(id)` | Row created lazily on first PUT |
| `email` | TEXT | nullable, length 3–320 | Notification address |
| `email_verified` | INTEGER | NOT NULL, default `0`, CHECK IN `(0,1)` | |
| `email_source` | TEXT | NOT NULL, default `'github'`, CHECK IN `('github','manual')` | Origin of email address |
| `notify_capture_failure` | INTEGER | NOT NULL, default `1`, CHECK IN `(0,1)` | |
| `notify_approaching_limit` | INTEGER | NOT NULL, default `1`, CHECK IN `(0,1)` | |
| `notify_limit_reached` | INTEGER | NOT NULL, default `1`, CHECK IN `(0,1)` | |
| `notify_invoice_generated` | INTEGER | NOT NULL, default `1`, CHECK IN `(0,1)` | |
| `notify_payment_failure` | INTEGER | NOT NULL, default `1`, CHECK IN `(0,1)` | |
| `notify_weekly_digest` | INTEGER | NOT NULL, default `1`, CHECK IN `(0,1)` | |
| `notify_site_check_problems` | INTEGER | NOT NULL, default `1`, CHECK IN `(0,1)` | migration 0024 |
| `notify_site_ownership` | INTEGER | NOT NULL, default `1`, CHECK IN `(0,1)` | migration 0027 |
| `notify_site_first_run` | INTEGER | NOT NULL, default `1`, CHECK IN `(0,1)` | migration 0029 |
| `notify_page_changes` | INTEGER | NOT NULL, default `1`, CHECK IN `(0,1)` | migration 0035. Sends nothing without a `change_watches` row with emails |
| `notify_crawl_finished` | INTEGER | NOT NULL, default `1`, CHECK IN `(0,1)` | migration 0033. A crawl that is done, stopped or waiting (`src/crawl-emails.js`) |
| `created_at` | TEXT | NOT NULL, default now | ISO 8601 |
| `updated_at` | TEXT | nullable | ISO 8601 |
| `pending_email` | TEXT | nullable | New address awaiting verification. NULL when no verification in flight |
| `verification_sent_at` | TEXT | nullable | ISO 8601. Used to enforce 60-second resend cooldown |

#### `notification_sent`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `tenant_id` | TEXT | NOT NULL, FK → `tenants(id)`, PK part | |
| `period` | TEXT | NOT NULL, PK part, GLOB `'[0-9]{4}-[0-9]{2}'`, length 7 | Format: `YYYY-MM` |
| `event_type` | TEXT | NOT NULL, PK part | The notification type, e.g. `'approaching_limit'`, `'limit_reached'`, or the `dedupKey` of an email that has its own monthly limit: `'approaching_storage_limit'` (phase 0200), `'batch_refused'` (phase 0200), `'approaching_monthly_limit:EUR 20.00'` and `'monthly_limit_reached:EUR 20.00'` (phase 0365, with the amount, so another limit gets its own emails) |
| `sent_at` | TEXT | NOT NULL, default now | ISO 8601. Dedup: at most one send per (tenant, period, event_type) |

### Threat Intelligence Tables

#### `threat_checks`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | INTEGER | PK AUTOINCREMENT | |
| `capture_id` | TEXT | NOT NULL, FK → `captures(id)` | |
| `checked_at` | TEXT | NOT NULL | ISO 8601 |
| `verdict` | TEXT | NOT NULL, CHECK IN `('safe','threat')` | |
| `threat_types` | TEXT | nullable | Raw threat type string(s) from provider. NULL on safe |
| `source` | TEXT | NOT NULL, default `'web_risk'` | Provider identifier |

### ID Format Conventions

| Entity | Format | Example |
|---|---|---|
| Tenant (self-serve) | `gh-{github_numeric_id}` | `gh-12345678` |
| Tenant (admin-provisioned) | `[a-z0-9_-]{1,64}` | `acme-corp` |
| Capture | `cap_` + 32 hex | `cap_a1b2c3d4...` |
| Webhook | `whk_` + 32 hex | `whk_e5f6a7b8...` |
| Schedule | `sch_` + 32 hex | `sch_c9d0e1f2...` |
| Crawl (also a run of a schedule) | `crl_` + 32 hex | `crl_a1b2c3d4...` |
| Case | `case_` + 32 hex | `case_0f1e2d3c...` |
| File record | `rec_` + 32 hex | `rec_a3b4c5d6...` |
| API key hash | 64 hex (SHA-256) | `a1b2c3...` (64 chars) |
| Session hash | 64 hex (SHA-256) | `d4e5f6...` (64 chars) |
| Signing key ID | 8 hex | `a1b2c3d4` |

---

## API Routes

Special-case routes handled before the regex router: `POST /mcp`, `OPTIONS /mcp`, `OPTIONS /v1/captures`.

`HEAD` runs as `GET` and drops the body on the paths in `HEAD_PATHS` (`src/index.js`): `/health`, `/favicon.ico`, `/ui`, `/v1/verify/{id}` (a capture or a crawl), `/v1/crawls/{id}/manifest`, `/v1/shared-cases/{token}`, `/v1/captures/{id}` with its status, certificate and artifacts, `/.well-known/signing-key(s)` and `/.well-known/security.txt`. Link checkers and uptime monitors send `HEAD`. Other paths answer `HEAD` with 404, so GET routes with side effects (the one-time first key, the emailed links) never run on it.

`GET /v1/verify/{id}` serves the HTML page when `wantsHtml()` (`src/cache.js`) says so: the request accepts `text/html`, or it accepts anything and its user agent is a link-preview client (`LINK_PREVIEW_AGENTS`: Slack, X, Facebook, LinkedIn, Discord, WhatsApp, Telegram, Teams, Mastodon, Bluesky). The same function picks the cache key's `_fmt`, so a cached JSON answer never goes to a preview client. The page's Open Graph tags (`previewCardTags` in `src/verify-page.js`) name the captured URL and time and use the landing site's card image.

`GET /v1/shared-cases/{token}` (`src/shared-case.js`) uses `wantsHtml()` too, but its page is made on the server and has no script. It is never cached. The token in the path is the only key to the case and is stored as it is, because the owner copies the link again later. Nothing may log the token or the path. The link points to the verify host: there is no session cookie there, so a recipient who is signed in to WRL still gets the bundles of an account that isn't theirs.

For request/response schemas, see `openapi.yaml`.

| Method | Path | Auth | Rate Limit | Surface |
|---|---|---|---|---|
| GET | `/favicon.ico` | none | — | infra |
| GET | `/health` | none | — | infra |
| GET | `/ui` | none | — | ui |
| GET | `/tools/link-rot-checker` | none | — | tool |
| POST | `/tools/link-check` | none | verify (key `link-check:<ip>`) | tool |
| GET | `/tools/link-check/{run}` | none | — | tool |
| GET | `/admin` | none | — | admin |
| POST | `/mcp` | api-key (none for `initialize`, `ping`, `tools/list`, `server/discover`, `resources/list`, `resources/templates/list`, `prompts/list`) | verify (keyless only) | infra |
| POST | `/v1/captures/batch` | dual | capture | public-api |
| POST | `/v1/sitemap` | dual | sitemap | public-api |
| POST | `/v1/captures` | dual | capture | public-api |
| GET | `/v1/captures` | dual | list | public-api |
| GET | `/v1/captures/{captureId}/status` | none (optional dual) | — | public-api |
| GET | `/v1/captures/{captureId}` | none (optional dual) | — | public-api |
| DELETE | `/v1/captures/{captureId}` | dual | — | public-api |
| GET | `/v1/captures/{captureId}/artifacts/{type}` | none (optional dual) | — | public-api |
| GET | `/v1/captures/{captureId}/certificate` | none (optional dual) | — | public-api |
| GET | `/v1/captures/{captureId}/diff/{baseId}` | dual | — | public-api |
| GET | `/v1/verify/{captureId}` | none | verify | public-api |
| GET | `/v1/verify/{crawlId}` | none | verify | public-api |
| GET | `/.well-known/signing-key` | none | verify | public-api |
| GET | `/.well-known/signing-keys` | none | verify | public-api |
| GET | `/.well-known/security.txt` | none | — | infra |
| POST | `/v1/admin/keys` | admin-key | admin | admin |
| GET | `/v1/admin/keys` | admin-key | admin | admin |
| DELETE | `/v1/admin/keys/{keyHash}` | admin-key | admin | admin |
| GET | `/v1/admin/usage` | admin-key | admin | admin |
| POST | `/v1/admin/cache/purge` | admin-key | admin | admin |
| GET | `/v1/admin/tenants/{tenantId}/config` | admin-key | admin | admin |
| PUT | `/v1/admin/tenants/{tenantId}/config` | admin-key | admin | admin |
| GET | `/v1/admin/tenants` | admin-key | admin | admin |
| GET | `/v1/admin/tenants/{tenantId}` | admin-key | admin | admin |
| DELETE | `/v1/admin/tenants/{tenantId}` | admin-key | admin | admin |
| POST | `/v1/admin/tenants/{tenantId}/deletion` | admin-key | admin | admin |
| DELETE | `/v1/admin/tenants/{tenantId}/deletion` | admin-key | admin | admin |
| DELETE | `/v1/admin/tenants/{tenantId}/captures` | admin-key | admin | admin |
| DELETE | `/v1/admin/captures/{id}/quarantine` | admin-key | admin | admin |
| GET | `/v1/admin/overview` | admin-key | admin | admin |
| POST | `/v1/webhooks` | dual | — | public-api |
| GET | `/v1/webhooks` | dual | — | public-api |
| DELETE | `/v1/webhooks/{webhookId}` | dual | — | public-api |
| POST | `/v1/webhooks/{webhookId}/ping` | dual | — | public-api |
| PATCH | `/v1/webhooks/{webhookId}` | dual | — | public-api |
| POST | `/v1/webhooks/{webhookId}/redeliver` | dual | — | public-api |
| POST | `/v1/schedules` | dual | capture | public-api |
| POST | `/v1/schedules/estimate` | dual | — | public-api |
| GET | `/v1/schedules` | dual | — | public-api |
| GET | `/v1/schedules/{scheduleId}` | dual | — | public-api |
| PATCH | `/v1/schedules/{scheduleId}` | dual | — | public-api |
| DELETE | `/v1/schedules/{scheduleId}` | dual | — | public-api |
| POST | `/v1/crawls` | dual | capture | public-api |
| POST | `/v1/crawls/estimate` | dual | crawl_estimate | public-api |
| GET | `/v1/crawls` | dual | — | public-api |
| GET | `/v1/crawls/{crawlId}` | dual | — | public-api |
| GET | `/v1/crawls/{crawlId}/pages` | dual | — | public-api |
| POST | `/v1/crawls/{crawlId}/cancel` | dual | — | public-api |
| GET | `/v1/crawls/{crawlId}/manifest` | none | verify | public-api |
| POST | `/v1/cases` | dual | — | public-api |
| GET | `/v1/cases` | dual | — | public-api |
| GET | `/v1/cases/{caseId}` | dual | — | public-api |
| PATCH | `/v1/cases/{caseId}` | dual | — | public-api |
| DELETE | `/v1/cases/{caseId}` | dual | — | public-api |
| POST | `/v1/cases/{caseId}/captures` | dual | — | public-api |
| PATCH | `/v1/cases/{caseId}/captures/{captureId}` | dual | — | public-api |
| DELETE | `/v1/cases/{caseId}/captures/{captureId}` | dual | — | public-api |
| POST | `/v1/cases/{caseId}/records` | dual | — | public-api |
| PATCH | `/v1/cases/{caseId}/records/{recordId}` | dual | — | public-api |
| DELETE | `/v1/cases/{caseId}/records/{recordId}` | dual | — | public-api |
| POST | `/v1/cases/{caseId}/report` | dual | — | public-api |
| GET | `/v1/cases/{caseId}/export` | dual | — | public-api |
| PUT | `/v1/cases/{caseId}/share` | dual | — | public-api |
| DELETE | `/v1/cases/{caseId}/share` | dual | — | public-api |
| GET | `/v1/shared-cases/{shareToken}` | none | verify | public-api |
| POST | `/v1/records` | dual | capture | public-api |
| GET | `/v1/records` | dual | — | public-api |
| GET | `/v1/records/{recordId}` | dual | — | public-api |
| GET | `/v1/records/{recordId}/bundle` | dual | — | public-api |
| DELETE | `/v1/records/{recordId}` | dual | — | public-api |
| GET | `/v1/change-notifications` | dual | — | public-api |
| PUT | `/v1/change-notifications/{scope}/{target}` | dual | — | public-api |
| DELETE | `/v1/change-notifications/{scope}/{target}` | dual | — | public-api |
| GET | `/v1/sites` | dual | — | public-api |
| GET | `/v1/sites/{host}` | dual | — | public-api |
| GET | `/v1/sites/{host}/pages` | dual | — | public-api |
| GET | `/v1/sites/{host}/history` | dual | — | public-api |
| GET | `/v1/sites/{host}/changes` | dual | — | public-api |
| PUT | `/v1/sites/{host}` | dual | capture | public-api |
| DELETE | `/v1/sites/{host}` | dual | capture | public-api |
| POST | `/v1/sites/{host}/hook` | dual | capture | public-api |
| DELETE | `/v1/sites/{host}/hook` | dual | capture | public-api |
| POST | `/v1/sites/{host}/check` | dual | capture | public-api |
| POST | `/v1/sites/{host}/sitemap` | dual | capture | public-api |
| POST | `/v1/sites/{host}/ownership` | dual | capture | public-api |
| DELETE | `/v1/sites/{host}/ownership` | dual | capture | public-api |
| POST | `/v1/sites/{host}/ownership/check` | dual | capture | public-api |
| POST | `/v1/hooks/site/{token}` | none | — | public-api |
| GET | `/v1/hooks/site/{token}` | none | — | public-api |
| GET | `/auth/login` | none | auth | auth |
| GET | `/auth/callback` | none | auth | auth |
| POST | `/auth/logout` | none | auth / session | auth |
| GET | `/auth/session` | none | auth / session | auth |
| POST | `/auth/email` | none | auth | auth |
| GET | `/auth/email/verify` | none | auth | auth |
| POST | `/auth/email/verify` | none | auth | auth |
| GET | `/v1/account/first-key` | session | auth / session | account |
| POST | `/v1/account/first-key/ack` | session | auth | account |
| GET | `/v1/account/keys` | session | auth / session | account |
| POST | `/v1/account/keys` | session | auth | account |
| DELETE | `/v1/account/keys/{keyHash}` | session | auth | account |
| POST | `/v1/account/tos` | session | auth | account |
| GET | `/v1/account/usage` | dual | auth / session | account |
| GET | `/v1/account/settings` | session | auth / session | account |
| PATCH | `/v1/account/settings` | session | auth | account |
| GET | `/v1/account/export` | session | auth / session | account |
| GET | `/v1/account/export/list.{format}` | session | auth / session | account |
| GET | `/v1/account/export/bundles` | session | auth / session | account |
| POST | `/v1/account/deletion` | session | auth | account |
| DELETE | `/v1/account/deletion` | session | auth | account |
| GET | `/v1/account/notifications` | session | auth / session | notification |
| PUT | `/v1/account/notifications` | session | auth | notification |
| POST | `/v1/account/notifications/resend-verification` | session | auth | notification |
| GET | `/v1/notifications/unsubscribe` | none | auth | notification |
| POST | `/v1/notifications/unsubscribe` | none | auth | notification |
| GET | `/v1/notifications/verify-email` | none | auth | notification |
| POST | `/v1/notifications/verify-email` | none | auth | notification |
| POST | `/v1/billing/checkout` | session | auth | billing |
| POST | `/v1/billing/portal` | session | auth | billing |
| POST | `/v1/stripe/webhook` | signature | — | billing |
| POST | `/v1/resend/webhook` | signature | — | notification |

**Auth values:** `api-key` = `Authorization: Bearer {key}`; `admin-key` = admin key from `ADMIN_KEY` secret; `session` = `__Host-wrl_session` cookie (HMAC-signed), and until the user accepts the terms every `/v1/account/*` and `/v1/billing/*` route except `/v1/account/tos` answers 403; `dual` = session cookie first, then API key fallback; `signature` = webhook signature verification (Stripe's, or Svix for Resend); `none` = unauthenticated; `none (optional dual)` = public access unless credentials presented (bad credentials → 401).

**Request auth context:** the fetch gates attach the verified caller for the handler: `env._session` on account and billing routes, `env._captureAuth` on capture GET routes (unset when no credentials were sent). Workers pass one `env` object to every request an isolate serves, so `fetch()` starts with `env = Object.create(env)`; the fields land on a per-request object that inherits the bindings. Store any new request state the same way, never on the shared `env`.

---

## KV Key Patterns

| Pattern | Value | TTL | Purpose | Module |
|---|---|---|---|---|
| `rl:{tenantId}:{group}:{windowId}` | Integer string | `period * 2` seconds | Per-tenant fixed-window rate limit counter (one key per clock minute for a 60 s period) | `src/kv.js` |
| `oauth_state:{state}` | JSON `{ codeVerifier, createdAt }` | 600s | OAuth PKCE state and code verifier, single-use | `src/oauth.js` |
| `first_key:{tenantId}` | Raw API key string | 86400s (24 hours) | One-time first API key display for new self-serve tenants; deleted when shown | `src/oauth.js`, `src/email-login.js` |
| `bills:{YYYY-MM-DD}` | JSON `{ moved, closed, done }` | 172800s (2 days) | How far the daily look at the bills got; `done` when the email of the day is out | `src/bills.js` |
| `stripe_evt:{eventId}` | `'1'` | 604800s (7 days) | Stripe webhook event idempotency dedup | `src/stripe-webhook.js` |
| `link-check:{run}:{seq}` | JSON `{ checkedAt, results }` | none | One batch (up to 10 URLs) of a Link Rot Checker run; `GET /tools/link-check/{run}` reads seq 0 to 9. Kept so shared links keep working | `src/link-check.js` |

---

## R2 Object Key Patterns

| Key Pattern | Content Type | Purpose |
|---|---|---|
| `captures/{captureId}/screenshot.png` | `image/png` | Post-interaction screenshot |
| `captures/{captureId}/screenshot-2.png` to `screenshot-5.png` | `image/png` | Further screenshots of a page of more than 8,000 px (phase 0330) |
| `captures/{captureId}/screenshot-uncovered.png` | `image/png` | The page after WRL pressed Escape at a popup (phase 0331) |
| `captures/{captureId}/screenshot-before.png` | `image/png` | Pre-interaction screenshot (when cookie consent dialog dismissed) |
| `captures/{captureId}/rendered.html` | `text/plain` | Rendered HTML source (`Content-Disposition: attachment`) |
| `captures/{captureId}/text.txt` | `text/plain; charset=utf-8` | Text of the page (`pageText()` of the HTML). Captures from before phase 0335 have none |
| `captures/{captureId}/headers.json` | `application/json` | `{ source, url, status, statusText, headers }` of the page load, without cookie values. No `source` and `url` when the Worker made the request: a file it fetched, and every page before phase 0342 |
| `captures/{waczHash}.wacz` | `application/wacz+zip` | WACZ bundle (keyed by content hash, not capture ID) |
| `crawls/{crawlId}/{manifestHash}.zip` | `application/zip` | Signed list of a crawl. `customMetadata.keyId` names the key it was signed with |

---

## Queues

| Queue Name | Binding | Max Batch | Max Retries | DLQ | Handler |
|---|---|---|---|---|---|
| `wrl-captures` | `CAPTURE_QUEUE` | 1 | 3 | `wrl-captures-dlq` | `handleCaptureMessage` |
| `wrl-captures-dlq` | `CAPTURE_DLQ` | 1 | 0 | — | `handleDlqMessage` |
| `wrl-webhooks` | `WEBHOOK_QUEUE` | 1 | 3 | `wrl-webhooks-dlq` | `handleWebhookMessage` |
| `wrl-webhooks-dlq` | `WEBHOOK_DLQ` | 1 | 0 | — | `handleWebhookDlqMessage` |
| `wrl-emails` | `EMAIL_QUEUE` | 1 | 3 | `wrl-emails-dlq` | `handleEmailMessage` |
| `wrl-emails-dlq` | `EMAIL_DLQ` | 1 | 0 | — | `handleEmailDlqMessage` |

`max_concurrency`: captures = 30, webhooks = 20, emails = 5. Runs of schedules and crawls use at most 20 of the 30 (`RUN_SLOTS`). `max_batch_size = 1` on all queues to isolate failures per message.

### Capture message lifecycle

A capture job goes through `wrl-captures` like this (`handleCaptureMessage` in `src/index.js`, `performCapture` in `src/capture.js`):

1. **Idempotency guard.** If the capture is already `complete`, `failed` or `quarantined` in D1, the message is acked and nothing else happens. Redeliveries are harmless.
2. **Render and bundle.** When the address ends like a file (`mayBeFile` in `src/page-response.js`), `performCapture` first asks for it with a request of the Worker, which gets 3 s (`FETCH_PROBE_MS`): a 2xx answer whose content type isn't HTML is a file, which `performFetchCapture` GETs (up to `MAX_FETCH_BYTES`, 25 MB, no redirects), stores as `captures/<id>/resource` and signs as the WARC's main resource record, without a browser (phase 0209). The file is in memory once: `buildWarc` and `buildWacz` return lists of byte arrays that hold it as it is, and the bundle goes to R2 as a stream (phase 0309). Otherwise `performCapture` renders the page and stores the response headers the browser got with it (`responseRecord`, phase 0342), or the file if the browser got one, checks for a bot check (`classifyBotCheck`: Cloudflare since phase 0121, DataDome since 0199), builds the WACZ and requests the timestamps. On success it writes `complete`, increments usage and emits `capture.complete` analytics, webhooks and email. Before the webhooks, `detectChange` compares the capture with the one before it and `reportChange` with the version that was reported last (phase 0310), which can send `capture.changed`. Usage is counted here only, never at enqueue (phase 0120).
3. **Non-retryable failure** (`retryable: false`, e.g. bot check, invalid TLS, blank page, private address). `performCapture` has already written `failed` with the reason. The message is acked. No DLQ, no usage increment.
4. **Retryable failure.** The reason of this attempt is stored in `captures.error` while the status stays `pending` (`recordAttemptError`; the API shows `error` only once a capture failed). The message is retried with exponential backoff: `min(10 * 2^(attempt-1), 300)` seconds, i.e. 10 s, 20 s, 40 s. `capture.retry` is logged with `retryReason`.
5. **Retries exhausted.** After the fourth attempt (`max_retries = 3`, `CAPTURE_MAX_ATTEMPTS = 4`) the queue moves the message to `wrl-captures-dlq`. `handleDlqMessage` calls `failCaptureAfterRetries`, which keeps the last stored reason and adds "WRL tried 4 times.", then dispatches `capture.failed` webhooks and email and logs `capture.dlq`. The "[WRL] Captures Dead-Lettered" alert counts these (phase 0123).
6. **Catastrophic error** (an exception escapes the handler, e.g. a D1 outage). The catch-all records the reason and retries with the same backoff; on the fourth attempt it fails the capture directly with `failCaptureAfterRetries` and logs `capture.fail`, which the "[WRL] Capture Failures" alert counts. This path sends no webhook or email: it runs when D1 fails, and the webhook lookup needs D1 too.
7. **Lost message.** If the message never comes back (8 captures from July to September 2026 stayed pending that way), `failStaleCaptures` in `src/stale-captures.js` fails the capture on the hour once it is 24 hours old, keeping a recorded attempt reason, and logs `capture.stale_fail`. Since phase 0169 it then dispatches the `capture.failed` webhooks and the failure email, as the DLQ handler does.

Webhook and email deliveries work differently: they retry on a fixed schedule of 60 s, 300 s and 900 s (`webhookRetryDelay`, `emailRetryDelay`) and only for failures that may pass later (5xx, 429, network errors). Permanent answers (webhook 400/422, email 401/403) are acked without retry, and a webhook deleted after enqueue is acked silently. Once the schedule is exhausted the handler acks the message itself, so their DLQ handlers mostly see messages that crashed the consumer; they only log, the per-attempt `webhook.deliver_fail` / `email.*` events carry the history.

---

## Cron Triggers

| Expression | Handler | Purpose |
|---|---|---|
| `*/1 * * * *` | `handleScheduledTick`, `advanceCrawls`, `sendChangeEmails` + hourly `reportPendingMeterEvents`, `runBills`, `failStaleCaptures`, `purgeExpiredSignIns`, `purgeDueAccounts` | Create a run for each due schedule, then start the pages of the runs (see [Run engine](#run-engine)), and send the emails about page changes that are due (see [Change emails](#change-emails)). On the hour: flush pending Stripe meter events, from 06:00 UTC and until it worked once that day move bills under EUR 5 to the next one and email the operator about the drafts (phase 0377), fail captures still pending 24 hours after creation (phase 0139), delete expired sessions and sign-in links a day past their expiry, and delete the accounts whose owner asked for it 30 days ago (`src/account-deletion.js`), up to 1,000 captures an hour |
| `0 3 * * *` | `handleRescanTick` | Nightly re-scan of complete non-quarantined captures for threat changes: each URL not checked in the last 12 hours, up to 500 a run (a 24-hour cutoff skipped most URLs every second night until phase 0170). Captures an operator released from quarantine (a `threat_checks` row with `source = 'operator'`) are neither checked nor quarantined again (phase 0206) |
| `0 9 * * MON` | `handleWeeklyDigest`, `runRetentionJobs`, `sendOperatorReport` | Weekly email digest, retention jobs and the operator report (Monday 09:00 UTC). Cloudflare numbers weekdays from 1 = Sunday, so the day is named; until 2026-10-23 this was `0 9 * * 1` and ran on Sundays |

---

## Run engine

`src/scheduler.js` turns a due schedule into a run (a row in `crawls`, its pages in `crawl_pages`), and `advanceCrawls` in `src/crawls.js` starts the pages. Both run in the same tick of the minute cron, so a schedule due at 09:00 starts its captures at 09:00. Work waits in D1, not in the capture queue.

Starting a run (`startRun`):

`getDueSchedules` takes the accounts in turns, so an account with many due schedules doesn't make the others wait. For each schedule:

1. `claimDueSchedule` moves `next_run_at` to the next match, only if it still has the value that was read. So one tick wins, and an error after this can't start the run every minute.
2. `skipStartIfWaiting`: if pages of the run before are still `queued`, this start is skipped and counted in `skipped_starts`. Pages in progress don't block a list. A crawl blocks until it has ended, because its last page can still have links.
3. If `quotaRoom` has no room, the schedule gets `last_capture_status = 'skipped'` and `sendLimitEmail` sends the `limit_reached` email, once a month.
4. `createCrawl` writes the run and its pages in one transaction.

One tick of `advanceCrawls`:

1. **Settle.** Pages whose capture ended become `captured` or `failed`. A page without a result after 90 minutes is `failed`. A run older than 7 days leaves out its waiting pages.
2. **Choose** (`choosePages`). Accounts take turns, one page at a time, and so do the runs of an account. The limits: the account's pace (`config.rateLimit.capture`, 10 a minute), `quotaRoom`, 10 starts a minute per host over all accounts (not for hosts whose ownership the account has confirmed), and `RUN_SLOTS` pages in progress over all accounts.
3. **Start.** One transaction claims the page (`WHERE state = 'queued'`), creates the capture and sets it as the schedule's last capture. For an account with a monthly limit the claim also counts completed and pending captures again, so overlapping ticks can't go over it. The queue messages are spread over 55 seconds.
4. **End.** If an account has no room left, the waiting pages of its runs are left out, and its crawls get the status `waiting`. A run without waiting and running pages ends; `counts` is written.

### Crawls that follow links

`POST /v1/crawls` (`src/crawl-routes.js`) only writes a row and its start pages. The same ticks start the pages. What a crawl adds is in `src/crawl-discovery.js`:

- **Links.** When a capture of a crawl is complete, the queue consumer calls `readLinks`. It reads the stored HTML, takes `href` and `src` of `a`, `area`, `frame` and `iframe` (`src/links.js`), and adds the pages in scope (`src/crawl-urls.js`), all in one transaction that ends with `links_read = 1`. So a message that is delivered twice adds nothing twice. If the consumer fails, a tick reads the links two minutes later, and gives up after ten.
- **Check.** A page that was found is `queued` with the reason `unchecked`, and `choosePages` doesn't see it. A tick reads robots.txt of a new host once (`src/robots.js`), compares the page with it, checks the address with `validateUrl()`, and removes the reason or leaves the page out. `startPage` checks the address again.
- **Sitemap.** Read after the links of the start pages, so pages that are linked get their real depth. In the background of a tick, up to three tries.
- **Answers of the site.** `heedAnswers`: 429 and 503 slow the host down to one start a minute, for the time in `Retry-After` (at most an hour). Five refusals in a row (`src/site-refusal.js`) stop the crawl on that host.

`crawls.hosts` has per host: `start` and `origin` (the crawl starts here), `robotsSince` (robots.txt can't be read since then), `robots` (its status, hash, `Crawl-delay` and the number of rules), `notPublic`, `sitemapDue`, `sitemapAt`, `sitemapTries`, `sitemapUrls`, `sitemapError`, `slowUntil` and `refused`. The rules themselves are in KV under `crawl-robots:{crawlId}:{host}` for 15 days, because a file can have 500 KB. If the key is gone, the next tick reads robots.txt again.

Everything a site sends has a limit, because the site decides what it sends: 5,000 links per page, `max_pages` + 10,000 stored pages, 1,000 hosts, 500 KB of robots.txt, 5 MB per sitemap file. Rules of robots.txt are compared by a matcher with a budget of steps, not by a regular expression. A page whose comparison would exceed the budget is treated as forbidden.

### Runs of a schedule that crawls

A schedule with `crawl` starts crawls like those of `POST /v1/crawls`. They differ in three ways. They never wait for captures: without room in the quota they end with `quota`, and the next run starts at its time. They get a signed list and stay, unlike the runs of a list, which `purgeListRuns` deletes after 30 days. And `compareRuns` (`src/crawl-compare.js`) compares each with the run before.

`compareRuns` runs in the minute cron, one tick after the end of a run, because whether the text of the last capture changed is stored a few seconds after the capture. The run before is the last one of the schedule with the same settings that captured something. All statements are one transaction that ends with `compared`, so ticks that overlap don't write twice. The signed list, `crawl.complete` and the emails about changes wait for it. After an hour of errors it gives up and stores a comparison without a run before.

Only `compareRuns` writes `crawls.compared` and `crawl_pages.change`. The API, the emails (`foundPages` in `src/change-emails.js`) and the webhook event read them. Code that needs to know what changed on the whole site can do the same, or run right after it in `advanceCrawls`.

`new` and `gone` need proof. When a page can't be read, WRL doesn't see its links, and the pages below it would look gone. So "no link leads to it any more" needs two runs that ended with `all_pages_done`, a page that had the link and is readable now, and a sitemap and robots.txt that could be read. When the run before didn't see the whole site, a page counts as new only if no earlier capture of the schedule has it.

### The signed list of a crawl

`signCrawlList` (`src/crawl-manifest.js`) runs at the end of each tick and makes one list: `crawl.json` and a README, packed and signed like a capture bundle (`signDatapackage`). The email and the webhook event `crawl.complete` go out after it is stored, so a crawl that ends sends nothing before. For a crawl that ended more than two hours ago, from before there were lists, they are left out.

- **Order.** `idx_crawls_list` finds the crawl that was tried least often, then the one that ended first. `list_tries` is counted before the work, so a list that ends the tick each time waits behind the others and is given up after 15 tries.
- **Timestamp.** For 10 minutes after the end of the crawl a list without a timestamp is not stored, and the next tick tries again. Then it is signed without one. Without a signing key the state is `failed` at once.
- **Same hash.** The times in the list are those of the crawl, so a second try signs the same hash. Two ticks that overlap store the same key, and the one that sets `manifest_state` sends the email.
- **Again.** When an owner deletes a capture of the crawl, `deleteOwnCapture` (`src/retention.js`) takes the page out of `crawl_pages`, deletes the stored list and sets `manifest_state` back to `due`. `manifest_hash` keeps the old value, which tells the tick that the account knows about the crawl. This list waits 10 tries for its timestamp, not 10 minutes after the crawl. A list that was being made during the deletion is thrown away, because it still has the address.
- **Size.** Addresses of left out pages stop at 16 million characters in all; the rest is counted in `notListed`.

`GET /v1/verify/{crawlId}` (`src/crawl-public.js`) checks the ZIP with `verifyWacz`, compares its hash with `manifest_hash` and each `bundleHash` with the captures in D1. Nothing of a list that fails is shown. Edge caching is 5 minutes, because captures can be deleted.

`quotaRoom` counts pending captures as used. `checkQuota`, which decides about a capture that a person starts, counts completed ones only.

---

## Change emails

`reportChange` in `src/change-notifications.js` compares each finished capture and stores a change in `change_events`. A row without `emailed_at` waits for an email. `sendChangeEmails` in `src/change-emails.js` runs in the minute cron:

- `email = 'immediate'`: one email per watch, a minute after the run that found the changes has ended, or 10 minutes after the first change of captures without a run. `last_email_at` allows at most one an hour.
- `email = 'daily'`: one email per account at 07:00 UTC with the changes of all its watches.
- `email = 'daily'` and `weekly = 1`: the same on Mondays, also without changes. `takeWeek` moves `last_email_at` to that Monday, so two ticks can't send the week twice, and `dueWeeklyAccounts` finds the accounts by it.

`checkedPages` in `src/checked-pages.js` says for both summaries which pages could not be compared and why, and for the week how many were checked. It reads the captures of the account that ended in the time once and gives each the watch that covers it, as `findWatch` does.

The rows are marked in one `UPDATE ... RETURNING` before the email is made, so overlapping ticks can't send a change twice. An error after that loses the email; the changes stay visible in the dashboard. Without a verified address, or with `notify_page_changes = 0`, the rows are marked and nothing goes out. A tick sends up to 20 emails of each kind, an email lists up to 20 pages.

---

## Rate Limiters

| Binding | Limit | Purpose |
|---|---|---|
| `CAPTURE_RATE_LIMITER` | 100 req/60s | Per-tenant hard ceiling for capture endpoints. Application KV counters enforce lower per-tenant defaults (10 req/60s). Tenant `config.rateLimit.capture` may override the KV default up to 100. |
| `VERIFY_RATE_LIMITER` | 60 req/60s | Per-IP ceiling for verify and signing-key endpoints, for the public capture routes (record, status, artifacts, certificate) called without a key, and, under its own `link-check:<ip>` key, for the Link Rot Checker's batches (`POST /tools/link-check`, 10 URLs each). Under `session:<hash of the session ID>` it counts the requests of a signed-in browser that read its own session and account |
| `GLOBAL_CAPTURE_LIMITER` | 200 req/60s | Global capture ceiling across all tenants |
| `ADMIN_RATE_LIMITER` | 30 req/60s | Per-IP ceiling for admin endpoints |
| `CAPTURE_IP_GUARD` | 50 req/60s | Secondary per-IP abuse guard on capture endpoints (layer 3 of 3-layer check) |
| `AUTH_RATE_LIMITER` | 10 req/60s | Per-IP ceiling for sign-in (`/auth/*`), account and billing (`/v1/account/*`, `/v1/billing/*`), unsubscribe, and verify-email endpoints; one budget shared by all of them. `GET /auth/session`, `GET /v1/account/*` and `POST /auth/logout` with a session cookie that WRL signed don't count here (`checkAuthRateLimit` in `src/index.js`) |

**Application-layer defaults** (KV counters, overridable per tenant via `tenants.config`):

| Group | Default | Overridable |
|---|---|---|
| `capture` | 10 req/60s | Yes (ceiling: `BINDING_CEILING = 100`) |
| `list` | 30 req/60s (`GET /v1/captures`) | Yes (ceiling: `BINDING_CEILING = 100`, and `CAPTURE_IP_GUARD`) |
| `sitemap` | 10 req/60s | No |
| `estimate` | 60 req/60s | No |
| `crawl_estimate` | 10 req/60s | No |

`RATE_LIMITS.verify` (60), `.session` (60), `.admin` (30) and `.auth` (10) have no KV counter. They only set `X-RateLimit-Limit` on responses that don't carry their own rate-limit headers, and must equal the binding limits above; `test/rate-limits-sync.test.js` checks them against `wrangler.toml`. Account and billing routes report the `auth` group, because they share `AUTH_RATE_LIMITER` with sign-in, or the `session` group when they were counted per session.

---

## Staging Differences

| Item | Production | Staging |
|---|---|---|
| Worker name | `wrl` | `wrl` (env: `staging`) |
| D1 database | `wrl-metadata` | `wrl-metadata-staging` |
| R2 bucket | `wrl-captures` | `wrl-captures-staging` |
| KV namespace | `b5cd6168...` | `ed564f8e...` |
| Queue names | `wrl-captures`, `wrl-webhooks`, `wrl-emails` (+ DLQs) | `wrl-captures-staging`, `wrl-webhooks-staging`, `wrl-emails-staging` (+ DLQs) |
| Rate limiter namespace IDs | `1001`–`1006` | `2001`–`2006` |
| Domains | `api.webresourceledger.com`, `verify.webresourceledger.com` | `staging.webresourceledger.com`, `verify-staging.webresourceledger.com` |
| `APPLICATION_NAME` | `"wrl"` | `"wrl-staging"` |
| `STRIPE_CAPTURE_PRICE_ID`, `STRIPE_EIDAS_PRICE_ID` | prices of the live account | prices of the test account |
| `STRIPE_PUBLISHABLE_KEY` | `pk_live_51TDsOBR...` | `pk_test_51TDsOOJ...` |
| `GITHUB_CLIENT_ID` | `Ov23liIG5Of9wSbgcFqW` | `Ov23li0lii7I7Y43lbUs` |
| `RESCAN_CRON` | `"0 3 * * *"` | `"0 4 * * *"` |
| `VERIFICATION_BASE_URL` | _(unset: `https://api.webresourceledger.com`)_ | `https://staging.webresourceledger.com` |
| `CAPTURE_RETENTION_DAYS` | _(unset: captures are kept)_ | `"30"` |
| `RUN_SLOTS` | _(unset: 20)_ | `"2"` |
| `PIRSCH_ACCESS_KEY` secret | set | not set, so staging sends no analytics events |
| Captures queue `max_concurrency` | 30 | 4 (constrained by browser session pool) |
| Emails queue `max_concurrency` | 5 | 2 |
