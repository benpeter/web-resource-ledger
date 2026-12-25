# WRL Coralogix Log Events — Complete Reference

Events by subsystem. Severities are Coralogix's: 1=DEBUG, 2=VERBOSE, 3=INFO, 4=WARNING, 5=ERROR, 6=CRITICAL. WRL doesn't log at 6; telemetry sent as 6 used to show up as Critical (fixed in phase 0136).

A field name has one type across all events. Coralogix fixes the type of a field the first time it sees it and stores an event with another type under that name as one unparsed `text` string, so a query on `$d.event` no longer finds it. `schedule.updated` logged the edited fields as a list named `changed` while the compare events log `changed` as true or false (fixed in phase 0193). To find such events: `source logs | filter $d.text != null`.

---

## Security (`security`)

| Sev | Event | Meaning |
|-----|-------|---------|
| 5 | `security.auth_fail` | Authentication rejected (bad/missing API key or session). From `/mcp` (`via: mcp`) it also has `methods`, the JSON-RPC methods the request asked for (up to 5), and `cip` |
| 5 | `security.ssrf_block` | URL blocked by SSRF validation (private IP, bad scheme) |
| 5 | `security.invalid_tenant_id` | API key maps to a non-existent tenant |
| 5 | `security.kv_error` | Key-value store error during auth lookup |
| 5 | `signing.key_unavailable` | Signing key not configured (MCP endpoint) |
| 5 | `signing.compromised_keys_invalid` | `COMPROMISED_KEYS` can't be read, names a key that is not in the list or has no time (`errorMessage`). `/.well-known/signing-keys` answers 503 until it is right |
| 4 | `security.rate_limit` | Request rate-limited (per-IP, per-tenant, admin, verify, or signing key limiter; keyless capture routes log `limiter` as `capture_public`, `status_public`, `artifact_public` or `certificate_public`; `via: mcp` for keyless MCP discovery) |
| 4 | `security.capacity_limit` | Global browser capacity full, 503 returned |
| 4 | `security.quota_exceeded` | Monthly capture or storage quota exceeded, or the monthly limit the account has set (`reason`: `monthly_limit`; `limit` and `used` are EUR then) |
| 4 | `security.account_refused` | Capture refused because the account can't capture: `reason` is `billing_blocked` or `deletion_requested` (403) |
| 4 | `security.legacy_auth_used` | Request used deprecated auth mechanism |
| 5 | `threatcheck.block` | URL flagged malicious by Google Safe Browsing |
| 4 | `threatcheck.api_fail` | Safe Browsing API call failed (degraded) |
| 4 | `threatcheck.quarantine` | Existing capture quarantined after rescan |
| 4 | `threatcheck.rescan_fail` | Individual rescan check failed |
| 4 | `threatcheck.rescan_degraded` | Rescan API partially unavailable |
| 5 | `threatcheck.rescan_error` | Rescan batch failed entirely |
| 3 | `threatcheck.rescan_tick` | Periodic rescan cron executed |

## Capture (`capture`)

