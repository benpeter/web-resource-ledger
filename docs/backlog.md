# Backlog

> **Frozen 2026-10-23.** Open items now live in a private tracker that Ben keeps
> (one issue per item, prioritized Now/Next/Later/Someday). This file stays as the
> record of the March to October 2026 roadmap. Struck items below were finished or
> dropped; the reason is next to each.

Product roadmap produced by advisory orchestration (2026-03-15). See
[advisory report](history/nefario-reports/2026-03-15-103905-prioritized-product-roadmap.md)
and [synthesis](history/nefario-reports/2026-03-15-103905-prioritized-product-roadmap/phase3-synthesis.md)
for full rationale, conflict resolutions, and specialist contributions.

## Tier Definitions

- **[must:condition]** -- required before a stated condition (e.g., `[must:multi-user]`
  means "must ship before a second user touches WRL"). Not unconditionally urgent.
- **[should]** -- strong consensus it's needed, no hard commitment yet
- **[consider]** -- may or may not be needed; parked with activation trigger

---

## Act 1: Solid Foundation (near-term, next 1-3 phases)

These close the trust gaps (recoverability, verifiability) and handle quick-win
security hardening for the current single-operator use case.

- ~~#38 **R8: Auth identity enrichment** [S]~~ -- DONE: internal refactor, prerequisite for R1
- ~~#31 **R1: List captures endpoint** [M]~~ -- DONE: eliminates lost-ID problem; depends on R8
- ~~#32 **R2: Key versioning and public key archive** [M]~~ -- DONE: keyId in signedData, /.well-known/signing-keys, historical key lookup
- ~~#33 **R3: CORS for capture POST** [S]~~ -- DONE: configurable origin allowlist, preflight handler, CORS headers on all POST responses including errors
- ~~#34 **R4: HSTS preload submission** [XS]~~ -- DONE: `preload` directive added; post-merge: submit domain to hstspreload.org
- ~~#35 **R5: X-RateLimit-Limit header** [XS]~~ -- DONE: per-IP ceiling on rate-limited endpoints; global limiter 503s omit header
- ~~#36 **R6: Hashed IP logging** [S]~~ -- DONE: HMAC-SHA256 `cip` field in all log entries
- ~~#37 **R7: Content moderation policy and ToS** [S]~~ -- DONE: TERMS.md + CONTENT-POLICY.md at repo root, Link header on all responses
- ~~#39 **R9: Staging environment** [S]~~ -- DONE: wrangler.toml env.staging, deploy-staging.yml, smoke-test.sh
- ~~#40 **R10: Backlog cleanup and restructure** [S]~~ -- DONE: this document

## Act 2: Evidence-Grade (mid-term)

Upgrade integrity claims from self-asserted to independently verifiable. Make the
word "evidence" defensible.

- ~~#41 **R11: RFC 3161 timestamp integration** [L]~~ -- DONE: Sectigo TSA integration, dual-screenshot consent, RFC 3161 temporal proof
- ~~#42 **R12: Per-tenant API keys and tenant isolation** [L]~~ -- DONE: KV-based key management, admin API, dual-mode legacy fallback, scope enforcement
- ~~#43 **R13: Audit logging** [S]~~ -- DONE: structured audit fields on all authenticated request and admin key lifecycle events
- ~~#44 **R14: Production CD pipeline** [M]~~ -- DONE: deploy-production.yml, OPERATIONS.md, environment protection

## Act 3: Infrastructure (longer-horizon)

Expand WRL into a platform that other tools and agents build on.

- ~~#45 **R15: MCP server for web evidence** [M]~~ -- DONE: MCP adapter with 4 tools (capture_url, get_capture, list_captures, verify_capture), Streamable HTTP transport, docs, server.json registry. Expanded to 11 tools with drift detection in Phase 0085 (Issue #202).
- ~~#46 **R16: Queue migration for capture processing** [M]~~ -- DONE: Cloudflare Queue producer/consumer, exponential backoff retry, DLQ, 15-min rendering budget
- ~~#47 **R17: Web UI for capture submission** [M]~~ -- DONE: Browser-based UI at GET /ui with auth gate, capture submission, list with pagination, detail view with polling, 38 tests, vanilla JS/CSS
- ~~#48 **R18: Batch capture endpoint** [M]~~ -- DONE: POST /v1/captures/batch with 207 Multi-Status, per-URL SSRF validation, sequential rate limit consumption

---

## Parking Lot

Deferred items with explicit activation triggers. Revisit when condition is met.

### Developer Tooling

| Item | Condition | Source |
|------|-----------|--------|
| [consider] Automated INTERNALS.md generation script | When D1 schema changes become frequent (>2 migrations per month) or staleness causes a dev incident | Phase 0087 |

### Auth (R12 shipped -- next wave)

