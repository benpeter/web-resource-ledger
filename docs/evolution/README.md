# Evolution Log

A chronological record of how this project was built, step by step.

Each directory captures a phase of development: the prompts that drove it,
the decisions made, and the rationale behind them. This serves as both a
build diary and a reference for anyone interested in agent-driven
software development.

| Phase | Description |
|-------|-------------|
| [0001-kickoff](0001-kickoff/) | Initial MVP scoping and planning |
| [0002-scaffold](0002-scaffold/) | Project scaffold and Cloudflare Worker (Issue #1) |
| [0003-url-validation](0003-url-validation/) | URL validation and SSRF prevention (Issue #2) |
| [0004-backlog-extraction](0004-backlog-extraction/) | Backlog extraction from phases 0001-0003 |
| [0005-capture-endpoint](0005-capture-endpoint/) | Capture endpoint with browser rendering (Issue #3) |
| [0006-wacz-bundling-signing](0006-wacz-bundling-signing/) | WACZ bundling and Ed25519 signing (Issue #4) |
| [0007-retrieval-endpoint](0007-retrieval-endpoint/) | Retrieval endpoint for metadata and artifacts (Issue #5) |
| [0008-first-handish-tests](0008-first-handish-tests/) | First production deployment and live end-to-end testing |
| [0009-verification-endpoint](0009-verification-endpoint/) | Public verification endpoint with three-check pipeline (Issue #6) |
| [0010-static-verification-page](0010-static-verification-page/) | Static verification page with content negotiation (Issue #7) |
| [0011-openapi-security-hardening](0011-openapi-security-hardening/) | OpenAPI spec completion and security hardening (Issue #8) |
| [0012-open-source-readiness](0012-open-source-readiness/) | Open-source readiness: .gitignore, LICENSE, CI, contributor docs |
| [0013-readme-landing-page](0013-readme-landing-page/) | README restructure as project landing page (Issue #16) |
| [0014-browser-session-reuse](0014-browser-session-reuse/) | Browser session reuse with Playwright migration for 10x throughput (Issue #21) |
| [0015-coralogix-logging](0015-coralogix-logging/) | Minimum viable observability with Coralogix integration (Issue #17) |
| [0016-auth-identity-list-endpoint](0016-auth-identity-list-endpoint/) | Auth identity enrichment and list captures endpoint (Issues #38, #31) |
| [0017-key-versioning](0017-key-versioning/) | Key versioning and public key archive for signing key rotation (Issue #32) |
| [0018-staging-and-tos](0018-staging-and-tos/) | Staging environment with automated deploy and legal documents (Issues #39, #37) |
| [0019-cors-hsts-ratelimit](0019-cors-hsts-ratelimit/) | CORS for capture POST, HSTS preload directive, and X-RateLimit-Limit header (Issues #33, #34, #35) |
| [0020-hashed-ip-logging](0020-hashed-ip-logging/) | HMAC-SHA256 hashed IP logging and categorizeError fix (Issues #36, #52) |
| [0021-capture-parameterization-advisory](0021-capture-parameterization-advisory/) | Advisory: capture request parameterization (cookies, viewport, evidence integrity) |
| [0022-docs-drift-audit](0022-docs-drift-audit/) | Post-Act 1 documentation drift audit and fix |
| [0023-staged-fallback-timeout](0023-staged-fallback-timeout/) | Staged fallback for capture timeout -- partial captures (Issue #53) |
| [0024-cd-pipeline](0024-cd-pipeline/) | Production CD pipeline with environment protection (Issue #44) |
| [0025-rfc3161-timestamps](0025-rfc3161-timestamps/) | RFC 3161 timestamp integration -- independent TSA temporal proof (Issue #41) |
| [0026-secrets-env-docs-onboarding](0026-secrets-env-docs-onboarding/) | Secrets and environment documentation for fork-ready onboarding |
| [0027-dual-screenshot-consent](0027-dual-screenshot-consent/) | Dual-screenshot cookie consent dismissal via autoconsent (Issue #58) |
| [0028-tsa-sectigo](0028-tsa-sectigo/) | Switch RFC 3161 TSA from DigiCert to Sectigo (Issue #66) |
| [0029-load-settle-strategy](0029-load-settle-strategy/) | Switch navigation from networkidle to load + settle delay (Issue #67) |
| [0030-tsa-error-logging](0030-tsa-error-logging/) | Log TSA errors instead of silently swallowing (Issue #72) |
| [0031-stage-level-timings](0031-stage-level-timings/) | Stage-level timing instrumentation for capture renderer (Issue #75) |
| [0032-optimize-capture-timeline](0032-optimize-capture-timeline/) | Adaptive settle, consent timeout 2s, graceful consent failure (Issue #79) |
| [0033-cmp-navigation](0033-cmp-navigation/) | Fix cross-domain navigation block and multi-frame consent injection (Issue #81) |
| [0034-integration-tests](0034-integration-tests/) | Integration tests with real browser captures (Issue #69) |
| [0035-cli-verify-tool](0035-cli-verify-tool/) | Zero-install CLI tool for full cryptographic verification of captures (Issue #78) |
| [0036-fail-loudly-2](0036-fail-loudly-2/) | Eliminate silent catch blocks — fail loudly on unexpected errors (Issue #70) |
| [0037-staging-deploy-race-condition](0037-staging-deploy-race-condition/) | Fix staging-production deploy race condition with workflow_run trigger (Issue #86) |
| [0038-per-tenant-api-keys](0038-per-tenant-api-keys/) | Per-tenant API keys with KV-based lookup, admin API, scope enforcement, dual-mode legacy fallback |
| [0039-audit-logging](0039-audit-logging/) | Audit logging for authenticated requests -- full tenant activity trail |
| [0040-autonomous-orchestration](0040-autonomous-orchestration/) | Autonomous execution framework for completing WRL as a SaaS product (28 phases, Acts 3-6) |
| [0041-mcp-server](0041-mcp-server/) | MCP server for web evidence capture -- AI agent integration (Issue #45) |
| [0043-batch-capture-endpoint](0043-batch-capture-endpoint/) | Batch capture endpoint for bulk URL archival workflows (Issue #48) |
| [0044-queue-migration](0044-queue-migration/) | Queue migration for capture processing -- Cloudflare Queue producer/consumer (Issue #46) |
| [0045-per-tenant-rate-limiting](0045-per-tenant-rate-limiting/) | Per-tenant rate limiting with dual-layer enforcement and admin config (Issue #94) |
| [0046-coralogix-alerting-rules](0046-coralogix-alerting-rules/) | Coralogix alerting rules for production health monitoring (Issue #95) |
| [0047-d1-migration-metadata](0047-d1-migration-metadata/) | D1 migration for metadata -- KV to edge SQLite (Issue #96) |
| [0048-brand-identity-design-system](0048-brand-identity-design-system/) | Brand identity and CSS design system -- tokens, components, logo, favicon (Issue #97) |
| [0049-web-ui-capture-browsing](0049-web-ui-capture-browsing/) | Web UI for capture submission and browsing -- vanilla JS dashboard served from Worker (Issue #47) |
| [0050-npm-publish-ci-automation](0050-npm-publish-ci-automation/) | npm publish CI automation -- GitHub Actions workflow, version bump tooling, changelog generation (Issue #98) |
| [0051-documentation-site](0051-documentation-site/) | Static documentation site with 11ty v3, OpenAPI-generated API reference, WRL brand styling, Cloudflare Workers deployment (Issue #99) |
| [0052-landing-page](0052-landing-page/) | Static HTML/CSS landing page for webresourceledger.com (Issue #100) |
| [0053-usage-metering](0053-usage-metering/) | Per-tenant usage metering with D1 counters and admin endpoint (Issue #101) |
| [0054-webhooks-outbound-callbacks](0054-webhooks-outbound-callbacks/) | Outbound webhook notifications for capture lifecycle events (Issue #102) |
| [0055-self-serve-signup-oauth](0055-self-serve-signup-oauth/) | GitHub OAuth self-serve signup with auto-tenant provisioning, session management, account settings UI (Issue #103) |
| [0056-tenant-quotas](0056-tenant-quotas/) | Per-tenant usage quotas with tier-based limits, pre-capture enforcement, web UI usage dashboard (Issue #104) |
| [0070-stripe-legal-pages](0070-stripe-legal-pages/) | Stripe-required legal pages: privacy, refund, terms, content policy (Issue #131) |
| [0071-replace-worker-url-with-custom-domain](0071-replace-worker-url-with-custom-domain/) | Replace wrl.benpeter.workers.dev with api.webresourceledger.com across code, config, and docs (Issue #134) |
| [0057-e2e-test-suite-playwright](0057-e2e-test-suite-playwright/) | Playwright e2e test suite: 10 tests across 6 specs, CI workflow, staging tenant provisioning (Issue #105) |
| [0058-stripe-usage-billing](0058-stripe-usage-billing/) | Stripe usage-based billing: checkout, portal, webhook handlers, D1 billing columns, grace period logic (Issue #106) |
| [0059-scheduled-captures-cron](0059-scheduled-captures-cron/) | Scheduled captures with Cron Triggers: CRUD API, fan-out handler, per-tenant limits, web UI panel (Issue #107) |
| [0060-capture-metering-stripe-pipeline](0060-capture-metering-stripe-pipeline/) | Capture metering to Stripe pipeline: hourly batch reporter, graduated pricing, billing dashboard endpoint (Issue #108) |
| [0061-content-security-scanning](0061-content-security-scanning/) | Content security scanning: Google Web Risk pre-capture screening, daily rescan cron, quarantine enforcement (Issue #109) |
| [0062-capture-auth-gate](0062-capture-auth-gate/) | Capture auth gate for multi-tenant: tenant auth on retrieval endpoints, share tokens for delegated access, CLI token propagation (Issue #110) |
| [0063-eidas-qualified-timestamps](0063-eidas-qualified-timestamps/) | eIDAS qualified timestamps: account-level opt-in, dual-TSA WACZ assembly, verification, Stripe billing, settings UI (Issue #138) |
| [0059b-capture-quality](0059b-capture-quality/) | Capture quality improvements: error page detection, subresource limit 200→500, autoconsent v14.63.0, lazy-load scrolling, test battery |
| [0075-simplify-capture-access-model](0075-simplify-capture-access-model/) | Simplify capture access model: remove share tokens, make individual capture endpoints public, auth-gate list only (Issue #169) |
| [0076-billing-ui-panel](0076-billing-ui-panel/) | Billing UI panel: usage dashboard with charges, pricing tiers, invoice threshold, payment status, Stripe portal link, eIDAS add-on (Issue #170) |
| [0074-legal-evidence-positioning](0074-legal-evidence-positioning/) | Legal-evidence positioning: landing page FRE/eIDAS framing, Legal Evidence docs guide, verification comparison (Issue #142) |
| [0073-fre-902-13-certificate](0073-fre-902-13-certificate/) | FRE 902(13) certification PDF: deterministic Ed25519-signed document, API endpoint, web UI download button, 42 tests (Issue #141) |
| [0077-settings-schedules-ui-polish](0077-settings-schedules-ui-polish/) | Settings & schedules UI polish: 18+ missing CSS selectors, card padding, mobile breakpoints, billing DOM cleanup (Issue #161) |
| [0072-email-notifications](0072-email-notifications/) | Email notifications: 6 transactional types, Resend delivery via queue, RFC 8058 unsubscribe, preferences API + UI, OAuth email auto-population (Issue #111) |
| [0078-ui-fixes-batch](0078-ui-fixes-batch/) | UI fixes batch: URL auto-prepend in capture form, "Art." → "Article" on verify page, billing stat spacing (Issues #179, #180, #183) |
| [0080-ui-ux-fixes-batch](0080-ui-ux-fixes-batch/) | UI/UX fixes batch: sign-in contrast, billing status dedup, docs nav link, key-creation alert (Issue #213) |
| [0079-homepage-pricing-screenshot-quality](0079-homepage-pricing-screenshot-quality/) | Homepage pricing update and screenshot quality: real graduated tier pricing, deviceScaleFactor 2→4 (Issues #182, #184) |
| [0065-api-versioning](0065-api-versioning/) | API versioning and stability commitment: v1.0.0, CHANGELOG.md, DEPRECATION-POLICY.md, CI enforcement, WRL-API-Version header (Issue #113) |
| [0066-mcp-directory-listings](0066-mcp-directory-listings/) | MCP directory listings and ecosystem: server.json registry update, Glama/MCP.so/awesome-lists submissions, doc bug fixes, 6 client integration examples (Issue #114) |
| [0067-change-detection-diffing](0067-change-detection-diffing/) | Change detection and diffing: diff API endpoint, HTML text diff (diff-match-patch-es), screenshot hash + client pixel diff, header diff, change badges, visual diff UI with 3 modes, webhook enrichment (Issue #115) |
| [0068-cdn-verification-traffic](0068-cdn-verification-traffic/) | CDN for verification traffic: Workers Cache API per-colo caching, admin cache purge endpoint, verify subdomain routing, Server-Timing headers, operational docs (Issue #116) |
| [0080-notification-email-change](0080-notification-email-change/) | Email verification flow: pending-email pattern, HMAC tokens with 24h expiry, GET+POST verification, resend with cooldown, cross-tab detection (Issue #195) |
| [0069-compliance-documentation](0069-compliance-documentation/) | Enterprise compliance documentation: security whitepaper, DPA template, subprocessor list, incident response, data retention/deletion, privacy policy fixes (Issue #117) |
| [0081-webhook-docs-payload-fixes](0081-webhook-docs-payload-fixes/) | Webhook docs & payload fixes: artifact URLs in capture.complete, signature echo in ping response, 9 docs corrections, OpenAPI updates (Issue #212) |
| [0082-backend-fixes-batch](0082-backend-fixes-batch/) | Backend fixes batch: notification skip for approaching_limit, descriptive Content-Disposition filenames (Issues #187, #181, #214) |
| [0083-merge-timestamp-checks](0083-merge-timestamp-checks/) | Merge timestamp checks: single "Time verification" row replacing separate Timestamp imprint and Qualified timestamp rows (Issue #167) |
| [0084-email-verify-tests](0084-email-verify-tests/) | Email verification flow tests: 31 tests for token generation, GET/POST handlers, resend, and notification continuity (Issue #199) |
| [0085-mcp-api-sync](0085-mcp-api-sync/) | Sync MCP server with current API surface and establish drift prevention (Issue #202) |
| [0086-mermaid-architecture-diagrams](0086-mermaid-architecture-diagrams/) | Add Mermaid architecture diagrams to docs site: user interaction flows + capture pipeline & integrity chain (Issue #168) |
| [0087-llm-developer-reference](0087-llm-developer-reference/) | LLM-oriented developer reference for WRL internals: D1 schema, API routes, bindings, secrets, queues, crons (Issue #201) |
| [0088-autoconsent-ci](0088-autoconsent-ci/) | Automated autoconsent update pipeline: GitHub Action for weekly vendor updates with test battery (Issue #152) |
| [0089-landing-legal-section-ordering](0089-landing-legal-section-ordering/) | Landing page section reorder: Use Cases above How It Works, trust bar rejected, legal claims stay in use case card (Issue #207) |
| [0090-feature-list-competitor-comparison](0090-feature-list-competitor-comparison/) | Feature list and competitor comparison table on landing page and docs site (Issue #144) |
| [0091-seo-geo-optimization](0091-seo-geo-optimization/) | SEO + GEO optimization for landing page and docs site — structured data, FAQ, sitemaps, llms.txt (Issue #215) |
| [0092-legal-flag-verify-cli](0092-legal-flag-verify-cli/) | --legal flag for verify CLI: 7-section plain-text and JSON legal reports with FRE 901(b)(9) and eIDAS Art. 41 references (Issue #166) |
| [0093-admin-dashboard](0093-admin-dashboard/) | Operator admin dashboard: tenant list, per-tenant detail, platform overview, admin auth gate, 3 API endpoints (Issue #203) |
| [0094-sign-in-button-contrast-fix](0094-sign-in-button-contrast-fix/) | Fix CSS specificity bug: Sign-in button text unreadable in landing page header, WCAG AA contrast failure (Issue #225) |
| [0095-fix-toctou-swap-verified-email](0095-fix-toctou-swap-verified-email/) | Fix TOCTOU gap in swapVerifiedEmail() WHERE clause — pin pending_email = ? (Issue #222) |
| [0097-table-flip](0097-table-flip/) | Flip comparison tables to standard features-as-rows orientation, fix docs layout overflow with scoped wide-content modifier (Issue #233) |
| [0098-docs-nav](0098-docs-nav/) | Add 2-level hierarchy to docs left rail navigation with section grouping (Issue #235) |
| [0099-unified-nav](0099-unified-nav/) | Unified navigation header and footer across all WRL subdomains: shared site-nav.css, site header on docs and app UI, full footer on all surfaces (Issue #224) |
| [0100-honest-positioning](0100-honest-positioning/) | Honest positioning update: acknowledge where WRL loses, credit Webrecorder, add "When to Use Something Else" sections, update stale status copy, add "How WRL Was Built" docs page |
| [0102-pirsch-analytics](0102-pirsch-analytics/) | Server-side Pirsch Analytics tracking across all three Workers: page views, funnel events, OAuth attribution passthrough, zero client-side JS (Issue #248) |
| [0103-swgde-docs-alignment](0103-swgde-docs-alignment/) | SWGDE Best Practices alignment mapping page and cross-references for forensic web capture documentation (Issue #259) |
| [0104-segment-faq-landing-page](0104-segment-faq-landing-page/) | Segment-targeted FAQ expansion: 12 questions across legal, OSINT, compliance, brand protection with FAQPage JSON-LD (Issue #255) |
| [0105-auto-investigate-coralogix-alerts](0105-auto-investigate-coralogix-alerts/) | Automated Coralogix alert investigation via webhook receiver, GitHub Actions, and Claude Code (Issue #139) |
| [0106-diff-view-any-two-captures](0106-diff-view-any-two-captures/) | Compare any two captures of the same URL from the dashboard, not just the latest scheduled pair (Issue #236) |
| [0107-stripe-authoritative-billing](0107-stripe-authoritative-billing/) | Stripe-authoritative billing amounts: cache upcoming invoice from Stripe, show actual vs estimated charges |
| [0108-drop-despicable-agents](0108-drop-despicable-agents/) | Stop using despicable-agents: remove the agent-framework and process.md instructions from CLAUDE.md, keep the evolution log |
| [0109-free-storage-limit](0109-free-storage-limit/) | Free storage limit raised from 1 GB to 10 GB per month; storage and scheduler cut-offs now send the limit_reached email |
| [0110-remove-alert-investigation](0110-remove-alert-investigation/) | Remove the Coralogix webhook, the Worker endpoint and the GitHub Actions alert-investigation workflow; alerts are email-only |
| [0111-autoconsent-pipeline](0111-autoconsent-pipeline/) | Weekly autoconsent PRs get a real CI run, and the battery compares the update against the deployed version on staging instead of re-testing the old one |
| [0112-auth-alert-noise](0112-auth-alert-noise/) | Auth Failure Spike alert ignores requests without a credential and fires above 10 in 15 minutes; cron logs checked complete |
| [0113-analytics-events](0113-analytics-events/) | Pirsch counts HTML page views only and receives capture, first-capture, schedule and payment events it accepts, without account identifiers |
| [0114-first-key-recovery](0114-first-key-recovery/) | The first API key waits 24 hours instead of 1, a missing key can be replaced on the welcome screen, and both cases are counted |
| [0115-findable-capture-form](0115-findable-capture-form/) | Docs and landing say you can capture from the browser; Getting Started polls the status endpoint instead of a record that answers 404 while pending |
| [0116-use-case-pages](0116-use-case-pages/) | Docs pages for preserving a site, compliance surveys and seller or listing evidence; batch docs say 20 URLs, as production allows |
| [0117-tall-page-screenshots](0117-tall-page-screenshots/) | Pages taller than 8000 px failed every capture; the screenshot is now clipped to the top 8000 px instead |
| [0118-screenshot-scale-2x](0118-screenshot-scale-2x/) | Screenshots render at 2x device scale instead of 4x, about a quarter of the size |
| [0119-pirsch-log-await](0119-pirsch-log-await/) | Pirsch rejection logs and six other failure logs can no longer be dropped when a Worker ends |
| [0120-scheduled-double-count](0120-scheduled-double-count/) | Scheduled captures count once, when they complete, instead of twice |
| [0121-failure-reasons](0121-failure-reasons/) | Bot-check pages fail the capture instead of completing, and failed captures keep the reason of the last attempt everywhere |
| [0122-landing-demo-capture](0122-landing-demo-capture/) | The landing hero links to a real capture that visitors can verify themselves |
| [0123-dlq-alert](0123-dlq-alert/) | Alert on captures that land in the dead-letter queue, the normal path for permanent failures that no alert covered |
| [0124-landing-https](0124-landing-https/) | Redirect plain HTTP to HTTPS on every host and send HSTS from the landing page; the old Transform Rule was already gone |
| [0125-tracker-hygiene](0125-tracker-hygiene/) | Repo backlog frozen and cleaned; TSA and license notes checked against production and corrected |
| [0126-queue-lifecycle-docs](0126-queue-lifecycle-docs/) | INTERNALS.md describes how a capture moves through the queue, retries and the dead-letter queue |
| [0127-e2e-own-echo](0127-e2e-own-echo/) | The E2E webhook test uses an echo endpoint on the landing Worker instead of httpbin.org |
| [0128-support-contact](0128-support-contact/) | hello@webresourceledger.com for requests, a support page with no SLA, and docs headings with ids so anchor links work |
| [0129-retention-purges](0129-retention-purges/) | Weekly purge of quarantined captures after 90 days and trimming of usage counters after 12 periods; the weekly cron runs on Mondays and no longer runs the schedule tick a second time |
| [0130-bulk-capture](0130-bulk-capture/) | Read a sitemap through the API, MCP and dashboard, and capture a pasted list or sitemap from the dashboard at the tenant's rate limit |
| [0131-email-login](0131-email-login/) | Sign in with an emailed link as an alternative to GitHub |
| [0132-schedule-management](0132-schedule-management/) | Edit, pause and resume schedules (API, MCP, dashboard), see one schedule's captures, schedule status follows its capture |
| [0133-ci-node24-playwright](0133-ci-node24-playwright/) | Scheduled E2E runs work again on Ubuntu 26.04 runners (Playwright 1.65), and every GitHub Action runs on Node 24 |
| [0134-usage-api-key](0134-usage-api-key/) | `GET /v1/account/usage` takes an API key as documented, its API reference matches the response, and the quota E2E test waits for the usage counter |
| [0135-mcp-sdk-security](0135-mcp-sdk-security/) | `/mcp` limits request bodies to 256 KiB and tool arguments to 1,000 elements; MCP SDK 1.32.2 and zod 4.6.7; production dependencies have no audit findings |
| [0136-landing-assets-log](0136-landing-assets-log/) | Landing and docs Workers log failed asset fetches, the queue consumer logs when it can't mark a capture failed, and telemetry no longer shows as Critical in Coralogix |
| [0137-mcp-docs-sync](0137-mcp-docs-sync/) | MCP guide documents every tool and a test keeps it that way; `list_schedules` shows paused schedules; `docs/mcp.md` points to the guide |
| [0138-sign-partial-captures](0138-sign-partial-captures/) | Partial captures get a signed, timestamped WACZ and verify like full ones; every bundle records `captureQuality`; the verify page and `verify_capture` show a partial render |
| [0139-stale-pending-captures](0139-stale-pending-captures/) | Captures still pending a day after submission are marked failed on the hour; MCP stops telling agents to resubmit after 30 seconds; Coralogix event list and log severities match Coralogix |
| [0140-digest-dates](0140-digest-dates/) | The weekly digest names its period as dates instead of timestamps |
| [0141-screenshot-coverage](0141-screenshot-coverage/) | Captures record whether the screenshot shows the whole page or only its top 8,000 px, signed into the WACZ and shown on the verify page and in `get_capture` |
| [0142-route-table-sync](0142-route-table-sync/) | The INTERNALS route table lists every route with the right auth, the API reference marks the notification routes session-only, and a test keeps router, table and spec in step |
| [0143-auth-ratelimit-header](0143-auth-ratelimit-header/) | `X-RateLimit-Limit` on sign-in, account and billing routes says 10, the limit they share; the limits page lists the per-IP limits |
| [0144-mcp-keyless-discovery](0144-mcp-keyless-discovery/) | MCP directories can list WRL's tools: `initialize`, `ping` and `tools/list` answer without a key, rate-limited per IP; tool calls still need one |
| [0145-auth-scope-table](0145-auth-scope-table/) | The authentication guide's scope table covers every endpoint that takes an API key, checked by the route sync test; 1.1.0 released and tagged |
| [0146-alerts-sync](0146-alerts-sync/) | The incident-response page, whitepaper and ops guide name all eleven Coralogix alerts with their real thresholds, checked against `provision-alerts.sh` |
| [0147-request-state-isolation](0147-request-state-isolation/) | A request without credentials no longer inherits the previous caller's tenant: public capture reads stop returning 404 after an authenticated request, and the diff route needs its own key again |
| [0148-identity-docs](0148-identity-docs/) | The DPA, whitepaper and retention page cover email sign-in and the stored notification address; the legal-evidence page says what happens when the timestamp authority can't be reached |
| [0149-email-login-logs](0149-email-login-logs/) | Failed writes of the sign-in link counters and failed cleanup of expired links are logged instead of discarded |
| [0150-first-key-tos](0150-first-key-tos/) | The first API key can't be fetched before the terms of service are accepted |
| [0151-vitest-4](0151-vitest-4/) | Tests run on vitest 4 and vitest-pool-workers 0.19; the request-state fix holds when env is a Proxy |
| [0152-tenant-deletion](0152-tenant-deletion/) | Admin routes request, cancel and carry out the account deletion the data-retention page promises; blocked accounts get a 403 instead of a garbled 429 |
| [0153-mcp-quota](0153-mcp-quota/) | MCP capture tools check the monthly quota and account state like the REST endpoints; `get_usage` shows real numbers for blocked accounts |
| [0154-verify-page-url](0154-verify-page-url/) | `@w-r-l/verify` 0.4.0 names the captured page and its capture time from the signed manifest; CI runs the package tests |
| [0155-mcp-threat-check](0155-mcp-threat-check/) | MCP capture tools screen URLs with Google Web Risk like the REST endpoints; security pages say eleven alerts and cover email sign-in |
| [0156-eidas-all-paths](0156-eidas-all-paths/) | Batch, MCP and scheduled captures get a qualified timestamp when the account has the setting on |
| [0157-schedule-limit](0157-schedule-limit/) | Schedule-limit 429 carries `limitType: "schedules"`, admin config answers 400 for a bad `schedules.maxSchedules`, docs state the limit of 10 and the compare tables show WRL schedules |
| [0158-schedule-list-limit](0158-schedule-list-limit/) | `GET /v1/schedules` and MCP `list_schedules` report the schedule limit, so the dashboard shows an operator-raised limit instead of always 10 |
| [0159-env-config-sync](0159-env-config-sync/) | Every Worker secret and variable documented and checked by `test/env-sync.test.js`; staging emails and webhooks link to staging; unread `STRIPE_PUBLISHABLE_KEY` removed |
| [0160-schedule-nudge](0160-schedule-nudge/) | The dashboard suggests a schedule on capture pages and after a capture in accounts without schedules, opening the schedule form with the URL filled in |
| [0161-bundle-software](0161-bundle-software/) | Evidence bundles and the header fetch name the WRL release and commit (`WRL/1.3.0+564eae4`) instead of `WRL/0.1` |
| [0162-api-response-schemas](0162-api-response-schemas/) | Schedule responses drop the internal `tenant_id`; the API reference documents the fields the responses carry, including the `qualifiedTimestamp` check |
| [0163-og-image](0163-og-image/) | Shared links to the landing page, its policy pages and the docs show a preview card image |
| [0164-first-capture-guide](0164-first-capture-guide/) | The empty captures list of a new account says what a capture gives, offers an example URL and links the API and MCP guides |
| [0165-digest-all-captures](0165-digest-all-captures/) | The weekly digest goes to every account with captures that week, with one row for captures no active schedule made |
| [0166-sign-in-links](0166-sign-in-links/) | The landing and docs sign-in buttons open the sign-in page with GitHub and an emailed link instead of going straight to GitHub |
| [0167-compare-refresh](0167-compare-refresh/) | The comparison page adds ProofSnap, DEPT and the archive.today context, and both pages count the tools in its table |
| [0168-email-notifications-docs](0168-email-notifications-docs/) | A docs page lists the emails WRL sends, when each goes out, where they go and how to turn them off |
| [0169-stale-fail-webhooks](0169-stale-fail-webhooks/) | A capture WRL lost track of sends the capture.failed webhook and email, and the webhook examples show the real retryable and quarantine values |
| [0170-rescan-every-night](0170-rescan-every-night/) | The nightly Web Risk re-scan checks every captured URL each night instead of every second night |
| [0171-docs-diagrams](0171-docs-diagrams/) | The docs diagrams, blocked by the CSP since March, are SVG images rendered from Mermaid sources, with their content corrected |
| [0172-capture-event-ip](0172-capture-event-ip/) | Capture events sent to Pirsch no longer give the captured site's address as the visitor's ip |
| [0173-security-txt](0173-security-txt/) | webresourceledger.com serves a security.txt that names the reporting channel, and the API, verify and docs hosts redirect to it |
| [0174-cloudflare-playwright-1-4](0174-cloudflare-playwright-1-4/) | Captures use `@cloudflare/playwright` 1.4.0, loaded only when a capture runs, so cold starts without a capture got faster instead of slower |
| [0175-site-deps-security](0175-site-deps-security/) | The docs site build dependencies have no open Dependabot or npm audit findings; the built pages are unchanged |
| [0176-problem-fields](0176-problem-fields/) | The API reference describes the extra fields of 429, 422 and 451 problem responses and the 451s of verify and diff |
| [0177-openapi-webhooks](0177-openapi-webhooks/) | `openapi.yaml` describes the webhook delivery request, so the API reference and client generators show its headers and body |
| [0179-verify-preview-card](0179-verify-preview-card/) | A verification link pasted into a chat or a post shows a card with the captured page and the capture time |
| [0178-subresource-cap-partial](0178-subresource-cap-partial/) | A page can make 2000 requests instead of 500, and a page past the cap is captured as partial instead of failing on some runs; the capture says the cap was reached |
| [0180-render-http-status](0180-render-http-status/) | A capture records the HTTP status the site answered the browser with, and says so where people look when it was an error, so a block page no longer passes as the page |
| [0181-mcp-keyless-lists](0181-mcp-keyless-lists/) | MCP directories that ask for resources and prompts without a key get "there are none" instead of a 401 |
| [0182-battery-blocked-sites](0182-battery-blocked-sites/) | The battery gate of the weekly autoconsent update leaves out sites that refused the browser instead of blaming the update for them |
| [0183-verify-cli-capture-quality](0183-verify-cli-capture-quality/) | The standalone verifier says when a capture is partial, shows only the top of the page, or shows an error answer from the site |
| [0184-partial-full-pipeline](0184-partial-full-pipeline/) | A page that hits the 20 second load timeout gets the settle, scroll and consent steps before it is captured as partial, and a blank one fails instead of being stored |
| [0185-after-consent-reload](0185-after-consent-reload/) | After a cookie banner is declined WRL lets the page come to rest, and scrolls a page that reloaded itself again, before the second screenshot |
| [0186-smoke-refusal-reason](0186-smoke-refusal-reason/) | Deploys had stopped because the staging smoke tenant was out of quota; the smoke test now says why a capture was refused, and the runbook names the tenant and its limit |
| [0187-consent-json-rules](0187-consent-json-rules/) | WRL sends autoconsent's hand-written JSON rules to the page and gives a banner up to 10 seconds, so 19 of 36 test sites get their cookie banner declined where 5 did; a consent tool that shows no banner is `notDetected`, not `failed` |
| [0188-late-reload-after-consent](0188-late-reload-after-consent/) | A site that reloads itself later than 2 seconds after its banner was declined is captured after the reload, not halfway through it; the attempt used to fail when the reload came while the HTML was read |
| [0189-scroll-in-one-call](0189-scroll-in-one-call/) | The scroll that loads lazy content runs inside the page in one call, for 10 seconds at most: on a page with 1,400 ad requests it took 39 to 74 seconds and takes 10 to 18; a screenshot that runs into its 90 second limit is reported as such |
| [0190-reload-during-settle](0190-reload-during-settle/) | A site that reloads itself while WRL waits for open requests after a declined banner (2 to 5 seconds after the choice) is captured after the reload, with its scroll; phases 0185 and 0188 covered the time before and after that wait |
| [0191-consent-setup-limit](0191-consent-setup-limit/) | Setting up the cookie banner step has 15 seconds: on a page with 340 ad frames a call to the browser stayed unanswered and the capture sat for ten minutes until its attempt was ended |
| [0192-render-logs-no-wait](0192-render-logs-no-wait/) | The renderer sends its log lines without waiting for each one and waits for all of them once the browser is released; a capture spent about 2 seconds on those waits |
| [0193-schedule-update-log](0193-schedule-update-log/) | A schedule edit logs its edited fields as `fields` under one event name; as `changed` the log store kept the line as unparsed text, so no query found the edit that explained an hourly schedule |
| [0194-page-check-limit](0194-page-check-limit/) | The two checks of the loaded page before the scroll and the two small calls after it have 15 seconds each; on a page that kept the browser busy an attempt sat in one of them for two minutes, until the browser session was closed for being idle |
| [0195-height-read-limit](0195-height-read-limit/) | The height read before each screenshot and the ready state read after a navigation timeout have 30 seconds each, the last two small calls to the page without a limit; in one attempt 148 seconds passed before a screenshot that has 90 failed |
| [0196-capture-retention](0196-capture-retention/) | Captures older than `CAPTURE_RETENTION_DAYS` are deleted hourly (staging sets 30, production keeps captures), and an admin route deletes a tenant's captures and keeps the account; used for the founder tenant's 609 captures |
| [0197-browser-location](0197-browser-location/) | A capture records where its browser went out to the web (Cloudflare data center and country, from Cloudflare's trace page, once per session) in `captureSettings.browserLocation`, signed into the WACZ and shown on the verification page, dashboard, MCP and certificate |
| [0198-battery-location](0198-battery-location/) | The autoconsent battery records each capture's data center, and a banner lost in another data center is a `location` change, not a regression |
| [0199-datadome-bot-check](0199-datadome-bot-check/) | nytimes.com and etsy.com answer WRL's browser with a DataDome captcha page (HTTP 403), which failed as a blank page; it is now recognised and the capture fails with "The site showed a DataDome bot check instead of the page" |
| [0200-limit-warning-emails](0200-limit-warning-emails/) | A free account gets a warning at 8 of its 10 GB of storage, and an email when a batch asks for more free captures than are left, each once a month under the existing "Approaching limit" and "Limit reached" preferences |
| [0201-hold-requests-during-screenshots](0201-hold-requests-during-screenshots/) | While WRL takes the screenshots, after the page has loaded, settled and been scrolled, new requests are held back (the page's own reload excepted), so screenshots of ad-heavy pages no longer wait for hundreds of ad requests; the count is recorded as `requestsHeldBack` |
| [0202-size-cap-partial](0202-size-cap-partial/) | Past 50 MB a page is captured as partial (`render.sizeLimitReached`) instead of failing, for the whole capture, and the rendered HTML gets its own 15-million-character limit before it is read into the Worker; an hourly workflow emails when a Worker run hits `exceededMemory` |
| [0203-public-endpoint-hardening](0203-public-endpoint-hardening/) | The capture record and status called without a key get the per-IP limit artifacts already had, every API response carries `X-Robots-Tag: noindex`, and tests pin that a wrong key gets 401 on the public capture routes |
| [0204-alert-names-captures](0204-alert-names-captures/) | The worker health alert lists the captures the killed runs were working on, with account, GitHub login and page, found in Coralogix as attempts without an outcome |
| [0205-resend-bounces](0205-resend-bounces/) | Resend reports bounces and spam complaints to `POST /v1/resend/webhook`: a permanent bounce unverifies the notification address, a complaint turns its notifications off |
| [0206-release-quarantine](0206-release-quarantine/) | An admin route releases a Web Risk quarantine for one capture or every capture of its URL; the release is recorded in `threat_checks` and the nightly re-scan leaves released captures alone |
| [0207-webhook-pause-redeliver](0207-webhook-pause-redeliver/) | `PATCH /v1/webhooks/{id}` pauses, resumes or changes a webhook, and `POST /v1/webhooks/{id}/redeliver` sends a finished capture's event again |
| [0208-viewport](0208-viewport/) | `POST /v1/captures` takes a `viewport`; the screenshot height cap scales with the width to keep the pixel count, and `captureSettings.viewport` records the size on every capture |
| [0209-fetch-capture](0209-fetch-capture/) | A URL that answers 2xx with a non-HTML type is fetched and signed byte for byte without a browser, up to 10 MB, as the `resource` artifact |
| [0210-consent-walls](0210-consent-walls/) | A consent wall autoconsent has no rule for is answered by WRL: its decline button, else its settings with every choice unticked, else accept, which `captureSettings.consent` records as `result: accepted` and the verify page shows |
| [0211-link-rot-checker](0211-link-rot-checker/) | Free Link Rot Checker at webresourceledger.com/tools/link-rot-checker: up to 100 URLs in batches of 10, every hop checked like a capture URL, six results, a CSV and a link to share the run |
| [0212-file-failures](0212-file-failures/) | A file the browser gets as a download is fetched directly; a PDF without a `page.goto` response is still recorded as a file; tab crashes and refused file fetches get their own messages instead of "Capture could not be completed" |
| [0213-takedown-evidence](0213-takedown-evidence/) | Docs page on evidence around DMCA and DSA takedowns, for senders and for people whose content was removed, and two landing FAQ entries |
| [0214-lazy-placeholders](0214-lazy-placeholders/) | Lazy images inside the screenshot whose `src` is a placeholder get their `data-src`/`data-srcset`; `render.lazyLoad` records `imagesFilled` and `scrollCutShort` |
| [0215-watch-lists](0215-watch-lists/) | Watch lists: a schedule captures up to 100 URLs (`urls`, migration 0020), one capture per URL, quota counted per URL, queue messages sent only after the schedule advanced |
| [0216-overlay-paywall](0216-overlay-paywall/) | `render.overlayCoverage` (fixed elements over the window at screenshot time), `render.paywallSignals`, and `failureReason` for a failed consent step; noted only, nothing closed |
| [0217-automation-guides](0217-automation-guides/) | Docs page `/automation/`: capture from Zapier, Make and n8n with their HTTP request step and webhook trigger, and get the result by `capture.complete` or polling |
| [0218-wacz-replay](0218-wacz-replay/) | WACZ index fixed for ReplayWeb.page: `filename` relative to `archive/`, the headers record no longer indexed under the page URL |
| [0219-embedded-checkout](0219-embedded-checkout/) | "Set up billing" shows Stripe Embedded Checkout in the dashboard (`uiMode: embedded`, basil `ui_mode: embedded`), CSP allows Stripe, hosted redirect kept as fallback |
| [0220-capture-host](0220-capture-host/) | Sites PR 1: `captures.host` (migration 0021, backfilled) and the `host` filter on `GET /v1/captures` and MCP `list_captures` |
| [0221-change-detection](0221-change-detection/) | Sites PR 2: change detection for every capture against the previous capture of the URL, `text_hash`/`text_changed` (migration 0022), `changeSummary.text`, webhook `textChanged`, badges follow the text |
| [0222-sites-api](0222-sites-api/) | Sites PR 3: `GET /v1/sites`, `/v1/sites/{host}`, `/v1/sites/{host}/pages`, MCP `list_sites`/`list_site_pages`, docs page /sites/ |
| [0223-sites-dashboard](0223-sites-dashboard/) | Sites PR 4: dashboard Sites list and site tree (`src/ui/ui-sites.js`) |
| [0224-capture-on-publish](0224-capture-on-publish/) | Sites PR 5: site settings (`sites`, migration 0023), publish hook `POST /v1/hooks/site/{token}`, site checks from the sitemap, MCP `check_site`, docs page /capture-on-publish/ |
| [0225-site-settings-ui](0225-site-settings-ui/) | Sites PR 6: dashboard Add a site with cost line, site settings and publish hook view, Check for changes now, Not captured pages |
| [0226-page-history](0226-page-history/) | Sites PR 8: `GET /v1/sites/{host}/history` (versions, `at`), MCP `get_page_history`, dashboard page history with CSV and the date question |
| [0227-sites-docs](0227-sites-docs/) | Sites PR 7: use case /use-cases/website-record/, how-tos /github-actions/ and /wordpress/, article /pricing-page-history/, /sites/ additions, landing card and FAQ |
| [0228-site-lastmod](0228-site-lastmod/) | Sites PR 9: site checks capture pages whose sitemap `<lastmod>` is later than their latest capture; `changedPages`, `withLastmod`, `allStamped`; Out of date in the dashboard |
| [0229-site-webhook](0229-site-webhook/) | Sites PR 10: webhook event `site.check_complete` after each site check |
| [0230-text-diff](0230-text-diff/) | Sites PR 12: `include=text` on the capture diff compares page text word by word; dashboard Text Changes section; MCP `diff_captures` lists changed words |
| [0231-site-emails](0231-site-emails/) | Sites PR 11: sites part of the weekly digest; "Site check problems" email with its switch (migration 0024) |
| [0232-site-ownership](0232-site-ownership/) | Sites PR 13: site ownership by a file or a DNS TXT record, rechecks every 30 days (migration 0025) |
| [0233-ownership-spec](0233-ownership-spec/) | Sites PR 14: ownership in its own table, `wrlv_` token, states, reasons, DNS fallback, lenient 30-day checks; account deletion removes sites (migration 0026) |
| [0234-ownership-ui](0234-ownership-ui/) | Sites PR 15: Ownership section on the Settings page of a site; `ownership.unreachableSince` in the API |
| [0235-ownership-emails](0235-ownership-emails/) | Sites PR 16: emails for a missed 30-day ownership check and an ended verification (migration 0027) |
| [0236-first-run-cap](0236-first-run-cap/) | Sites PR 17: `maxCaptures` on `POST /v1/sites/{host}/check` for one check; Add a site no longer raises the cap per check (migration 0028) |
| [0237-site-changes](0237-site-changes/) | Sites PR 18: recent text changes across a site, API `GET /v1/sites/{host}/changes`, MCP `list_site_changes`, dashboard list |
| [0238-first-run-email](0238-first-run-email/) | Sites PR 19: one email when the first run of a site is done (migration 0029) |
| [0239-site-pages-csv](0239-site-pages-csv/) | Sites PR 20: Download pages (CSV) on the site page |
| [0240-text-hash-backfill](0240-text-hash-backfill/) | Sites PR 22: text hash backfill for old captures; `at.sameText` null before a comparison; verification links in the date answer |
| [0241-site-check-button](0241-site-check-button/) | Sites PR 21: "Set up this site" for hosts without settings, "Check the sitemap now" with its cap, queued line and refresh |
| [0243-site-check-race](0243-site-check-race/) | Sites PR 24: a check request that arrives while a check runs is kept, with its `maxCaptures` |
| [0242-sites-utc-dates](0242-sites-utc-dates/) | Sites PR 23: dates on the Sites pages and in Compare in UTC |
| [0244-compare-for-owners](0244-compare-for-owners/) | Sites PR 25: Compare links back to the page history, h1, text result first, Earlier and Later capture |
| [0245-sites-a11y](0245-sites-a11y/) | Sites PR 26: buttons, pressed filter, phone width, focus, link names and contrast in the Sites views |
| [0246-sites-next-steps](0246-sites-next-steps/) | Sites PR 27: Capture again / Capture now, Why? links, Set up link, ownership note and copy, empty states, URL paste in Find a page |
| [0247-sites-list-setup](0247-sites-list-setup/) | Sites PR 28: `GET /v1/sites` lists sites with settings first with kept current, attention and ownership; dashboard Your sites |
| [0248-sites-header-counts](0248-sites-header-counts/) | Sites PR 29: site header counts from the sitemap, no "next check" without one, Not captured (100+) |
| [0249-sites-polish](0249-sites-polish/) | Sites PR 30: P3 polish in the Sites views (links, change lines, wording, www hint, focusable text box, date max) |
| [0250-site-changes-ties](0250-site-changes-ties/) | Sites PR 31: `/changes` no longer skips a change that shares its time with the last one of a page |
| [0251-site-sitemap-preview](0251-site-sitemap-preview/) | Sites PR 32: `POST /v1/sites/{host}/sitemap` counts sitemap pages as a check reads them; Add a site quotes from it |
| [0252-hook-body-lines](0252-hook-body-lines/) | Sites PR 33: a plain-text hook body counts as addresses only when every line is a path or an http(s) URL; other text asks for a check |
| [0253-sites-announce-counts](0253-sites-announce-counts/) | Sites PR 34: the site page live region announces the header counts |
| [0254-sites-pointers](0254-sites-pointers/) | Sites PR 35: Captures points site owners to Sites, `check_site` start time matches the API, `sites.md` on sites without settings |
| [0255-site-not-in-sitemap](0255-site-not-in-sitemap/) | Sites PR 36: checks record pages on record that the sitemap does not list; the dashboard marks and filters them |
| [0256-not-in-sitemap-failed](0256-not-in-sitemap-failed/) | Sites PR 37: pages whose captures all failed count as not in the sitemap too |
| [0257-sites-tree-order](0257-sites-tree-order/) | Sites PR 38: the tree shows a folder of one page as that page and sorts numbers by value |
| [0258-add-site-rest-note](0258-add-site-rest-note/) | Sites PR 39: Add a site says the daily check captures the pages the first run leaves |
| [0259-history-bundle-hash](0259-history-bundle-hash/) | Sites PR 40: page history captures carry `bundleHash`; the CSV gets `url` and `bundle_hash` |
| [0260-history-at-time](0260-history-at-time/) | Sites PR 41: the page history question takes an optional time in UTC |
| [0261-add-site-other-hosts](0261-add-site-other-hosts/) | Sites PR 42: Add a site and the last check name other host names, the daily check and the left-out reason |
| [0262-compare-large-pages](0262-compare-large-pages/) | Sites PR 43: large HTML comparisons go line by line; Compare shows the text first and loads the HTML on its own |
| [0263-sites-rereview-small](0263-sites-rereview-small/) | Sites PR 44: home page label, honest status texts, wrapped headings at phone width |
| [0264-sites-counts-times](0264-sites-counts-times/) | Sites PR 46: header counts captured pages and pages outside the sitemap; UTC on the capture page and in the date answer |
| [0265-sites-error-answers](0265-sites-error-answers/) | Sites PR 47: error answers (HTTP 400 and above) are named in history, Recent changes, the date answer and the CSV |
| [0266-sites-failed-why](0266-sites-failed-why/) | Sites PR 48: a failed page's history says Capture again with the reason and Why?; Why? leads to the verification docs |
| [0267-sites-rereview-polish](0267-sites-rereview-polish/) | Sites PR 49: re-review polish (ended verification, 24-hour clock, single captures in place, colours, focus ring, quote) |
| [0268-sites-list-counts](0268-sites-list-counts/) | Sites PR 50: the Sites list and list_sites show captured pages and the sitemap count; Changed count; focus after older changes |
| [0269-sites-add-toggle](0269-sites-add-toggle/) | Sites PR 51: the Add a site toggle reads Close the form when open; gap under the intro |
| [0270-sites-live-test](0270-sites-live-test/) | Sites PR 52: live test fixes (refresh while capturing, daily check notice, set up when all captured, queued time, captures started, kept current after hook changes) |
| [0271-capture-http-upgrade](0271-capture-http-upgrade/) | An http page may move to https on the same host name during a capture |
| [0272-sites-http-label](0272-sites-http-label/) | An http page and its https twin are told apart in the tree, the history heading and list_site_pages |
| [0273-sites-add-existing](0273-sites-add-existing/) | Add a site says a site is set up already, how, and links to it |
| [0274-sites-live-polish](0274-sites-live-polish/) | Live test polish: settings errors, empty fields, verify links of failed captures, check_site urls [], sameText null, 413 title |
| [0275-sites-docs-rereview](0275-sites-docs-rereview/) | Second Sites docs review against the code after 1.7.0: 17 fixes |
| [0276-mcp-changes-status](0276-mcp-changes-status/) | MCP list_site_changes names the HTTP status of an error answer |
| [0277-sites-settings-first-save](0277-sites-settings-first-save/) | Settings of a new site gains its check button and stop section after the first save |
| [0278-sites-out-of-date-after-capture](0278-sites-out-of-date-after-capture/) | A page captured after the last check is not marked out of date |
| [0279-history-at-status](0279-history-at-status/) | The history answer for a date gives HTTP status; get_page_history names error answers |
| [0280-sites-add-www-hint](0280-sites-add-www-hint/) | Add a site offers the www name when the bare host has no readable sitemap |
| [0281-mcp-site-pages-summary](0281-mcp-site-pages-summary/) | MCP list_site_pages adds the sitemap counts; GET /v1/sites/{host} gives capturedPages |
| [0282-pages-csv-status](0282-pages-csv-status/) | The pages CSV has the latest capture's HTTP status |
| [0283-sites-unknown-site](0283-sites-unknown-site/) | The page of an unknown site offers Set up this site and hides what needs captures |
| [0284-operator-weekly-report](0284-operator-weekly-report/) | A weekly mail to the operator: signups, active users, captures and problems |
| [0285-eidas-per-capture](0285-eidas-per-capture/) | Qualified (eIDAS) timestamps can be chosen per capture, schedule and site |
| [0286-usage-qualified-timestamps](0286-usage-qualified-timestamps/) | Usage, the Billing page and MCP get_usage count qualified timestamps |
| [0289-verify-signed-time](0289-verify-signed-time/) | `@w-r-l/verify` takes the signing time from the signed manifest, refuses duplicate ZIP entries and mentions unlisted files |
| [0291-final-url](0291-final-url/) | A capture records where a redirect ended: render.finalUrl, signed into the bundle |
| [0287-run-engine](0287-run-engine/) | Runs of schedules wait in D1 and start their pages a few at a time |
| [0290-chrome-extension](0290-chrome-extension/) | Chrome extension: capture pages, links and whole windows of tabs, with sign-in instead of a pasted key |
| [0288-flexible-schedules](0288-flexible-schedules/) | Schedules up to every minute, lists of 10,000 URLs, any number, with the cost shown before saving |
| [0295-verify-file-records](0295-verify-file-records/) | `@w-r-l/verify` 0.7.0 checks file records, WRL's signature over the hashes of the user's own files |
| [0299-cases-api](0299-cases-api/) | Cases: named groups of captures with notes, over REST, and capturing into a case |
| [0300-cases-dashboard](0300-cases-dashboard/) | Cases in the dashboard: list, page with notes, and a case select when capturing |
| [0296-file-records-api](0296-file-records-api/) | `POST /v1/records` signs and timestamps the hashes of files the account has; the files never reach WRL |
| [0297-file-records-ui](0297-file-records-ui/) | "Chat exports" in the dashboard: the browser hashes the files, WRL signs, the user downloads one ZIP |
| [0298-file-records-docs](0298-file-records-docs/) | Docs page "Record a Chat Export", comparison pages, MCP tools `create_file_record` and `get_file_record` |
| [0301-cases-report](0301-cases-report/) | A signed and timestamped report of a case: a ZIP with a PDF, the record of the captures and the owner's notes |
| [0305-follow-page-moves](0305-follow-page-moves/) | A page that moves to another host by script or meta refresh is followed after a check; an error page is never signed as complete |
| [0302-cases-share](0302-cases-share/) | A link to a read-only page of a case, on the verify host, that the owner turns on and off |
| [0306-say-why-sites-refuse](0306-say-why-sites-refuse/) | A refusal is named as one, sites known to refuse are named before the capture, and the list shows error answers |
| [0292-crawl-api](0292-crawl-api/) | Crawls over the API: WRL follows the links of a website, with robots.txt, a page limit and the cost before the start |
| [0303-cases-export-mcp](0303-cases-export-mcp/) | Download of a case: its bundles in ZIP files of up to 500 MB, and four MCP tools for cases |
| [0310-change-notifications](0310-change-notifications/) | Which changes of a page are reported, per schedule, site and page, and the webhook event `capture.changed` |
| [0304-cases-guide](0304-cases-guide/) | `@w-r-l/verify` 0.8.0 checks case reports and their bundles; the guide and website texts for cases |
| [0293-crawl-dashboard](0293-crawl-dashboard/) | Crawls in the dashboard, an email when a crawl is done or has to wait, and the docs page "Crawl a Website" |
| [0307-login-wall-signal](0307-login-wall-signal/) | A capture says when the page asked for a login, open dialogs count as cover, and a declined banner that gives way to a paywall is no success |
| [0311-change-emails](0311-change-emails/) | Emails about page changes, off until turned on for a schedule, a site or a page, with the dashboard and an MCP tool |
| [0315-landing-december](0315-landing-december/) | One update of the landing page for everything new in December: a feature row for collecting evidence, corrected sentences, and a header that fits on a phone |
| [0294-crawl-manifest](0294-crawl-manifest/) | Each crawl ends with a signed list of its captures, with a page that checks it, a ZIP and the webhook event `crawl.complete` |
| [0308-blank-lower-screenshot](0308-blank-lower-screenshot/) | The window is as high as the page for the screenshot, and a page that hangs or is too heavy gives a partial capture instead of none |
| [0312-crawl-schedules-mcp](0312-crawl-schedules-mcp/) | A schedule can crawl a website: each run is compared with the run before, new and gone pages are in the emails, and the MCP server has four crawl tools |
| [0309-files-25-mb](0309-files-25-mb/) | Files up to 25 MB: the Worker holds a file once, a bundle is a list of parts streamed to R2, and the browser hands a file over in slices |
| [0314-consent-settings-dialog](0314-consent-settings-dialog/) | A cookie settings dialog whose buttons are in a bar of their own is saved, and one WRL can't save is closed again |
| [0316-email-sign-in-origin](0316-email-sign-in-origin/) | The button of an emailed sign-in link works: the page no longer hides its origin from the server that asks for it |
| [0317-find-captures](0317-find-captures/) | The Captures page finds a capture by a part of its address, by state and by day, and Back brings the same rows and place |
| [0318-since-last-visit](0318-since-last-visit/) | After a break the Captures page says what is new, a capture can be compared with every other one of its page, and a site counts versions as the history does |
| [0319-session-rate-limit](0319-session-rate-limit/) | Reading your own session no longer uses up the sign-in limit of the IP address, and the dashboard shows the sign-in form only when nobody is signed in |
| [0320-one-capture-time](0320-one-capture-time/) | A capture has one time in the dashboard, the CSV files, the emails and the API: when WRL made it, as on the verification page and the certificate |
| [0321-say-what-happens](0321-say-what-happens/) | The dashboard says what the daily check captures and misses, what the storage number counts, and shows a rewritten page in whole passages |
| [0322-case-warnings](0322-case-warnings/) | Lists say what is wrong with a complete capture, what its page is called and where it was captured from, and show addresses in their own letters |
| [0323-case-exhibits](0323-case-exhibits/) | PDF exhibits of a case or a capture: the screenshots on letter or A4 pages, with address, time and exhibit number, made in the user's browser |
| [0324-case-many](0324-case-many/) | Many captures at once: a case is filled from the captures list, a site, a crawl or a schedule, captured again as a whole, and saved as a list |
| [0325-paste-from-spreadsheet](0325-paste-from-spreadsheet/) | Rows pasted from Excel or Google Sheets keep their addresses, the other cells become notes, and a list says what sites show before it is sent |
| [0326-certificate-forms](0326-certificate-forms/) | Two certification forms, for the person who ordered the capture and for another qualified person, with WRL's description attached, and the manifest hash and the file's SHA-256 told apart |
| [0327-true-claims](0327-true-claims/) | Texts that weren't so: the terms at one address, what one has to take WRL's word for, what a bundle holds, where captures run, the SWGDE mapping, and how to check without WRL |
| [0328-find-your-page](0328-find-your-page/) | The landing page shows a real record and links guides by what somebody needs to prove; a page for people an online shop took money from, and a table of what WRL gets from each marketplace |
| [0329-blank-picture](0329-blank-picture/) | A popup no longer leaves the picture below it blank, a part that is blank anyway is named in the capture, and an answered cookie banner gets time to close |
| [0330-long-pages](0330-long-pages/) | A page longer than 8,000 px has up to four further screenshots, signed into the bundle and shown below the first |
| [0331-second-picture-popup](0331-second-picture-popup/) | WRL presses Escape at a popup over the page and keeps a second screenshot without it |
| [0332-own-files](0332-own-files/) | A web page the user saved is signed as a file record, and every failed capture leads there; "Chat exports" is "Your files" |
| [0333-files-in-cases](0333-files-in-cases/) | A case holds file records next to captures, marked everywhere as supplied by its owner and not seen by WRL |
| [0334-refused-sites](0334-refused-sites/) | The docs say what to do when a site refuses WRL, on a computer and on a phone, and what a file of your own shows |
| [0335-page-text](0335-page-text/) | The text of a captured page is an artifact, is in the signed bundle where ReplayWeb.page searches it, and a model reads it with `get_capture_text` |
| [0336-quote-check](0336-quote-check/) | A verification link with `?quote=` says whether the words are in the captured page and shows them, for people, programs and agents, and the docs have a page on citing web pages |
| [0337-mcp-for-agents](0337-mcp-for-agents/) | The MCP tools have titles, hints, structured answers and `wait_seconds`, refuse arguments they don't know, and a batch above the limit a minute goes on in the next minutes |
| [0338-search-text](0338-search-text/) | Captures are found by the words on their page, in the API, MCP, the dashboard and inside a case, with an FTS5 index in D1 that holds no copy of the text |
| [0339-reuse-capture](0339-reuse-capture/) | A capture call can return the capture of the last hour, so a retry or a second citation of a page doesn't make a new one |
| [0340-verify-timestamps](0340-verify-timestamps/) | The verifier finds a changed or forged timestamp, calls one qualified only when the authority on the EU Trusted List signed it, and says when nobody but WRL confirms a date |
| [0341-verify-page-timestamps](0341-verify-page-timestamps/) | The verification page names both timestamp authorities with their times, and the list of signing keys can say that others may have a key |
| [0342-headers-of-the-page](0342-headers-of-the-page/) | The response headers are the ones the browser got with the page, from one request instead of two, and older ones are not compared with them |
| [0343-server-identity](0343-server-identity/) | A capture says which server answered: IP address, certificate, protocol, redirects and the browser's version, from the page load itself |
| [0344-verify-page-limits](0344-verify-page-limits/) | The verification page says first since when a record is unchanged and what it can't show, and compares a file somebody was given |
| [0345-long-address-filter](0345-long-address-filter/) | The `url` filter of the captures list works for addresses of 50 characters and more, and for `%` and `_` |
| [0346-header-and-focus](0346-header-and-focus/) | The dashboard's header fits on a phone with a long email address, the focus is never behind it, long IDs wrap, and borders and small texts have enough contrast |
| [0347-said-once](0347-said-once/) | The dashboard says each piece of news once, keeps the keyboard focus after an action, names captures, buttons and email sections, and a wrong verification link opens a page |
| [0348-read-the-page](0348-read-the-page/) | The capture page and the verification page have the title and the text of the captured page, for everybody who can't make out the screenshot |
| [0349-accessibility-page](0349-accessibility-page/) | A docs page says what works without a mouse or without seeing the screen, what doesn't yet, and how it was tested |
| [0350-same-window](0350-same-window/) | A capture is compared with the last one in a window of the same size, versions are counted per size, and a refusal or a login form is no version |
| [0351-publish-hook-paths](0351-publish-hook-paths/) | A line the publish hook can't read is listed under `rejected` and the other pages are captured; 202 only when something was started |
| [0352-crawl-pace](0352-crawl-pace/) | Free slots go to the account and the crawl with the fewest captures in progress, then to the one that has waited longest; the time left comes from the pace so far |
| [0353-more-sites](0353-more-sites/) | 100 sites with a payment method, the home page and short addresses first, pages with one date in the sitemap once a month, any text as a name, no forms for a key that can only read |
| [0354-shops](0354-shops/) | A guide for Shopify, a WooCommerce product captured when its price changes and not with each sale, and an empty address in a hook call is not the home page |
| [0355-delete-a-capture](0355-delete-a-capture/) | An owner deletes a single capture, with a question before it. The ID, the times and the hashes stay, and a link to it answers "deleted by its owner" with HTTP 410 |
| [0356-leave-wrl](0356-leave-wrl/) | An owner deletes the account in Settings, can take it back for 30 days, and downloads everything: lists as CSV and JSON, and all signed files in ZIP files |
| [0357-data-facts](0357-data-facts/) | The whitepaper, the DPA, the subprocessor list and the privacy policy say the same about where data is stored and who is responsible for it, and the export recipe on the retention page works |
| [0360-every-difference](0360-every-difference/) | A change report shows up to three places that differ, those with a price first, and says how many more there are; the word comparison has a limit that works on Workers |
| [0361-false-alarms](0361-false-alarms/) | A change in the notice of a consent tool such as OneTrust is no change of the page; the text hash stays, and hidden text still counts |
| [0362-monday-email](0362-monday-email/) | Change emails can come once a week, on Monday, also when nothing changed; the weekly and the daily email name the pages that could not be compared, with the reason |
| [0364-cancelled-plan](0364-cancelled-plan/) | Cancelling the paid plan leads back to the free one and a new checkout works; only an unpaid bill blocks, until it is paid. The Billing page and the API say when the plan ends |
| [0365-monthly-limit](0365-monthly-limit/) | An account can set the most a month may cost. WRL then stops as it does at the free limit, warns at 80%, and doesn't save schedules that cost more |
| [0366-billing-docs](0366-billing-docs/) | A docs page about bills, failed payments and cancelling, a refund policy that knows about the subscription, X-Quota-Used for everybody, and the price in the question before qualified timestamps go on |
| [0370-cite](0370-cite/) | A citation to copy on the verification page and the capture page, with BibTeX and RIS; the bundle of a new capture and the CSV files have the title of the page |
| [0371-failed-says-why](0371-failed-says-why/) | A failed capture says in plain words what happened, with the size of a page over 50 MB; a crash is no longer "could not be completed", and MCP says what to do next |
| [0372-large-page-comparison](0372-large-page-comparison/) | The text of two pages is compared whatever the size of their HTML, and what WRL did not compare says so in the dashboard, the API and MCP |
| [0373-inner-scroll](0373-inner-scroll/) | A page that scrolls inside a box gets a window high enough to show all of the box, and what is still hidden is on the record |
| [0374-how-it-fits](0374-how-it-fits/) | Page history after a deletion, change reports for a screenshot with a blank part, the verifier's note, the certificate without headers and a watched case follow the same rules as the rest of the queue |
| [0375-crashed-screenshot](0375-crashed-screenshot/) | A page that crashes the browser at the screenshot is loaded again in the same attempt with a quarter of the pixels, then in pieces of 4,000 px, and the capture says so; no further screenshots that show nothing |
| [0376-bill-counts](0376-bill-counts/) | The bill has every capture and every qualified timestamp of its month: Stripe's meters add up instead of counting reports, the checkout has a price for timestamps, and the last hour of a month is on the right bill |
| [0377-bills-email](0377-bills-email/) | Amounts under EUR 5 move to the next bill, and every day an email lists the drafts the operator has to send, each with Stripe's count against WRL's |
| [0378-vat-id](0378-vat-id/) | A company gives its name, address and VAT ID at checkout and they are on its bills, each bill has the note of a small business, and the daily email names the bills that need the tax adviser or the seller's tax number |
| [0379-hidden-text](0379-hidden-text/) | WRL notes what a page hides when it captures it. A change report says when only hidden text changed, and a setting leaves such text out |
| [0380-not-found-page](0380-not-found-page/) | An unknown address on the landing site or in the docs gets a page with links instead of an empty answer |
| [0381-court-forms](0381-court-forms/) | The two PDF forms for US federal courts print only what is true for the capture and what the signer can know. One is a declaration, the other a certification for Rules 902(13) and 902(14) |
| [0382-court-claims](0382-court-claims/) | The website, the docs and the texts for machines name the two court forms and say what a capture shows, and no more. A deleted eIDAS article and a number without a source are gone |