| Sev | Event | Meaning |
|-----|-------|---------|
| 3 | `capture.accepted` | Request passed all validation, 202 returned |
| 3 | `capture.enqueued` | Message dispatched to capture queue |
| 3 | `capture.dequeued` | Queue consumer picked up a capture message |
| 3 | `capture.start` | Browser render starting (`performCapture` entry) |
| 3 | `capture.success` | Full capture completed successfully; a file fetched without a browser has `method: fetch`, `contentType`, `bytes` |
| 3 | `capture.partial` | Capture completed but with degraded quality (nav timeout); signed like a full capture since phase 0138 (waczStatus, timestampStatus) |
| 3 | `capture.batch` | Batch capture request accepted |
| 2 | `capture.list` | Captures list query (telemetry) |
| 4 | `capture.retry` | Capture being retried after failure |
| 4 | `capture.consent_error` | Cookie consent dismissal threw an error, or its setup (the message binding and the script in the main frame) was not done within 15 seconds (errorClass, errorMessage). The capture goes on with `consent.result: failed` |
| 4 | `capture.header_fail` | The browser reported no response for the page; the capture has no headers artifact. Until phase 0342: the Worker's request for the headers failed |
| 4 | `capture.wacz_fail` | WACZ bundle creation failed |
| 4 | `capture.key_archive_fail` | Public key archival to R2 failed |
| 4 | `capture.tsa_fail` | RFC 3161 timestamp request failed (3s timeout) |
| 4 | `capture.qtsa_fail` | eIDAS qualified timestamp request failed (5s timeout) |
| 4 | `capture.threat_check_storage_fail` | Threat check result couldn't be stored in D1 |
| 4 | `capture.diff_headers_parse_fail` | JSON parse error when comparing capture headers |
| 4 | `capture.attempt_error_record_fail` | Couldn't store the reason of a failed attempt before the retry |
| 4 | `capture.stale_fail` | Hourly sweep failed captures still pending 24 hours after creation (count, captureIds); their queue message was lost (phase 0139) |
| 5 | `capture.stage.fail` | Browser render stage failed (with errorCategory + retryable flag); `stage: fetch` when fetching a file failed |
| 5 | `capture.fail` | Catch-all unhandled error in capture pipeline |
| 5 | `capture.invalid_message` | Malformed queue message (bad structure/types) |
| 5 | `capture.enqueue_fail` | Queue dispatch failed after accepting request |
| 5 | `capture.batch_enqueue_fail` | Batch capture queue dispatch failed |
| 5 | `capture.kv_create_fail` | D1 record creation failed |
| 5 | `capture.list_fail` | Captures list query threw an error |
| 5 | `capture.dlq` | All retry attempts exhausted, dead-letter queue |
| 5 | `capture.fail_record_fail` | Couldn't mark a capture failed after its last attempt or from the DLQ; it stays pending until the hourly sweep |
| 5 | `capture.stale_fail_error` | The hourly sweep of stale pending captures threw |

### Default Renderer (`render.default.*`)

Informational logging inside the browser rendering pipeline (`defaultRenderer`).

The renderer sends these lines as the events happen and does not wait for each to be delivered; it waits for all of them once the browser is released. A line's timestamp is the time of its event. Lines written in the same millisecond, such as `screenshot_after`, `content_extracted` and `complete` at the end of a capture, can show in any order.