| Item | Condition | Source |
|------|-----------|--------|
| ~~[must:multi-user] API key rotation without downtime~~ | ~~When R12 (per-tenant keys) ships~~ -- R12 shipped; key rotation now possible via create + revoke flow | security-minion, kickoff |
| ~~[must:multi-user] Tenant isolation / RBAC~~ | ~~Folded into R12~~ -- DONE: tenantId in KV records, capture list scoped to tenant | security-minion, kickoff |
| ~~[consider] Per-tenant rate limiting~~ | ~~R12 shipped~~ -- DONE: dual-layer enforcement (CF ceiling + KV counter + IP guard), admin config endpoints, X-RateLimit-* headers | Phase 0045 |
| [consider] Per-endpoint differentiated limits | When different endpoints need different per-tenant limits (currently all share `capture` group) | Phase 0045 |
| ~~[consider] Billing-tier-based limits~~ | Superseded: usage-based pricing model adopted 2026-03-23 (no tiers). See R29/R31 for billing implementation. | Phase 0045 |
| ~~[consider] OAuth for web UI~~ | ~~R17 shipped with API key auth~~ -- DONE (Phase 0055): GitHub OAuth self-serve signup, dual-auth boot (session + API key), account settings with key CRUD | security-minion, kickoff, Phase 0049 |
| ~~[should] Evaluate auth requirement for GET /v1/captures/{id} post-multi-tenant~~ | ~~When a second tenant is onboarded~~ -- DONE (Phase 0062), then REVISED (Phase 0075): auth gate simplified to list-only. Individual capture access is public (128-bit ID = capability token). Share tokens removed as redundant. | security-minion, Phase 0037 |
| ~~[consider] Share token revocation API~~ | Removed: share tokens eliminated in Phase 0075. Capture ID entropy (128 bit) makes them unnecessary. | Phase 0062 → 0075 |
| ~~[consider] Share token access analytics~~ | Removed: share tokens eliminated in Phase 0075. | Phase 0062 → 0075 |
| ~~[consider] Auto-share tenant configuration~~ | Removed: share tokens eliminated in Phase 0075. Individual capture URLs are inherently shareable. | Phase 0062 → 0075 |

### Public Capture Access (Phase 0075 -- deferred items)

| Item | Condition | Source |
|------|-----------|--------|
| [consider] Rate limiting on public capture metadata/status endpoints | When abuse of unauthenticated endpoints is observed | Phase 0075, security-minion |
| [consider] X-Robots-Tag: noindex on capture endpoints | When search engine indexing of capture data is observed | Phase 0075, security-minion |
| [consider] Audit error field exposure in public capture responses | When security review prioritizes information leakage | Phase 0075, security-minion |
| [consider] Test for bad-credentials-on-public-endpoint → 401 | When test coverage gaps are prioritized | Phase 0075, code-review-minion |

### Signing and Legal