| Sev | Event | Meaning |
|-----|-------|---------|
| 3 | `render.default.session_acquired` | Browser session acquired from pool (sessionAcquireMs, orphanContextsClosed, browserVersion), with where it goes out to the web: `colo` and `country` (null when unread), `locationMs`, `locationCached` (true when this isolate already knew the session), `locationError` |
| 3 | `render.default.context_ready` | Browser context + page created (contextSetupMs) |
| 3 | `render.default.cross_domain_move` | The page's own script or meta refresh went on to another host, and WRL followed (movedTo). A redirect by the server doesn't show here |
| 3 | `render.default.cross_domain_blocked` | The page's own script or meta refresh wanted to go to an address WRL does not open, and the page stayed (blockedUrl, reason) |
| 3 | `render.default.nav_success` | Navigation completed within timeout (navigationMs, httpStatus, subresourceCount, totalBytes). httpStatus is the status of the page's own response as the browser got it, null when the browser reported none |
| 3 | `render.default.nav_timeout` | Navigation timed out, evaluating DOM state (navigationMs, readyState, totalBytes, subresourceCount, openRequestCount, openRequests). openRequests lists up to eight "resource type host" pairs the page was still waiting on, e.g. `script cdn.example.com` |
| 3 | `render.default.nav_no_response` | Zero bytes received, non-retryable (navigationMs) |
| 3 | `render.default.partial_start` | Navigation timed out with the HTML loaded; the page goes on through settle, scroll and consent like a loaded page (readyState, budgetMs) |
| 3 | `render.default.partial_complete` | A page that timed out was captured, in place of `render.default.complete` (durationMs, partial, httpStatus, subresourceCount, blockedRequests, totalBytes) |
| 3 | `render.default.partial_fail` | A page that timed out failed in a later step; the error is rethrown as it is (errorMessage) |
| 3 | `render.default.subresource_limit` | First request past the cap blocked; the capture goes on and ends as partial (subresourceCount, totalBytes) |
| 3 | `render.default.size_limit` | First response past 50 MB; later requests are blocked and the capture ends as partial (subresourceCount, totalBytes). Before phase 0202 the capture failed and logged `render.default.limit_exceeded` |
| 3 | `render.default.html_limit` | The rendered HTML is longer than 15 million characters; the capture fails before the HTML is read (htmlChars) |
| 3 | `render.default.settle_complete` | Network settlement finished (settleMs, settleReason, pendingAtCap) |
| 3 | `render.default.nav_refused` | The navigation ended at Chromium's error page and WRL can say why: an empty answer of 400 or higher, or a site without https (navigationMs, httpStatus, networkError) |
| 3 | `render.default.file` | The browser received a file, not a page; its bytes are signed (contentType, bytes) |
| 4 | `render.default.file_reread_fail` | A text file could not be read in the page as bytes (Content-Security-Policy, for example); the browser's decoded copy is signed (errorMessage) |
| 4 | `render.default.all_headers_fail` | The browser's full list of response headers did not come within 2 s; the capture has the headers without the cookie ones (errorMessage) |
| 4 | `render.default.page_load_watch_fail` | The browser refused the session or a command WRL reads the certificate with; the capture has the certificate without names and fingerprint (method, errorMessage) |
| 4 | `render.default.page_load_fail` | The browser did not say within 2 s which server answered, or its certificate could not be read; `pageLoad` has only the steps (errorMessage) |
| 4 | `render.default.file_body_fail` | The browser received a file, but its bytes did not arrive; the capture goes on with what the page shows (errorMessage) |
| 3 | `render.default.render_check_fail` | Rendered page is not target content (reason, httpStatus, navigationError) |
| 3 | `render.default.lazy_load_complete` | Lazy loading scroll completed (scrollMs, scrollSteps, scrollCutShort). scrollCutShort is true when the 10 seconds for the scroll down ran out before the bottom or 12,000 px |
| 3 | `render.default.screenshot_capped` | Page taller than 8000 px; this screenshot covers the top 8000 px (originalHeight, cappedHeight). Logged after the screenshot succeeds. Called `viewport_capped` before phase 0117 |
| 3 | `render.default.screenshot_before` | Pre-consent screenshot taken and the HTML read (screenshotMs, contentMs, screenshotBytes, windowHeight) |
| 3 | `render.default.html_before_fail` | The HTML could not be read after the pre-consent screenshot; it is read after the consent step instead (errorMessage) |
| 4 | `render.default.screenshot_fail` | The browser could not take a screenshot of the whole page; WRL tries the part in the window next, for 10 s (errorMessage) |
| 4 | `render.default.window_screenshot_fail` | That failed too, and the error of the first try is thrown (errorMessage) |
| 4 | `render.default.release_fail` | What WRL did to hold a popup in its place during a screenshot could not be undone, because the page stopped answering; the capture goes on (errorMessage) |
| 4 | `render.default.window_reset_fail` | The window could not be set back to its usual height after a screenshot; the capture goes on (errorMessage) |
| 3 | `render.default.consent_wall` | A cookie wall autoconsent didn't decline, and what WRL's own step did with it (status, route, button, clicks, wallMs, errorName). `clicks` lists every click in order as `kind:label`, for example `settings:Manage`, `save:Save preferences`. `close:Escape` and `close:<label>` mean that WRL opened the settings, couldn't save them and closed them again; status is `failed` then |
| 3 | `render.default.consent_result` | Cookie consent outcome (colo, status, cmp, popupFound, consentMs, errorName); `colo` is the session's data center, which changes what banners show (backlog #108). `status: timeout` with `popupFound: false` means a consent tool was detected but showed no banner within 5 s (the capture says `notDetected`); with `popupFound: true` the banner showed and declining it took longer than 10 s (`failed`) |
| 3 | `render.default.post_consent` | After a banner was dismissed the page came to rest before the second screenshot (postConsentMs, reloaded, pass, bannerMs, bannerClosed). bannerMs is how long WRL waited for the banner to close after that rest, bannerClosed is false when it still showed after 4 s. reloaded is true when the site reloaded itself on the choice, in the 2 seconds WRL watches for it or during the settle after them; the page then got the load wait, the settle and the scroll again. `pass: 2` means the reload came while the second screenshot was taken or the HTML was read, and both were done over |
| 4 | `render.default.post_consent_fail` | That wait threw; the capture goes on to the second screenshot (errorMessage) |
| 4 | `render.default.earlier_kept` | The page stopped answering after the consent step or after it changed; the capture keeps the screenshot and the HTML from before and ends as partial (errorMessage, consentResult, button). `button` is what the wall step clicked last |
| 3 | `render.default.more_screenshots` | Further screenshots of a page of more than 8000 px (screenshots, moreScreenshotsMs, screenshotBytes). `screenshots` counts the further ones, 0 to 4; screenshotBytes is the size of all screenshots of the capture so far |
| 4 | `render.default.more_screenshots_fail` | A further screenshot failed; those before it are in the capture (screenshots, errorMessage) |
| 3 | `render.default.popup` | WRL pressed Escape at a popup over the page (pressed, closed, screenshotHeight, leftPage, popupMs, popupBytes). No screenshotHeight: no screenshot without the popup. leftPage: Escape led to another page |
| 4 | `render.default.popup_fail` | The page stopped answering after Escape, or the screenshot failed; the capture is kept without it (errorMessage) |
| 3 | `render.default.screenshot_after` | Post-consent screenshot taken or reused (screenshotMs, tookAfterScreenshot, screenshotBytes, windowHeight, fallback). `fallback` is `window` or `earlier` when another screenshot stands in for the last one, else null |
| 3 | `render.default.blank_check` | WRL looked for blank stretches in the last screenshot (blankCheckMs, blankPx). blankPx is their height in CSS pixels where the page has text; above 0 the capture is partial |
| 4 | `render.default.blank_check_fail` | That check failed; the capture goes on without it (errorMessage) |
| 3 | `render.default.content_extracted` | HTML content extracted (contentMs, htmlLength) |
| 3 | `render.default.complete` | Full render pipeline finished (durationMs, partial, httpStatus, subresourceCount, blockedRequests, totalBytes). blockedRequests counts requests refused past the 2000-request cap |
| 4 | `render.default.cleanup_fail` | Browser context/session cleanup failed (errorMessage) |

## Signing (`signing`)

| Sev | Event | Meaning |
|-----|-------|---------|
| 5 | `signing.key_validation_fail` | Ed25519 private key import/validation failed |

## Verify (`verify`)

| Sev | Event | Meaning |
|-----|-------|---------|
| 3 | `verify.request` | Verification request completed (verified=true or false, 200) |
| 4 | `verify.request` | Verification request degraded (rate limited 429, quarantined 451, unsupported 422) |
| 5 | `verify.request` | Verification request failed (R2 error 503, internal error 500) |
| 3 | `signing_key.request` | Single signing key fetch succeeded |
| 4 | `signing_key.request` | Single signing key fetch rate-limited |
| 5 | `signing_key.request` | Single signing key fetch failed |
| 3 | `signing_keys.request` | All signing keys fetch succeeded |
| 4 | `signing_keys.request` | All signing keys fetch rate-limited |

## Diff (`diff`)

| Sev | Event | Meaning |
|-----|-------|---------|
| 3 | `diff.computed` | Change summary calculated between captures |
| 4 | `diff.summary_error` | Change summary computation failed |

## Usage (`usage`)

| Sev | Event | Meaning |
|-----|-------|---------|
| 3 | `usage.counter_incremented` | Monthly usage counters updated (captures + storage + eIDAS) |
| 4 | `usage.increment_fail` | Usage counter update failed |

## OAuth (`oauth`)

| Sev | Event | Meaning |
|-----|-------|---------|
| 3 | `oauth.login_start` | GitHub OAuth flow initiated |
| 3 | `oauth.callback_success` | OAuth callback completed, session created |
| 3 | `oauth.session_create` | New session record written to D1 |
| 3 | `oauth.tenant_create` | New tenant auto-provisioned from OAuth |
| 3 | `oauth.tos_accept` | User accepted Terms of Service |
| 3 | `oauth.usage_view` | User viewed their usage page |
| 3 | `oauth.notification_prefs_update` | User updated email notification preferences |
| 3 | `oauth.key_create` | User created an API key via dashboard |
| 3 | `oauth.key_list` | User listed their API keys |
| 3 | `oauth.key_revoke` | User revoked an API key |
| 3 | `oauth.key_revoke_blocked` | Key revocation blocked (last key protection) |
| 3 | `oauth.logout` | User logged out |
| 3 | `oauth.email_link_sent` | Email sign-in link sent (no address logged; `source` says where the request came from) |
| 3 | `oauth.email_login_success` | Email sign-in link used, session created (`isNewUser`) |
| 3 | `oauth.email_user_linked` | First email sign-in matched the verified email of an existing account and joined it |
| 3 | `oauth.tenant_create` with `provider: email` | New `em-` tenant created by email sign-in |
| 4 | `oauth.key_limit_reached` | User hit max API key limit |
| 4 | `oauth.key_revoke_fail` | Key revocation DB error |
| 4 | `oauth.login_token_cleanup_fail` | Deleting expired sign-in links failed; they are retried on the next link request |
| 4 | `oauth.email_link_rate_limited` | Sign-in link refused: `scope` is `ip` (10 an hour) or `address` (3 an hour) |
| 4 | `oauth.email_login_invalid_token` | Sign-in link expired, already used or unknown |
| 4 | `oauth.email_login_origin_rejected` | Sign-in form posted from another site (login CSRF) |
| 5 | `oauth.callback_fail` | OAuth callback failed (state mismatch, GitHub API error, etc.) |
| 5 | `oauth.key_create_fail` | API key creation failed |
| 5 | `oauth.first_key_collision` | Auto-generated first API key hash collided |
| 5 | `oauth.logout_delete_error` | Session deletion during logout failed |
| 5 | `oauth.session_user_lookup_error` | Session user lookup threw an error |
| 5 | `oauth.email_link_counter_write_fail` | The hourly sign-in link counters (per IP, per address) could not be written, so those limits are not counting |
| 5 | `oauth.email_link_send_fail` | Resend refused or did not answer when sending a sign-in link |
| 5 | `oauth.email_login_fail` | Email sign-in failed while setting up the account or session |