| Item | Condition | Source |
|------|-----------|--------|
| ~~[consider] eIDAS Qualified TSA~~ | ~~Activated: moved to Act 5 as R40~~ -- DONE (Phase 0063): account-level opt-in, dual-TSA WACZ assembly, verification, Stripe billing meter, settings API + UI (Issue #138) | gru, kickoff |
| [consider] WACZ-Auth full spec compliance | When a production toolchain consumes WACZ-Auth signatures | gru, kickoff |
| [consider] Multiple TSAs for redundancy | 6+ months after R11 ships; based on observed TSA reliability | gru, kickoff |
| [consider] HSM-backed key storage | When FIPS 140-2 Level 3 explicitly required or multi-tenant key management at scale | security-minion, kickoff |
| [consider] CRL/OCSP revocation checking in CLI verify | When a TSA certificate revocation incident occurs or compliance requires it; offline requirement conflicts | security-minion, 0034-cli-verify-tool |
| ~~[should] Publish @w-r-l/verify to npm~~ | ~~Done: CI automation in place (#98, 0050)~~ | ~~devx-minion, 0034-cli-verify-tool~~ |
| [consider] OIDC Trusted Publishing for npm | When Node 24+ ships npm 11+; eliminates token rotation | security-minion, 0050-npm-publish-ci-automation |
| ~~[consider] Verify Sectigo qualified TSA endpoint URL~~ | ~~Before production eIDAS rollout~~ -- DONE: production uses `https://timestamp.sectigo.com/qualified`; it returns granted timestamps, and the 9 qualified captures through October 2026 verify | Phase 0063, gru |
| ~~[consider] Provision QUALIFIED_TSA_AUTH secrets (staging + production)~~ | ~~Before production eIDAS rollout~~ -- DONE: set on both Workers (checked 2026-10-23) | Phase 0063, iac-minion |
| [consider] Dedicated eIDAS integration test suite | When eIDAS feature is production-ready; mock qualified TSA responses | Phase 0063, test-minion |

### Capture Fidelity

| Item | Condition | Source |
|------|-----------|--------|
| ~~[should] Screenshot timing / wait-for-load~~ | ~~When a user reports incomplete renders~~ | DONE (0029-load-settle-strategy, #67) |
| ~~[should] Dual-screenshot cookie consent dismissal (#58)~~ | ~~After Act 1 and Wave 2 merge~~ | DONE (0025-dual-screenshot-consent) |
| [consider] E2E staging test for CMP iframe consent detection | When staging test infrastructure supports real Playwright browser | test-minion, Phase 0033 |
| ~~[should] Inject autoconsent into late-loading CMP iframes~~ | ~~When NYT-style lazy CMPs need support~~ | DONE (Phase 0033 refinement, framenavigated listener) |
| ~~[should] Update vendored autoconsent to fix Sourcepoint opt-out~~ | ~~When Sourcepoint selector mismatch causes opt-out failure on Guardian/Spiegel/Zeit~~ | DONE (Phase 0059b: v14.59.0 → v14.63.0, Sourcepoint fixes in v14.61.0) |
| ~~[consider] Automated autoconsent update pipeline (#152)~~ | ~~When manual update lag causes CMP regressions~~ -- DONE (Phase 0088 weekly workflow; Phase 0111: the battery tests the update itself, CI runs on its PRs) | Phase 0059b |
| [consider] Distinguish timeout vs failed in consent API result | When audit consumers need to differentiate CMP engagement outcomes | ux-strategy-minion, Phase 0033 |
| [consider] Screenshot height cap configurability | When a user reports capped screenshots as a problem | edge-minion, capture-endpoint |
| [consider] Viewport parameterization | When a user reports viewport size as a problem | 0017-advisory: api-design, security |
| ~~[consider] Capture options metadata schema (`captureSettings`)~~ | ~~When any capture parameterization feature ships~~ | DONE (shipped with #58 in 0025) |
| ~~[consider] WACZ captureQuality in datapackage.json~~ | ~~When partial captures are common enough to warrant evidence chain enrichment~~ | DONE (0138-sign-partial-captures: partial captures are signed, every bundle records captureQuality) |

### API Enhancements

| Item | Condition | Source |
|------|-----------|--------|
| ~~[consider] Webhooks / outbound callbacks~~ | ~~When per-tenant keys exist~~ -- DONE (Phase 0054): CRUD API, HMAC-SHA256 signing, queue-based dispatch with retry, Coralogix logging (Issue #102) | api-design-minion, kickoff |
| ~~[consider] Pagination filtering and sorting~~ | ~~URL filter and sorting require D1~~ -- DONE (Phase 0047): offset/limit pagination, URL prefix filter, date range filter, sort order | api-design-minion, kickoff |

### Webhooks (R27 shipped -- extensions)

| Item | Condition | Source |
|------|-----------|--------|
| [consider] Webhook event replay/redelivery API | When tenants report missed deliveries and need to replay events | Phase 0054, issue #102 out-of-scope |
| [consider] PATCH /v1/webhooks/{id} for active toggle | Schema supports it; expose when tenants need to pause without deleting | Phase 0054, code-review-minion |
| [consider] Webhook delivery exhaustion Coralogix alert | When webhook feature is verified in production; alert on DLQ events | Phase 0054, observability-minion |
| [consider] VERIFICATION_BASE_URL env var enforcement | Currently falls back to hardcoded production URL; require explicit config | Phase 0054, margo |

### Notifications (R36 shipped -- extensions)

| Item | Condition | Source |
|------|-----------|--------|
| [consider] Email verification sending (send-verify-click flow) | When notification delivery rate needs improvement; currently email_verified from GitHub OAuth | Phase 0072, out-of-scope |
| [consider] Resend bounce webhook handler | When hard bounces cause repeated delivery failures at scale | Phase 0072, out-of-scope |
| [consider] Digest frequency configuration (daily, biweekly) | When users request non-weekly digest cadences | Phase 0072, out-of-scope |
| [consider] SMS/push notification channels | When email alone proves insufficient for urgent alerts | Phase 0072, out-of-scope |
| ~~[consider] Provision RESEND_API_KEY secrets (staging + production)~~ | ~~Before production deployment~~ -- DONE: set on both Workers, and notification emails are delivered (checked 2026-10-23) | Phase 0072, iac-minion |

### Docs Site

| Item | Condition | Source |
|------|-----------|--------|
| ~~[consider] Docs site SEO infrastructure (canonical tags, OG tags, BreadcrumbList)~~ | ~~When organic search traffic to docs is a priority~~ -- DONE (Phase 0091): canonical URLs, OG/Twitter cards, WebSite JSON-LD, sitemap, robots.txt, llms.txt, frontmatter optimization (Issue #215) | Phase 0090, seo-minion |

### MCP (R15 expanded -- extensions)

| Item | Condition | Source |
|------|-----------|--------|
| [consider] Extract shared transport-neutral business logic from mcp.js and index.js route handlers | When mcp.js exceeds ~1500 lines or a third transport is added | Phase 0085, margo |

### Scheduling (R28 shipped -- extensions)

| Item | Condition | Source |
|------|-----------|--------|
| ~~[consider] Schedule pause/resume (PATCH endpoint)~~ | ~~Schema supports it (`paused` column); expose when tenants need to pause without deleting~~ -- DONE (Phase 0132): PATCH /v1/schedules/{id}, dashboard Pause/Resume/Edit, MCP update_schedule | Phase 0059, lucy/margo scope review |
| [consider] Webhook events about the runs of a schedule | `capture.changed` names the schedule and the run since phase 0310; an event per finished run when schedule monitoring is requested | Phase 0059, out-of-scope |
| ~~[consider] Change detection between scheduled captures~~ | ~~Diff/comparison of captures from same schedule; when a user requests it~~ -- DONE (Phase 0106): UI capture picker for comparing any two captures of same URL, changeSummary/scheduleId surfaced in API (Issue #236) | Phase 0059, out-of-scope |
| [consider] Raise `RUN_SLOTS` (20) and the `max_concurrency` of the capture queue (30) | When `crawl.backlog` shows up in the logs often: runs wait for slots, not for the pace of an account | Phase 0287, run engine |

### Billing (R29 shipped -- extensions)

| Item | Condition | Source |
|------|-----------|--------|
| ~~[should] Wire Stripe meter event reporting into capture pipeline~~ | ~~When first paying tenant onboards~~ -- DONE (Phase 0060): hourly batch reporter with idempotency keys, graduated pricing module, billing dashboard endpoint (Issue #108) | Phase 0058 |
| ~~[consider] Stripe Checkout returnUrl from client config~~ | ~~Partially addressed: Phase 0076 billing UI sets returnUrl to `/ui#/billing`; full configurability not needed~~ | Phase 0058 → 0076 |
| [consider] Daily full-refresh invoice cache for inactive tenants | When inactive tenants accumulate stale cached amounts that confuse the billing UI | Phase 0107, deferred |
| [consider] eIDAS charges in invoice cache | When eIDAS line items are broken out separately in Stripe invoices | Phase 0107, deferred |

### Security

| Item | Condition | Source |
|------|-----------|--------|
| ~~[should] Content security scanning (Safe Browsing)~~ | ~~When WRL serves text/html content or multi-user opens public submission~~ -- DONE (Phase 0061): Google Web Risk pre-capture screening, daily rescan cron, quarantine enforcement, Coralogix alerting (Issue #109) | security-minion, kickoff |
| [consider] Un-quarantine workflow (operator appeal) | When a tenant disputes a quarantine or a URL is confirmed clean | Phase 0061, out-of-scope |
| [consider] Web Risk Update API with local cache | When pre-capture latency from Lookup API exceeds 200ms at scale | Phase 0061, performance |

### Storage

| Item | Condition | Source |
|------|-----------|--------|
| ~~[consider] D1 (edge SQLite)~~ | ~~When KV list latency >300ms at observed capture counts~~ -- DONE (Phase 0047): all metadata migrated to D1, KV retained only for rate limit counters | iac-minion, kickoff |
| [consider] R2 artifact streaming | When WACZ bundles >10MB become common (measured Oct 2026: 9-19 MB stored per capture across all artifacts; WACZ share not measured) | margo, retrieval-endpoint |
| [consider] Approaching-storage warning email | When a free tenant reaches the 10 GB monthly storage limit | Phase 0109 |

### Operations

| Item | Condition | Source |
|------|-----------|--------|
| [consider] Fork setup onboarding checklist | When a second operator forks and reports setup confusion | ux-strategy-minion, 0026-secrets-env-docs-onboarding |
| [consider] Cross-document anchor link lint in CI | When cross-document link rot is observed | software-docs-minion, 0026-secrets-env-docs-onboarding |
| [consider] Session pre-warming via cron | When Coralogix shows cold-start latency is measurable | iac-minion |
| [should] Coralogix DLQ alert for queue capture failures | When queue migration deploys to production; monitor capture.dlq events | observability-minion, 0044-queue-migration |
| ~~[consider] Coralogix alerting rules~~ | ~~When operational load justifies alerting~~ -- DONE (Phase 0046): 4 alert rules, provisioning script, runbooks | observability-minion, mvo-coralogix |
| [consider] Queue architecture documentation update | When queue migration is verified in production | software-docs-minion, 0044-queue-migration |
| [consider] Landing/docs Worker test infrastructure | When landing or docs Workers grow beyond asset serving + analytics (~15 lines each) | Phase 0102, test-minion |
| [consider] First-capture detection via incrementUsage return value | If capture volume grows and the extra D1 read becomes measurable; current `SELECT SUM` approach is safe but redundant | Phase 0102, margo |
| [consider] Cron Trigger for pending capture TTL cleanup | When stale pending captures accumulate beyond queue retry window; queue retries handle most cases | data-minion, Phase 0047 |
| ~~[consider] Fastly CDN layer~~ | Superseded: Workers Cache API provides per-colo caching without additional vendor (Phase 0068, Issue #116) | iac-minion, kickoff |
| [consider] Preview deployments on PRs | When team size > 1 | iac-minion, kickoff |
| [consider] Durable Object session coordinator | When session contention >1% capture failures | iac-minion |
| [consider] Cloudflare Containers | When Browser Rendering limits exhausted AND Queues insufficient; monitor for GA | iac-minion, kickoff |
| [consider] CI Chromium binary caching for integration tests | After first CI run reveals the cache path | iac-minion, 0034-integration-tests |
| [consider] Promote integration tests to required CI check | After 2-4 weeks of stable green runs | test-minion, 0034-integration-tests |
| [consider] Deploy version check in smoke test | When a deploy silently fails to update the Worker | test-minion, cd-pipeline |
| [consider] Smoke test response time assertion | When Coralogix/RUM shows latency regression | test-minion, cd-pipeline |
| [consider] Automatic rollback on smoke failure | When deploy frequency >1/day or team size >1 | iac-minion, cd-pipeline |
| ~~[consider] Tag-based release versioning~~ | ~~Done (Phase 0065): v1.0.0 stability commitment, CI version sync, annotated tags~~ | ux-strategy-minion, cd-pipeline |
| [consider] queue_consumer_no_wait_for_wait_until compat flag (#159) | When Coralogix shows long queue consumer invocations (>60s p95) | Phase 0059b scaling research |
| ~~[consider] Auto-investigate Coralogix alerts with Claude Code (#139)~~ | ~~When alert volume makes manual triage unsustainable~~ -- DONE (Phase 0105), REMOVED (Phase 0110): the workflow broke when its pinned model was retired, the two alerts it got in October were noise, and alerts are email-only again | Phase 0046 |
| [consider] Disaster recovery strategy + D1 backups (#149) | Before first paying customer | observability-minion |

### Product Features

| Item | Condition | Source |
|------|-----------|--------|
| ~~[consider] Scheduled captures (cron-style)~~ | ~~When a user requests recurring capture~~ -- DONE (Phase 0059): CRUD API, Cron Trigger fan-out, per-tenant limits, web UI panel, 55 tests (Issue #107) | MVP.md |
| ~~[consider] Watch lists / bulk monitoring~~ | ~~Requires scheduling (also parked)~~ -- DONE (Phase 0288): a schedule has up to 10,000 URLs and can run every minute | MVP.md |
| ~~[consider] Change detection / diffing~~ | ~~Requires multiple captures over time~~ -- DONE (Phase 0067): Diff API endpoint, HTML text diff (diff-match-patch-es), screenshot hash comparison + client-side pixel diff, header diff, change badges on schedules/captures, visual diff UI with 3 comparison modes, webhook enrichment (Issue #115) | MVP.md |
| [consider] Diff unit/integration tests | Add test/diff.test.js for diffHtml, diffHeaders, diffScreenshot, computeChangeSummary, plus integration test for handleDiffCaptures endpoint | Phase 0067, lucy |
| ~~[consider] Pipeline diff stats optimization~~ | ~~Extract stats-only diffHtml variant~~ -- DROPPED 2026-10-23: no performance problem has shown up | Phase 0067, margo |
| ~~[consider] Screenshot similarity score in API~~ | ~~Surface numeric similarity percentage~~ -- DROPPED 2026-10-23: nobody asked for it | Phase 0067, prompt deviation |
| ~~[consider] Notifications~~ | ~~When event-driven workflows needed~~ -- DONE (Phase 0072): 6 notification types (capture failure, approaching/reached free limit, invoice generated, payment failure, weekly digest), Resend email delivery, RFC 8058 unsubscribe, notification preferences API + UI tab, GitHub OAuth email auto-population (Issue #111) | MVP.md |
| ~~[consider] Billing and quotas~~ | ~~When monetization actively planned~~ -- DONE (Phase 0056): usage-based free limit (100 captures/month without card, unlimited with card), pre-capture enforcement, usage dashboard, per-tenant D1 overrides (Issue #104). Pricing model: pure pay-per-capture, no subscriptions. | MVP.md |
| ~~[consider] Capture ID recovery~~ | ~~Solved by R1; remove after R1 ships~~ -- Resolved: R1 shipped. | ux-strategy-minion, kickoff |
| [consider] E2E Playwright browser tests for Web UI | When client-side JS complexity grows beyond current 3-view scope | Phase 0049, test-minion |
| [consider] AbortController for auth validation timeout | When auth UX polish is prioritized; currently low-risk race window | Phase 0049, code-review-minion |
| ~~[consider] OAuth for web UI (upgrade from API key input)~~ | ~~Done~~ -- DONE (Phase 0055): GitHub OAuth self-serve signup | Phase 0049, security-minion |
| [consider] Operator tenant linking (GitHub → existing tenant) | When an operator-managed tenant holder wants to use the web UI; manual D1 SQL available as workaround | Phase 0055, D9 |
| [consider] E2E Playwright browser tests for OAuth flow | When OAuth UI complexity grows or regression risk increases | Phase 0055, test-minion |
| [consider] Additional OAuth providers (Google, email/password) | When user demand for non-GitHub auth is demonstrated | Phase 0055, out-of-scope |
| [consider] OG image for landing page | When landing page visual design is considered final; placeholder worse than none | Phase 0052 |
| ~~[consider] Fix --color-text-muted contrast on landing page~~ | App token fixed in Phase 0080 (#595550); landing page uses own CSS — apply local override when a11y audit runs | Phase 0052 → 0080 |
| [consider] Ghost button border contrast (--color-border) | When a11y audit runs; global token change affects entire UI. Consider --color-border-interactive token | Phase 0080, deferred |
| [consider] Paywall and accept-only CMP handling (#156) | When a user needs to capture paywall/accept-only sites | Phase 0059b |
| ~~[consider] Automated autoconsent update pipeline (#152)~~ | ~~When manual update lag causes CMP regressions~~ -- DONE (Phase 0088 weekly workflow; Phase 0111: the battery tests the update itself, CI runs on its PRs) | Phase 0059b |
| [consider] Embed Stripe payment form instead of redirect (#147) | Billing UI shipped (Phase 0076) with redirect flow; activate if redirect causes UX friction | Phase 0058 → 0076 |
| [consider] Fetch-based capture for non-HTML resources (#143) | When a user needs to capture PDFs, APIs, or static files | Product |
| ~~[consider] GTM metrics: Cloudflare Web Analytics + Search Console (#148)~~ | ~~Phase 0066 shipped (ecosystem push); activate when measuring GTM impact~~ -- DONE (Phase 0102): Server-side Pirsch Analytics tracking across all three Workers (landing, docs, API), cross-domain funnel attribution via `?from=` params, 4 business events (Signup, First Capture, Payment Activated, Schedule Created), zero client-side JS (Issue #248). Cloudflare Web Analytics dropped in favor of Pirsch (server-side only, GDPR-compliant, cross-domain fingerprint). Search Console is a separate manual step. | GTM research |
| ~~[consider] SEO optimization for landing page (#136)~~ | ~~Phase 0066 shipped; activate when organic search traffic is a priority~~ -- DONE (Phase 0091): FAQ section, FAQPage/HowTo JSON-LD, AggregateOffer, OG/Twitter on all pages, sitemap fix, heading hierarchy fix (Issue #215) | GTM research |
| ~~[consider] Generative Engine Optimization / GEO (#137)~~ | ~~Phase 0066 shipped; activate when AI search visibility is a priority~~ -- DONE (Phase 0091): llms.txt on both sites, citation-friendly FAQ content, comprehensive Schema.org coverage (Issue #215) | GTM research |
| ~~[consider] Feature list and competitor comparison (#144)~~ | ~~When landing page content refresh~~ -- DONE (Phase 0090): Feature list section (10 capabilities) on landing page, summary comparison table (4 competitors), full comparison page on docs site (9 competitors × 7 columns) (Issue #144) | GTM research |
| [consider] DMCA takedown FAQ question (#255) | When a DMCA/takedown evidence docs page exists to serve as link target | Phase 0104 |
| [consider] FAQ/JSON-LD drift prevention CI check | When FAQ is expanded again or when a drift bug is discovered | Phase 0104 |
| [consider] Landing page title tag evaluation | When SEO strategy warrants broader title changes beyond meta description | Phase 0104 |

---

## Dropped Items

Removed from active backlog. Rationale preserved here.

| Item | Rationale |
|------|-----------|
| SSE / WebSocket | Explicitly rejected during kickoff; polling works for 5-30s lifecycle |
| Database for metadata (generic) | Rejected during kickoff as generic; D1 shipped in Phase 0047 (#96) |
| Domain-ownership certificate | Architecturally problematic; .well-known/signing-key already ties key to domain |
| Social signup (GitHub first) | No identity system, no users; self-acknowledged YAGNI |
| Network namespace isolation | Over-engineering; Cloudflare manages the browser sandbox |
| DNS rebinding integration tests | Untestable in current environment; residual risk accepted in Phase 0014 |
| Cloud metadata DNS alias tests | Only resolvable inside cloud VPCs; untestable on Cloudflare Workers |
| Additional security event types | Self-acknowledged "low signal-to-noise for MVP" |
| Auth reason codes | Finer-grained logging with no demonstrated need |
| R2 write try/catch granularity | Self-acknowledged "catch-all sufficient for MVP" |
| 404 rate limiting | Theoretical log amplification with no evidence of scanning |
| Coralogix Send Key IP allowlisting | Blast radius reduction for a key that hasn't leaked |
| Nonce-based CSP | Template doesn't use server-side dynamic data in scripts |
| SevDesk/lexoffice bookkeeping integration (#112) | Stripe Invoices + Stripe Tax handle legally compliant German Rechnungen. At current volume, Steuerberater works from Stripe exports directly. Revisit: when transaction volume makes manual DATEV import painful, evaluate Fizard (Stripe → DATEV bridge app, usage-based, German-hosted) before building custom integration. |
| HTML error pages for 404/429/503 | "Acceptable for MVP"; fix opportunistically |
| S3 Object Lock (WORM-certified) | For regulated customers who don't exist |
| Full HTTP exchange capture | Forensic-grade; far beyond current scope. HAR recording evaluated (Phase 0016-advisory) — Playwright `recordHar()` non-functional on Workers (3 independent blockers). Application-level serializer via existing route interceptor is viable future path if demand emerges. |
| Sub-resource archiving | Significant complexity for offline replay; not core to evidence. Partial coverage possible via application-level HAR serializer (see Full HTTP exchange capture). |
| Certificate info capture | Not available via Playwright API; forensic nicety |
| Network timing capture | Not available via Playwright API; forensic nicety. Partial coverage possible via application-level HAR serializer timing data. |
| Resource manifest (CSS/JS/images) | Significant complexity; HTML + screenshot prove content state. Partial coverage possible via application-level HAR serializer (see Full HTTP exchange capture). |

---

## Done

Completed items removed from active tracking:

- ~~R8: Auth identity enrichment~~ -- DONE (list-endpoint phase)
- ~~R1: List captures endpoint~~ -- DONE (list-endpoint phase): `GET /v1/captures` with cursor pagination, status filter, tenant isolation (pagination upgraded to offset/limit with filtering in Phase 0047)
- ~~R2: Key versioning and public key archive~~ -- DONE (key-versioning phase): keyId fingerprints, signing key archive in KV, historical key verification
- ~~R3: CORS for capture POST~~ -- DONE (cors-hsts-ratelimit phase): configurable origin allowlist, CORS headers on all POST responses including errors
- ~~R4: HSTS preload submission~~ -- DONE (cors-hsts-ratelimit phase): `preload` directive; submit domain to hstspreload.org post-merge
- ~~R5: X-RateLimit-Limit header~~ -- DONE (cors-hsts-ratelimit phase): per-IP ceiling header; global 503s omit it
- ~~R7: Content moderation policy and ToS~~ -- DONE (staging-and-tos phase)
- ~~R9: Staging environment~~ -- DONE (staging-and-tos phase)
- ~~CI/CD pipeline~~ -- CI added in 0012-open-source-readiness
- ~~Structured logging~~ -- DONE (mvo-coralogix)
- ~~TOCTOU gap mitigation~~ -- DONE (playwright-migration)
- ~~Cross-domain navigation blocking~~ -- DONE (playwright-migration)
- ~~Captured HTML XSS prevention~~ -- DONE (retrieval-endpoint)
- ~~R6: Hashed IP logging~~ -- DONE (hashed-ip-logging phase): HMAC-SHA256 `cip` field, daily key rotation, graceful degradation
- ~~R18: Batch capture endpoint~~ -- DONE (batch-capture-endpoint phase): POST /v1/captures/batch, 207 Multi-Status, per-URL SSRF, sequential rate limit consumption
- ~~Security event logging~~ -- PARTIAL (mvo-coralogix): auth failures, SSRF blocks, rate limit hits logged
- ~~HSTS header~~ -- DONE (static-verification-page)
- ~~R14: Production CD pipeline~~ -- DONE (cd-pipeline phase): deploy-production.yml, OPERATIONS.md, environment protection with approval gate
- ~~R12: Per-tenant API keys and tenant isolation~~ -- DONE (Phase 0037): KV-based key lookup with SHA-256 hash, admin API (POST/GET/DELETE /v1/admin/keys), dual-mode legacy fallback, scope enforcement (capture/read/admin), ADMIN_KEY infrastructure secret
- ~~R21: Per-tenant rate limiting~~ -- DONE (Phase 0045): dual-layer enforcement (CF ceiling + KV counter + IP guard), X-RateLimit-* headers, KV-based tenant config overrides, admin config endpoints
- ~~R22: Coralogix alerting rules~~ -- DONE (Phase 0046): 4 alert rules (capture failures, TSA failures, auth spikes, worker errors), provisioning script, runbooks, alert documentation
- ~~R30: D1 migration for metadata~~ -- DONE (Phase 0047): all metadata (captures, tenants, API keys, signing keys) migrated from KV to D1, offset/limit pagination with SQL filtering and sorting, KV retained only for rate limit counters
- ~~R19: Documentation site~~ -- DONE (Phase 0051): 11ty v3 static site at docs.webresourceledger.com, 6 guide pages, OpenAPI-generated API reference, WRL brand design system, Cloudflare Workers Static Assets deployment
- ~~R23: Landing page~~ -- DONE (Phase 0052): static HTML/CSS at webresourceledger.com, zero JS, full SEO (JSON-LD, OG, sitemap), WCAG AA, Cloudflare Workers Static Assets (Issue #100)
- ~~R25: Usage Metering~~ -- DONE (Phase 0053): D1 usage_counters table, per-tenant capture/storage/API counters via UPSERT, admin usage endpoint, waitUntil deferred writes (Issue #101)
- ~~R27: Webhooks / outbound callbacks~~ -- DONE (Phase 0054): CRUD API (POST/GET/DELETE + ping), HMAC-SHA256 signing (Stripe model), Cloudflare Queue dispatch with exponential backoff retry, Coralogix delivery logging, 68 tests (Issue #102)
- ~~R24: Self-serve signup (OAuth)~~ -- DONE (Phase 0055): GitHub OAuth 2.0 with PKCE, auto-tenant provisioning, first-key display, session management, account settings (key CRUD), ToS enforcement, 10 new routes (Issue #103)
- ~~R26: Tenant Quotas~~ -- DONE (Phase 0056): free limit (100 captures/month without payment method, unlimited with card), pre-capture enforcement with 429 payment_required, per-tenant D1 overrides, web UI usage dashboard with progress bars (Issue #104). Note: updated 2026-03-23 from tier-based (free/pro) to usage-based pricing model.
- ~~R29: Stripe usage-based billing~~ -- DONE (Phase 0058): Stripe API client (no SDK), webhook signature verification with event dedup, billing endpoints (checkout, portal, webhook), D1 billing columns, grace period on payment failure, free tier 200 captures/month (Issue #106)
- ~~R28: Scheduled captures (cron)~~ -- DONE (Phase 0059): CRUD API (POST/GET/DELETE /v1/schedules), Cloudflare Cron Trigger fan-out every minute, per-tenant schedule limits (default 10, configurable), scheduleId capture linking, web UI schedule panel, 55 tests, `croner` library (Issue #107)
- ~~R31: Capture metering to Stripe pipeline~~ -- DONE (Phase 0060): hourly batch meter event reporting with idempotency, graduated pricing module (4 tiers), billing sub-object on GET /v1/account/usage, D1 watermark tracking, 32 new tests (Issue #108)
- ~~R32: Content security scanning~~ -- DONE (Phase 0061): Google Web Risk pre-capture screening, daily rescan cron, quarantine enforcement with 451 responses, 2 Coralogix alerts, fail-open degradation (Issue #109)
- ~~R33: Capture auth gate~~ -- DONE (Phase 0062), REVISED (Phase 0075): simplified to list-only auth gate. Individual capture endpoints made public (128-bit ID = capability token). Share token system removed entirely. (Issues #110, #169)
- ~~R41: FRE 902(13) certification document~~ -- DONE (Phase 0073): Deterministic PDF certificate endpoint `GET /v1/captures/{id}/certificate`, Ed25519-signed, 6-section legal document with attestation block, web UI download button, 42 tests (Issue #141)
- ~~R42: Legal-evidence positioning~~ -- DONE (Phase 0074): Landing page updated with FRE 901(b)(9), 902(14), eIDAS Art. 41(2) references. New Legal Evidence docs guide page. Verification comparison table. No overclaiming -- "designed to support" language throughout. (Issue #142)
- ~~R36: Email notifications~~ -- DONE (Phase 0072): 6 transactional notification types, Resend email delivery via Cloudflare Queue, RFC 8058 one-click unsubscribe, notification preferences API (GET/PUT), Notifications UI tab, GitHub OAuth email auto-population, 2 Coralogix alerts (Issue #111)
- ~~R34: API versioning and stability commitment~~ -- DONE (Phase 0065): v1.0.0 version bump (openapi.yaml + package.json), CHANGELOG.md with retroactive history, DEPRECATION-POLICY.md (6-month notice, 30-day emergency), WRL-API-Version response header, CI version-sync enforcement, PR template (Issue #113)
- ~~R35: MCP directory listings and ecosystem~~ -- DONE (Phase 0066): server.json updated to 2025-12-11 registry schema, glama.json for Glama auto-indexing, PRs submitted to punkpeye/awesome-mcp-servers (Legal) + appcypher/awesome-mcp-servers (Security) + iipc/awesome-web-archiving (Acquisition + Utilities), MCP.so submission, doc bugs fixed (capture_page→capture_url, batch_capture removed, cursor→offset), 6 MCP client integration examples (VS Code, Claude Code, Cursor, Cline, Windsurf, Generic) (Issue #114)
- ~~R38: CDN for verification traffic~~ -- DONE (Phase 0068): Workers Cache API per-colo caching for verification endpoints, admin cache purge endpoint (URL-based, Free plan compatible), verify subdomain routing, Server-Timing + X-WRL-Cache headers, cache monitoring docs, key rotation runbook (Issue #116)
- ~~Admin dashboard~~ -- DONE (Phase 0093): Operator dashboard at /admin with tenant list, per-tenant detail (usage history, keys, config), platform overview stats, admin auth gate, 3 API endpoints, 43 new tests (Issue #203)

---

## Backlog Governance

**Adding items**: Only items the project owner explicitly deferred or that
address a user-reported need belong in the active backlog (Acts 1-3).
Agent-originated suggestions go to the Parking Lot with a concrete revisit
condition — not to the active backlog.

**Removing items**: Items are dropped when their premise is invalidated,
their scope is absorbed by another item, or they were added speculatively
without human validation. Dropped items stay in the Dropped Items table
with rationale.

**Size cap**: The active backlog (Acts 1-3) should not exceed 25 items.
Exceeding this threshold triggers a cleanup pass before new items are added.