## Session (`session`)

| Sev | Event | Meaning |
|-----|-------|---------|
| 5 | `session.db_error` | D1 error during session operations |

## Billing (`billing`)

| Sev | Event | Meaning |
|-----|-------|---------|
| 3 | `billing.checkout_created` | Stripe checkout session created |
| 3 | `billing.checkout_completed` | Stripe checkout completed, subscription active |
| 3 | `billing.portal_created` | Stripe customer portal session created |
| 3 | `billing.invoice_finalized` | Stripe invoice finalized |
| 3 | `billing.reactivated` | A bill was paid and the account may capture again. `previousStatus` is `grace_period` or `blocked` |
| 3 | `billing.subscription_updated` | Stripe reported a change of the subscription. `planEndsAt` is the end of a cancelled plan, or null |
| 3 | `billing.webhook_unhandled` | Stripe webhook event type not handled (ignored) |
| 4 | `billing.grace_period_started` | A payment failed. Captures go on until `gracePeriodEnd`, then the account is blocked |
| 4 | `billing.subscription_deleted` | A subscription ended. `reason` is Stripe's: after `cancellation_requested` the account is on the free plan, after `payment_failed` and `payment_disputed` it is blocked until the bill is paid |
| 4 | `billing.webhook_signature_failed` | Stripe webhook signature verification failed |
| 4 | `billing.webhook_tenant_not_found` | Stripe webhook for unknown tenant (no matching customer) |
| 5 | `billing.checkout_error` | Checkout session creation failed |
| 5 | `billing.portal_error` | Customer portal session creation failed |
| 5 | `billing.webhook_handler_error` | Stripe webhook handler threw an error |

## Email (`email`)

| Sev | Event | Meaning |
|-----|-------|---------|
| 3 | `email.send` | Email queued to send via Resend |
| 3 | `email.dispatch` | Email dispatch initiated |
| 3 | `email.dispatch_suppressed` | Email suppressed (opt-out, dedup, or cooldown) |
| 3 | `email.verify_send` | Verification email sent to new user |
| 3 | `email.verify_success` | Email address verified successfully |
| 3 | `email.unsubscribe` | User unsubscribed from notifications |
| 3 | `email.digest_start` | Weekly digest email batch started |
| 4 | `email.send_fail` | Email send via Resend failed |
| 4 | `email.dispatch_error` | Email dispatch threw an error |
| 4 | `email.verify_fail` | Email verification failed (bad token, expired, parse error) |
| 4 | `email.verify_rate_limit` | Verification email rate-limited |
| 4 | `email.unsubscribe_parse_error` | Unsubscribe request parse failed |
| 4 | `email.digest_error` | Weekly digest processing error |
| 4 | `email.digest_limit_hit` | Digest batch size limit reached |
| 3 | `email.operator_report_sent` | The weekly operator report went to OPERATOR_REPORT_EMAIL |
| 4 | `email.operator_report_error` | The weekly operator report failed: `reason` is `no_api_key`, `build_failed` (a short failure mail is sent instead), `send_failed` (Resend refused it) or `unexpected` |
| 5 | `email.send_dlq` | Email send permanently failed after retries |
| 5 | `email.dispatch_error` | Critical email dispatch failure |
| 1 | `email.dispatch_skipped` | Approaching-limit email already sent this period, not sent again (debug); `dedupKey` says which one |
| 4 | `email.bounced` | Resend reported a permanent bounce; the address no longer counts as verified for the tenants that have it (bounceSubType, tenants, emailId) |
| 3 | `email.bounced_transient` | Resend reported a temporary bounce; nothing changed (bounceSubType, emailId) |
| 4 | `email.complained` | The recipient marked a WRL email as spam; every notification type is turned off for the tenants with that address (tenants, emailId) |
| 4 | `email.webhook_signature_failed` | A request to `/v1/resend/webhook` failed the signature check (error) |

## Webhook (`webhook`)

| Sev | Event | Meaning |
|-----|-------|---------|
| 3 | `webhook.create` | Webhook endpoint registered |
| 3 | `webhook.delete` | Webhook endpoint deleted |
| 3 | `webhook.list` | Webhook endpoints listed |
| 3 | `webhook.ping` | Webhook ping/test sent |
| 3 | `webhook.update` | Webhook changed or paused with PATCH (`fields`, `active`) |
| 3 | `webhook.redeliver` | A capture's event queued again for one webhook (`captureId`, `webhookEvent`, `eventId`) |
| 3 | `webhook.deliver` | Webhook delivered successfully |
| 3 | `webhook.deliver_fail` | Webhook delivery attempt failed (will retry) |
| 4 | `webhook.deliver_fail` | Webhook delivery failed after retries |
| 4 | `webhook.dispatch_error` | Webhook dispatch threw unexpected error |
| 5 | `webhook.deliver_ssrf_block` | Webhook URL blocked by SSRF check |
| 5 | `webhook.deliver_dlq` | Webhook delivery permanently failed |

## Schedule (`schedule`)

| Sev | Event | Meaning |
|-----|-------|---------|
| 3 | `schedule.created` | Scheduled capture created |
| 3 | `schedule.deleted` | Scheduled capture deleted |
| 3 | `schedule.updated` | Schedule edited, paused or resumed; `fields` lists the edited fields (`name`, `url`, `cron`, `paused`), `via: "mcp"` when the MCP tool did it |
| 3 | `schedule.list` | Schedules listed |
| 3 | `schedule.get` | Single schedule fetched |
| 3 | `schedule.tick_start` | Cron tick started (evaluating due schedules) |
| 3 | `schedule.tick_empty` | Cron tick found no due schedules |
| 3 | `schedule.tick_complete` | Cron tick finished; `executed` counts the runs created, `skipped` the schedules that were due and didn't run |
| 3 | `schedule.execute` | A page of a run started: its capture is created and goes to the queue (`captureId`, `crawlId`) |
| 4 | `schedule.execute_skip` | Run skipped; `skipReason` is `quota_exhausted` (also when billing-blocked), `deletion_requested`, or `previous_run_waiting` when pages of the run before still wait to be started |
| 4 | `schedule.blocked_threat` | Scheduled URL blocked by threat check |
| 5 | `schedule.execute_fail` | A due schedule could not start its run |
| 5 | `schedule.create_fail` | Schedule creation failed |
| 5 | `schedule.delete_fail` | Schedule deletion failed |
| 5 | `schedule.list_fail` | Schedule list query failed |

## Crawl (`crawl`)

A run of a schedule is a crawl with a list of pages (`src/crawls.js`, phase 0287). Crawls that a user starts are here too (phase 0292), with `scheduleId: null` or without it. Page addresses are logged only for `crawl.blocked_threat`.

| Sev | Event | Meaning |
|-----|-------|---------|
| 3 | `crawl.started` | Run created (`crawlId`, `scheduleId`, `pages`), or a crawl over the API (`crawlId`, `scope`, `startPages`, `maxPages`) |
| 3 | `crawl.finished` | Run ended: `status`, `endReason` (`all_pages_done`, `page_limit`, `quota`, `account`, `site_refused`, `time_limit`, `cancelled`), `pages`, `captured`, `failed`, `leftOut`, `durationMs` |
| 3 | `crawl.cancelled` | The user cancelled a crawl; `crawl.finished` follows when its last capture is done |
| 3 | `crawl.waiting` | A crawl has no captures left and waits up to 7 days (`reason`: `payment_required`, `capture_limit`, `storage_limit` or `monthly_limit`) |
| 3 | `crawl.host_slowed` | The site answered 429 or 503: one start a minute for `slowSeconds` |
| 3 | `crawl.host_refused` | The site refused five pages in a row (`host`, `httpStatus`); the crawl leaves this host alone |
| 3 | `crawl.robots_error` | robots.txt could not be read (`host`, `httpStatus`, `reason`). Logged at the first try, and with `givenUp: true` after 10 minutes, when the pages of the host are left out |
| 4 | `crawl.blocked_threat` | A page was left out because Web Risk lists its address |
| 4 | `crawl.links_error` | The links of a capture could not be read. From the queue consumer: a tick tries again. With `givenUp: true`: the crawl goes on without them |
| 4 | `crawl.retry_after_error` | The stored headers of a capture could not be read, so the host slows down for the standard time |
| 4 | `crawl.backlog` | A page has waited more than 30 minutes only because all slots were taken (`waitedMinutes`, `crawls`). If this shows up often, raise `RUN_SLOTS` and `max_concurrency` of the capture queue |
| 5 | `crawl.page_error` | One page could not be started (`reason: start`), or its failure could not be recorded (`reason: record`); the other pages go on |
| 5 | `crawl.email_error` | The email about a crawl that ended or waits could not be made; the crawl itself is not affected |
| 5 | `crawl.prepare_error` | The pages of one crawl could not be checked; the next tick tries again |
| 5 | `crawl.robots_store_error` | robots.txt was read but not stored (KV or D1); the next tick reads it again |
| 5 | `crawl.sitemap_error` | The sitemap was not added because of an error in WRL (`tries`, at most 3) |
| 5 | `crawl.refusal_error` | The answer of a site (429, 503, five refusals) could not be recorded |
| 5 | `crawl.account_error` | The quota or configuration of one account could not be read; the other accounts go on |
| 5 | `crawl.enqueue_fail` | The capture queue refused a batch; its captures are failed with "Queue dispatch failed" |
| 5 | `crawl.tick_fail` | A tick of the run engine failed as a whole; the next one tries again |

## Case (`case`)

`tenantId`, `keyHashPrefix`, `authMethod` and `caseId` on every event. Names, descriptions, notes and share tokens are never logged.

| Sev | Event | Meaning |
|-----|-------|---------|
| 3 | `case.created` | Case made (`via` is `mcp` for the MCP tools, also on `case.captures_added`) |
| 3 | `case.updated` | Name or description changed (`fields`, a list of their names) |
| 3 | `case.deleted` | Case deleted; its captures stay |
| 3 | `case.captures_added` | Captures the account has were added (`count`; `byTime` when they were chosen by time span) |
| 3 | `case.note_saved` | Note of a capture written (`captureId`) |
| 3 | `case.capture_removed` | Capture taken out of a case (`captureId`) |
| 3 | `case.shared` | Link turned on, or the choice about the notes changed (`notes`, `captures`) |
| 3 | `case.share_ended` | Link turned off |
| 3 | `case.report_made` | Report made (`captured`, `notCaptured`, `withheld`, `notes` true when the owner's words are in it, `bytes`, `durationMs`) |
| 3 | `case.exported` | Bundles downloaded (`from`, `to`, `captures`, `bytes`, `durationMs`) |
| 3 | `case.export_stopped` | The client left before the end of a download (same fields) |
| 5 | `case.export_fail` | A bundle is missing in R2 or has another size than D1 says, so the download broke off: `captureId`, `errorMessage` |
| 4 | `case.report_fail` | No report, the user can try again: `step` is `browser` (none free) or `timestamp` (the authority did not answer) |
| 5 | `case.report_fail` | No report, someone has to look: `step` is `pdf` (the browser failed to print) or `signing` (no signing key) |

## Sitemap (`sitemap`)

| Sev | Event | Meaning |
|-----|-------|---------|
| 2 | `sitemap.read` | `POST /v1/sitemap` read a sitemap (urls, total, sitemapsRead) |
| 2 | `sitemap.read_fail` | The sitemap couldn't be read (status, detail) |

## Meter (`meter`)

| Sev | Event | Meaning |
|-----|-------|---------|
| 3 | `meter.report_cycle_start` | Stripe meter reporting cycle started |
| 3 | `meter.report_success` | Stripe meter event reported successfully |
| 3 | `meter.report_cycle_complete` | Stripe meter reporting cycle finished |
| 5 | `meter.report_fail` | Stripe meter event reporting failed |

## Admin (`admin`)

| Sev | Event | Meaning |
|-----|-------|---------|
| 3 | `admin.list_tenants` | Admin listed all tenants |
| 3 | `admin.get_tenant` | Admin viewed single tenant |
| 3 | `admin.get_overview` | Admin viewed system overview |
| 3 | `admin.key_create` | Admin created an API key |
| 3 | `admin.key_list` | Admin listed tenant keys |
| 3 | `admin.key_revoke` | Admin revoked a key |
| 3 | `admin.key_revoke_blocked` | Admin revocation blocked |
| 3 | `admin.cache_purge` | Admin purged CDN cache |
| 3 | `admin.tenant_config_updated` | Admin updated tenant configuration |
| 3 | `admin.usage_query` | Admin queried usage stats |
| 3 | `admin.tenant_deletion_requested` | Admin recorded an account deletion request (`deletionRequestedAt`) |
| 3 | `admin.tenant_deletion_cancelled` | Admin withdrew a deletion request |
| 3 | `admin.tenant_purged` | Admin removed all of a tenant's data (`captures`, `r2Objects`) |
| 3 | `admin.tenant_captures_purged` | Admin deleted up to 100 of a tenant's captures and kept the account (`captures`, `failed`, `r2Objects`, `remaining`) |
| 3 | `admin.quarantine_released` | Admin released a quarantined capture, or with `scope: url` every quarantined capture of its URL (`captureId`, `url`, `releasedCount`, `captureIds`) |
| 3 | `tenant.settings_change` | Tenant settings modified: `setting` is `eidas_qualified` (`oldValue`, `newValue`) or `monthly_limit` (`oldLimitEur`, `newLimitEur`, null for no limit) |
| 4 | `admin.get_tenant_fail` | Admin tenant lookup failed |
| 4 | `admin.usage_query_fail` | Admin usage query failed |
| 5 | `admin.cache_purge` | CDN cache purge (also logged at error for audit) |
| 5 | `admin.key_create_fail` | Admin key creation failed |

## Retention (`retention`)

| Sev | Event | Meaning |
|-----|-------|---------|
| 3 | `retention.quarantine_purged` | Weekly purge of captures quarantined more than 90 days ago (`purged`, `failed`, `before`) |
| 4 | `retention.quarantine_purge_fail` | One quarantined capture could not be deleted (`captureId`, `errorMessage`) |
| 3 | `retention.usage_trimmed` | Weekly trim of usage counters older than 12 periods (`cutoff`, `deleted`) |
| 3 | `retention.list_runs_purged` | Weekly purge of schedule runs that ended more than 30 days ago, with their page lists (`runs`, `before`) |
| 3 | `retention.sign_ins_purged` | Hourly purge of expired sessions and sign-in links, only when it deleted something (`sessions`, `loginTokens`) |
| 3 | `retention.expired_purged` | Hourly purge of captures created more than `CAPTURE_RETENTION_DAYS` ago, only when it deleted something (`purged`, `failed`, `r2Objects`, `before`, `days`); staging only |
| 4 | `retention.expired_purge_fail` | One expired capture could not be deleted (`captureId`, `errorMessage`) |
| 4 | `retention.tenant_capture_purge_fail` | One capture could not be deleted by `DELETE /v1/admin/tenants/{tenantId}/captures` (`captureId`, `errorMessage`) |
| 4 | `retention.job_fail` | A retention job failed as a whole (`job`: `quarantine`, `usage`, `list_runs`, `sign_ins`, `expired_captures`; `errorMessage`) |

## Pirsch (`pirsch`)

| Sev | Event | Meaning |
|-----|-------|---------|
| 4 | `pirsch.send_fail` | Analytics event send to Pirsch failed |
| 4 | `pirsch.send_rejected` | Pirsch answered non-2xx; `status` and `detail` (first 200 characters of Pirsch's error body) say why |
| 4 | `pirsch.first_capture_check_fail` | First-capture detection query failed |

## Unsubscribe (`unsubscribe`)

| Sev | Event | Meaning |
|-----|-------|---------|
| 5 | `unsubscribe.db_error` | Unsubscribe D1 operation failed |

## Landing and docs Workers (`pageview`)

| Sev | Event | Meaning |
|-----|-------|---------|
| 5 | `landing.assets_fail` | The landing Worker couldn't fetch a static asset and answered 500 |
| 5 | `docs.assets_fail` | The docs Worker couldn't fetch a static asset and answered 500 |
