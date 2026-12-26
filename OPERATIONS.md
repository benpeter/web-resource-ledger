# WRL Operations

## Environments

| Environment | URL | Worker Name |
|-------------|-----|-------------|
| Production  | `https://api.webresourceledger.com` | `wrl` |
| Staging     | `https://staging.webresourceledger.com` | `wrl-staging` |

For D1 schema, binding names, KV/R2 key patterns, and API route map, see [`docs/INTERNALS.md`](docs/INTERNALS.md).

---

## Monitoring

**Health check:**
```bash
curl https://api.webresourceledger.com/health
```
The response includes a `build` object with `commit`, `version`, `env`, and `deployedAt` — use `.build.commit` to confirm which code is live.

**Coralogix:** Filter by `applicationName:wrl` (production) or `applicationName:wrl-staging`.

**Alert rules:** See [docs/operations/alerts.md](docs/operations/alerts.md) for alert definitions, thresholds, and provisioning.

**Audit log schema:** See [docs/audit-log-schema.md](docs/audit-log-schema.md) for event names, fields, and Coralogix queries.

**Weekly operator report:** every Monday at 09:00 UTC the Worker mails `OPERATOR_REPORT_EMAIL` (production: bp@ben-peter.com, from `src/operator-report.js`, through Resend) what the last seven days looked like, with the week before in brackets:
- New signups, how many of them have a capture and how many more than 5, one line each.
- Active users: tenants with at least one capture in the week. Logins are not counted, because sessions are purged when they expire.
- Captures: total, complete, failed, pending, on demand and scheduled.
- Problems: the five most frequent failure reasons of the week, tenants whose billing is not `active`, quarantined captures, sites whose sitemap or ownership check keeps failing, and schedules whose last capture failed.

The founder's tenant and `default` (`ANALYTICS_EXCLUDE_TENANTS`) are left out of every number. If the report can't be built, a short "WRL weekly report failed" mail comes instead; if Resend refuses it, Coralogix has `email.operator_report_error` with a `reason`. A Monday without any mail means the cron or Resend is down. Staging sends nothing, because it has no `OPERATOR_REPORT_EMAIL`.

**Daily email about bills:** every day at 06:00 UTC the Worker (`src/bills.js`) goes through the draft invoices in Stripe and mails `OPERATOR_REPORT_EMAIL` which ones wait to be sent, also when there are none. See [Send the Bills](#send-the-bills). A day without this email means that the cron, Stripe or Resend is down. Look for `billing.bills_error` in Coralogix; its `reason` is `build_failed` or `send_failed`.

**GitHub Actions:**
- Production: https://github.com/benpeter/web-resource-ledger/actions/workflows/deploy-production.yml
- Staging: https://github.com/benpeter/web-resource-ledger/actions/workflows/deploy-staging.yml

---

## Deploy to Staging

Every push to `main` automatically runs three jobs in sequence in `deploy-staging.yml`: test, deploy, and smoke. All three must pass.

After a successful staging deploy, the production pipeline triggers automatically via `workflow_run`. See [Deploy to Production](#deploy-to-production).

The smoke job makes one capture on staging as tenant `smoke-test` (the key in `WRL_STAGING_CAPTURE_API_KEY`). The weekly autoconsent update's battery uses the same key and makes 42 captures per run. The tenant has an override of 2000 captures a month; on the free default of 200 it ran out on 2026-11-15, the smoke job failed with 429 and production was skipped for two merges. A failed "Deploy to Staging" or "Deploy to Production" on main now sends an email to bp@ben-peter.com (`.github/workflows/deploy-failure-email.yml`, through Resend with the staging key in the `RESEND_DEPLOY_ALERT_KEY` secret; a manual run of that workflow sends a test email). Still look at `gh run list --branch main --limit 4` after a merge, not only at `/health`. When the smoke job fails with "returned 429" and a quota message, raise the tenant's limit and re-run the failed job:

```bash
curl -X PUT https://staging.webresourceledger.com/v1/admin/tenants/smoke-test/config \
  -H "Authorization: Bearer $WRL_STAGING_ADMIN_KEY" -H "Content-Type: application/json" \
  -d '{"quotas": {"capturesPerMonth": 2000}}'
gh run rerun <run-id> --failed
```

The `PUT` replaces the tenant's whole configuration, so send every override it should keep.

Staging deploys run one at a time (`concurrency: deploy-staging`), and so do production deploys (`concurrency: deploy-production`). A push that lands while a deploy is running waits for it; if several pushes wait, only the newest runs and the others show as cancelled.

**Manual trigger (GitHub UI):**
1. Go to Actions > Deploy to Staging > Run workflow
2. Select the branch (no other inputs -- always deploys HEAD of the selected branch)
3. Click Run workflow

This deploys HEAD of the selected branch to staging and, on completion, also triggers the production pipeline.

**Manual trigger (CLI):**
```bash
wrangler deploy --env staging
```

This deploys directly to staging only. It does NOT trigger the production pipeline.

---

## Deploy to Production

The production pipeline triggers automatically after `deploy-staging.yml` completes successfully -- NOT on push to `main`. The pipeline runs two jobs:
1. `deploy` -- deploys to production (requires environment approval if configured)
2. `smoke` -- verifies production health (read-only, skips capture round-trip)

The `staging-smoke` job is skipped for automatic triggers because staging already passed its own smoke test as part of `deploy-staging.yml`.

**Manual trigger (rollback):**
1. Go to Actions > Deploy to Production > Run workflow
2. Leave "Git ref" blank to deploy HEAD
3. Click Run workflow

---

## Database Migrations

Deploys don't apply D1 migrations: the deploy API token has no D1 permissions. A pull request that adds a file to `migrations/` needs it applied to both databases **before it merges**, with a token that has D1 edit rights:

```bash
wrangler d1 migrations list DB --remote                 # production: shows what is pending
wrangler d1 migrations apply DB --remote
wrangler d1 migrations apply DB --remote --env staging
```

Applying first is safe as long as the migration keeps the running code working: add columns and tables, and don't rename or drop what the current code reads. A migration that can't meet that needs its own plan (add first, deploy, drop in a later migration).

If a migration is forgotten and the new code reads it on the capture path, the staging smoke test catches it: the capture round-trip answers 500 and the production deploy doesn't start (this happened with migration 0019). The smoke test doesn't exercise other routes. Apply the migration, then rerun the failed staging job (Actions > the failed run > Re-run failed jobs, or `gh run rerun <run-id> --failed`); production deploys when it passes.

---

## Releases

`package.json` `version` is the API version: CI deploys it as `WRL-API-Version` on every response and as `build.version` in `/health`, and `scripts/check-version-sync.sh` requires `openapi.yaml` `info.version` and the `server.json` `version` to match. Bump it by SemVer: minor for added endpoints, fields or tools, major for breaking changes.

1. On a branch: `npm version X.Y.Z --no-git-tag-version`, set `info.version` in `openapi.yaml` and `version` in `server.json`, and in CHANGELOG.md add `## [X.Y.Z] - <date>` under `## [Unreleased]` plus the compare links at the bottom.
2. Merge the PR and wait for the production deploy (`/health` shows the new `build.version`).
3. Tag the merge commit and publish the release with the CHANGELOG section as notes:

```bash
git tag -a vX.Y.Z <merge-sha> -m "vX.Y.Z" && git push origin vX.Y.Z
gh release create vX.Y.Z --title vX.Y.Z --notes-file <changelog-section.md>
```

Publishing the release runs `.github/workflows/publish-mcp-registry.yml`, which publishes `server.json` to the [MCP Registry](https://registry.modelcontextprotocol.io/v0/servers?search=io.github.benpeter/web-resource-ledger) through GitHub OIDC (no secret). It stops if the tag doesn't match `server.json` and skips a version that is already listed; it can also be run by hand from the Actions tab.

The `v*` tag itself triggers nothing; `verify/v*` tags publish `@w-r-l/verify` (see `packages/verify/`).

---

## Send the Bills

Stripe makes a draft invoice for each paid account on the 1st at midnight UTC. WRL holds it (`auto_advance: false`), so nobody is charged until you send it. The email of the day (see [Monitoring](#monitoring)) lists the drafts that wait, oldest first.

To send one:

1. Open its link. The email says how many captures and qualified timestamps should be on it. The draft can show fewer, because Stripe adds the last hour of the month when it finalizes the bill.
2. Click the menu with the three dots (⋯) and choose **Turn on automatic collection**.
3. Stripe finalizes the bill, gives it its number and charges the card, in a test within ten minutes. WRL emails the customer. If the card fails, Stripe tries again on the days set in its billing settings, and the customer has 7 days until captures stop.

What the email can say about a bill:

| Line | What to do |
|---|---|
| "Stripe counted 20 captures, WRL 230." | Don't send it. Stripe's meters and WRL's `usage_counters` have to agree. Look for `meter.report_fail` in Coralogix for that account. The hourly job reports what is missing for the last month by itself, and the line is gone the next day |
| "The plan has ended, so there is no next bill." | The last bill of a customer who cancelled. It can be under EUR 5. Send it like the others. To let it go, finalize it without charging, then ⋯, **Change invoice status**, **Void** |
| "The customer gave a VAT ID from another EU country" | WRL's note about the small business exemption (`INVOICE_FOOTER` in `wrangler.toml`) is for sales in Germany. A company in another EU country owes the VAT itself: its bill says "Steuerschuldnerschaft des Leistungsempfängers" and has the VAT IDs of both sides (§ 3a Abs. 2, § 14a Abs. 1 UStG). Ask the tax adviser, then change the footer and your tax ID on the draft |
| "Over EUR 250.00 a bill needs your tax number" | Up to that amount a bill can go without it (§ 33 UStDV). Add the number in Stripe's [invoice settings](https://dashboard.stripe.com/settings/billing/invoices/general) under **Invoice tax information** and make it a default (⋯, **Add to defaults**). Stripe then puts it on each bill it finalizes, and the line is gone the next day |
| "Stripe refused a step" | WRL tries again the next day. Until then the amount can be on two bills or on none |

If you don't send a bill, nobody pays it, and nothing else happens: the account keeps working, and the email lists the bill again the next day.

Bills under EUR 5 don't need you. The amount moves to the next bill, and the old one is closed at EUR 0.00. So are bills of accounts that stayed within the free captures.

---

## Account Deletion

Owners delete their account in Settings: from then on it stops capturing but stays readable, for 30 days they can keep it, and then the hourly job removes everything (`purgeDueAccounts` in `src/account-deletion.js`), as the [data-retention page](https://docs.webresourceledger.com/security/data-retention/) promises. The operator only acts for someone who can't sign in and writes to hello@webresourceledger.com. Confirm within 2 business days. Find the tenant id from the GitHub username or sign-in email (`GET /v1/admin/tenants`, or `github_users` / `email_users` in D1), and make sure that the request comes from that account's owner.

```bash
source ~/.wrl-keys   # WRL_PROD_ADMIN_KEY
API=https://api.webresourceledger.com
T=gh-424242

# Day 0: request. Captures answer 403, schedules are skipped, data stays readable.
curl -s -X POST "$API/v1/admin/tenants/$T/deletion" -H "Authorization: Bearer $WRL_PROD_ADMIN_KEY"
# -> { deletionRequestedAt, purgeAfter }: reply to the customer with the purgeAfter date.

# Cancel, if the customer changes their mind before purgeAfter
curl -s -X DELETE "$API/v1/admin/tenants/$T/deletion" -H "Authorization: Bearer $WRL_PROD_ADMIN_KEY"
```

From `purgeAfter` on, the job at the next full hour deletes the captures with their files, the customer at Stripe (which ends the subscription), the rows, and the cached verification responses, and emails the owner. It takes up to 1,000 captures an hour, so a big account takes several runs. A step that fails is tried again an hour later. In Coralogix, subsystem `account`:

| Event | Meaning |
|---|---|
| `account.deletion_requested`, `account.kept` | The owner asked for it, or took it back |
| `account.purge_step` | Captures deleted, more are left for the next hour |
| `account.purged` | The account is gone |
| `account.purge_fail` | A step failed. An error from Stripe that comes back every hour needs a look: the account's row, its keys and sessions stay until it works |
| `account.cache_purge_fail`, `account.cache_purge_skip` | Verification responses stay in Cloudflare's per-location cache, at most 24 hours after they were cached. `skip` means that `CLOUDFLARE_CACHE_PURGE_TOKEN` (a token with only Zone > Cache Purge on the `webresourceledger.com` zone) or the zone ID is missing |
| `account.email_fail` | The owner got no email about the date, or about the end |

`DELETE $API/v1/admin/tenants/$T?confirm=$T` does the same at once, for a day when the job can't wait. It is refused (409) before `purgeAfter`; repeat it while `remaining` is above 0. Pending deletions show as `deletionRequestedAt` in `GET /v1/admin/tenants/{tenantId}`. Coralogix logs expire on their own and hold no raw personal data.

### Deleting a tenant's captures

To remove a tenant's captures and keep the account (its keys, schedules and settings), delete them in calls of up to 100, oldest first, until `remaining` is 0. Each capture goes with its R2 objects and threat checks; a WACZ object that another capture still uses stays. Used on 2026-11-25 for the founder tenant's 609 captures (608 of them from its apache.org schedule): seven calls, 2,233 R2 objects.

```bash
source ~/.wrl-keys   # WRL_PROD_ADMIN_KEY
API=https://api.webresourceledger.com
T=gh-398734
curl -s -X DELETE "$API/v1/admin/tenants/$T/captures?confirm=$T" -H "Authorization: Bearer $WRL_PROD_ADMIN_KEY"
# -> { tenantId, deleted: { captures, r2Objects }, remaining }; repeat while remaining > 0
```

Their verification responses stay in the edge cache for up to 24 hours unless purged as above.

### Releasing a quarantine

The nightly re-scan quarantines every capture of a URL that Google Web Risk lists, and the capture is deleted 90 days later. When a tenant disputes it or the URL turns out clean, release the capture, or with `scope=url` every quarantined capture of that URL, across tenants. Check the URL first, for example in [Google's Safe Browsing site status](https://transparencyreport.google.com/safe-browsing/search).

```bash
source ~/.wrl-keys   # WRL_PROD_ADMIN_KEY
API=https://api.webresourceledger.com
curl -s -X DELETE "$API/v1/admin/captures/$CAPTURE_ID/quarantine" -H "Authorization: Bearer $WRL_PROD_ADMIN_KEY"
curl -s -X DELETE "$API/v1/admin/captures/$CAPTURE_ID/quarantine?scope=url" -H "Authorization: Bearer $WRL_PROD_ADMIN_KEY"
# -> { url, released: [{ captureId, tenantId }] }; 409 if the capture is not quarantined
```

Each released capture gets a `threat_checks` row with verdict `safe` and source `operator`, and the re-scan leaves it alone from then on, even while Web Risk still lists the URL. New captures of the URL are checked as usual. No webhook fires; tell the tenant by email. Logged as `admin.quarantine_released`.

### Turning off the link of a shared case

After an abuse report about `https://verify.webresourceledger.com/v1/shared-cases/wrlc_...`. The page
closes at once, the captures stay public under their own links. The owner can turn on a new link, so
talk to them too.

```bash
unset CLOUDFLARE_API_TOKEN && npx wrangler d1 execute wrl-metadata --remote \
  --command "UPDATE cases SET share_token = NULL, shared_at = NULL, share_notes = 0 WHERE share_token = '<TOKEN>' RETURNING id, tenant_id"
```

The token is in no log, so you need the link from the report. The answer names the case and the account.

### Stopping runs of schedules and crawls

If captures of schedules or crawls cause trouble, on someone's site or in WRL, set the variable `CRAWLS_PAUSED` to `"1"` in `wrangler.toml` under `[vars]` and deploy, or add it in the Cloudflare dashboard (Workers, `wrl`, Settings, Variables). From the next minute on no page of a run or crawl starts, and no robots.txt or sitemap is read for a crawl. Captures in progress finish, captures that a person starts are not affected, and the runs keep their state. Remove the variable to go on. The next deploy resets a variable that was set in the dashboard.

To stop one schedule, pause or delete it: its pages that haven't started are left out. To stop one crawl, its owner calls `POST /v1/crawls/{id}/cancel`.

### Staging retention

Staging sets `CAPTURE_RETENTION_DAYS = "30"`: on the hour, the per-minute cron deletes up to 100 captures created more than 30 days ago, with their R2 objects (`retention.expired_purged` in Coralogix). A staging capture used as a battery baseline is gone after 30 days, so keep the battery's JSON results (they hold the numbers) rather than relying on the capture. Production leaves the variable unset.

---

## Rollback

### Decision tree

- **Deploy job failed** -- nothing reached production; fix the code and push
- **Smoke job failed after deploy** -- production is broken; roll back immediately
- **Something looks wrong after a green run** -- roll back and investigate

### Option A: Rollback via workflow_dispatch (preferred)

1. Find the last known-good commit SHA:
   ```bash
   git log --oneline
   ```
2. Go to Actions > Deploy to Production > Run workflow
3. Paste the SHA into the "Git ref" field
4. Click Run workflow -- the pipeline runs `staging-smoke` (tests whatever is currently on staging, not the rollback SHA), deploys the old SHA to production, then runs production smoke

**Warning:** This path bypasses the staging-first guarantee -- it deploys directly to production without first deploying to staging.

**Warning:** Secrets are NOT rolled back with code. If secrets changed after the good commit,
re-set the old values manually with `wrangler secret put`.

**Warning:** The rollback is temporary. The next push to `main` triggers the full staging->production chain and re-deploys whatever is on `main` at that point. To make the rollback permanent, merge a revert commit to `main` first:
```bash
git revert <bad-commit-sha>
git push origin main
```

**After a rollback to a commit from before phase 0338** (search for words on the page), and once a newer version is live again, delete the KV key `backfill:search-text`. The old version makes captures without the words for the search. The backfill has said `done` in that key and would never look at them, so nobody would find these captures by words on their page:
```bash
wrangler kv key delete "backfill:search-text" --binding KV --preview false --remote                # production
wrangler kv key delete "backfill:search-text" --binding KV --preview false --remote --env staging  # staging
```
The cron then goes through all captures again, 20 a minute. Captures that are in the search already stay as they are.

### Option B: Emergency wrangler CLI (bypasses CD)

Use when GitHub Actions is unavailable or you need to skip approval gates.

```bash
# Deploy a specific commit directly
git checkout <known-good-sha>
wrangler deploy

# Or roll back to a previously uploaded version (lists recent versions)
wrangler versions list
wrangler rollback
```

This bypasses environment protection rules and smoke tests. Verify manually after:
```bash
curl -s https://api.webresourceledger.com/health | jq .build.commit
```

---

## Manual Deploy (Emergency Bypass)

If CD is broken and you need to ship without the pipeline:

```bash
npm ci
wrangler secret put CAPTURE_API_KEY   # legacy -- omit if using per-tenant keys
wrangler secret put ADMIN_KEY
wrangler secret put SIGNING_KEY
wrangler secret put CORALOGIX_SEND_KEY
wrangler secret put IP_HASH_SEED
wrangler deploy
```

Run smoke test manually after:
```bash
SMOKE_URL=https://api.webresourceledger.com SMOKE_API_KEY=<key> SMOKE_SKIP_CAPTURE=1 ./scripts/smoke-test.sh
```

---

## Secret Surfaces

WRL uses three distinct secret surfaces for different purposes. Knowing which surface a secret lives on determines how to set it and when.

| Surface | Set via | Used by | Persists across deploys? |
|---------|---------|---------|--------------------------|
| Worker runtime | `wrangler secret put` | Worker code at execution time | Yes -- one-time setup, survives all deploys |
| GitHub environment | Repo Settings > Environments | CD workflows (deploy auth, smoke tests) | Yes -- until manually changed |
| Local dev (`.dev.vars`) | Manual file edit | `wrangler dev` | N/A -- never deployed |

> **The CD pipeline deploys code only.** Worker runtime secrets (`CAPTURE_API_KEY`, `SIGNING_KEY`, etc.) must be set once via `wrangler secret put` and persist across all subsequent deploys. You do not need to re-set secrets after each deploy.

Worker runtime secrets:

| Secret | Purpose | Required? |
|--------|---------|-----------|
| `CAPTURE_API_KEY` | Legacy static bearer token (fallback when KV key not found) | No -- legacy; remove after tenant key migration |
| `SIGNING_KEY` | Ed25519 private key for WACZ bundle signing | No -- WACZ bundles are skipped without it |
| `IP_HASH_SEED` | HMAC seed for IP address hashing in logs | Recommended |
| `CORALOGIX_SEND_KEY` | Structured log ingestion to Coralogix | Required for production observability |
| `ADMIN_KEY` | Admin API bearer token for key management endpoints | Required for per-tenant key management |
| `GITHUB_CLIENT_SECRET` | GitHub OAuth App client secret | Required for GitHub sign-in |
| `SESSION_SECRET` | HMAC key for session cookies and the tokens in email links (confirmation, unsubscribe) | Required for sign-in, the web UI and email links |
| `STRIPE_SECRET_KEY` | Stripe API calls (checkout, billing portal, metered usage) | Required for paid plans |
| `STRIPE_WEBHOOK_SECRET` | Verifies the signature of Stripe webhook events | Required for paid plans |
| `RESEND_WEBHOOK_SECRET` | Verifies the signature of Resend's bounce and complaint events (`POST /v1/resend/webhook`); create the webhook in the Resend dashboard for `email.bounced` and `email.complained` | Optional; without it the route answers 400 and bounces change nothing |
| `RESEND_API_KEY` | Transactional email: sign-in links and notifications | Required for email sign-in (503 without it) and notifications |
| `GOOGLE_WEB_RISK_API_KEY` | URL threat screening before capture and in the nightly re-scan | No -- captures report `threatCheck: unavailable` without it |
| `CLOUDFLARE_CACHE_PURGE_TOKEN` | API token with Zone > Cache Purge for `POST /v1/admin/cache/purge` | No -- the purge route answers 503 without it; cached verification responses then expire on their own within 24 hours |
| `QUALIFIED_TSA_AUTH` | Base64 `user:pass` for a qualified TSA that needs HTTP Basic auth | No -- Sectigo's qualified endpoint needs none |
| `PIRSCH_ACCESS_KEY` | Pirsch server-side events (sign-ups, captures, schedules, billing) | No -- no events are sent without it; staging has none |

The same list, with the Worker variables, is in [docs/INTERNALS.md](docs/INTERNALS.md#secrets-and-variables); `test/env-sync.test.js` fails when the two lists differ or when `src/` reads a name INTERNALS doesn't document. See README steps 4-8b for secret generation commands and initial setup.

---

## Multi-Tenant Key Migration

This section covers migrating from the legacy static `CAPTURE_API_KEY` to per-tenant KV-based API keys. The migration is zero-downtime: the fallback path means existing keys continue working throughout.

### Phase 1: Deploy the new code (nothing breaks)

The new auth logic uses dual-mode fallback: it tries KV lookup first, and falls back to the legacy `CAPTURE_API_KEY` on a KV miss. Existing callers using `CAPTURE_API_KEY` continue working without change.

**Action:** Merge the PR, let CD deploy.

**Verify the deploy:**
```bash
curl https://api.webresourceledger.com/health
```

**Rollback:** Revert the PR and redeploy.

### Phase 2: Set up the admin API

**Start with staging first:**

```bash
# Set admin key on staging
wrangler secret put ADMIN_KEY --env staging
# Enter a strong random value (e.g., openssl rand -hex 32)
```

**Create the first tenant key on staging:**
```bash
curl -X POST https://staging.webresourceledger.com/v1/admin/keys \
  -H "Authorization: Bearer $ADMIN_KEY" \
  -H "Content-Type: application/json" \
  -d '{"tenantId": "default", "scopes": ["capture"], "name": "default-key"}' | jq .
```

Save the returned key:
```bash
curl ... | jq -r .key > /tmp/wrl-key-default.txt
```

**Verify the new key works on staging:**
```bash
curl -X POST https://staging.webresourceledger.com/v1/captures \
  -H "Authorization: Bearer $(cat /tmp/wrl-key-default.txt)" \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com"}'

curl https://staging.webresourceledger.com/v1/captures \
  -H "Authorization: Bearer $(cat /tmp/wrl-key-default.txt)" | jq .
```

**List keys to confirm:**
```bash
curl https://staging.webresourceledger.com/v1/admin/keys \
  -H "Authorization: Bearer $ADMIN_KEY" | jq .
```

**Then repeat on production:**
```bash
wrangler secret put ADMIN_KEY
# Enter the same or a different strong random value for production

curl -X POST https://api.webresourceledger.com/v1/admin/keys \
  -H "Authorization: Bearer $ADMIN_KEY" \
  -H "Content-Type: application/json" \
  -d '{"tenantId": "default", "scopes": ["capture"], "name": "default-key"}' | jq .
```

> **Note on key propagation:** Newly created keys are usable immediately. Revoked keys may remain valid for up to 60 seconds due to distributed edge caching.

### Phase 3: Retire the legacy key

Before removing `CAPTURE_API_KEY`, confirm no callers are still using it. In Coralogix:

```
applicationName:wrl AND event:"security.legacy_auth_used"
```

Wait until this query returns zero events for 7+ days. Then remove the secret:

```bash
# Wrangler does not support deleting secrets directly -- set to a random value to invalidate it
wrangler secret put CAPTURE_API_KEY
# Enter a random string that no caller has

# Or remove from GitHub environment secrets if also set there
```

**Rollback:** Re-set `CAPTURE_API_KEY` to the original value via `wrangler secret put`.

### Cloudflare API Token Permissions

Required permissions when creating the Cloudflare API token:

- Account > Workers Scripts > Edit
- Account > Workers KV Storage > Edit
- Account > Workers R2 Storage > Edit
- Account > Account Settings > Read
- User > Memberships > Read

Scope the token to the specific account that owns the WRL Workers. Do not use the broad "Edit Cloudflare Workers" template -- it grants more access than needed.

---

## GitHub Environment Setup

### `production` environment

**Secrets:**

| Name | Description |
|------|-------------|
| `CLOUDFLARE_API_TOKEN` | Cloudflare API token -- see [permissions above](#cloudflare-api-token-permissions) |
| `WRL_PROD_CAPTURE_API_KEY` | See [README step 4](README.md#4-configure-capture-api-key) -- legacy fallback; remove after tenant key migration |
| `WRL_PROD_SIGNING_KEY` | See [README step 5](README.md#5-configure-signing-key) |
| `WRL_PROD_IP_HASH_SEED` | See [README step 6](README.md#6-configure-ip-hash-seed-recommended) |
| `WRL_PROD_CORALOGIX_SEND_KEY` | See [README step 7](README.md#7-configure-coralogix-log-ingestion-required-for-production-observability) |
| `WRL_PROD_ADMIN_KEY` | See [README step 8a](#8a-configure-admin-key) -- required for per-tenant key management |

**Variables:**

| Name | Value |
|------|-------|
| `WRL_PROD_BASE_URL` | `https://api.webresourceledger.com` |

**Protection rules:** Add required reviewer to gate production deploys.

See README steps 4-7 for generation commands. Worker secrets must be set separately via `wrangler secret put` -- the CD pipeline deploys code only.

The `production` GitHub environment maps to the top-level wrangler.toml config (`wrangler deploy`). The `staging` environment maps to `[env.staging]` (`wrangler deploy --env staging`).

### `staging` environment

**Secrets:**

| Name | Description |
|------|-------------|
| `CLOUDFLARE_API_TOKEN` | Cloudflare API token -- see [permissions above](#cloudflare-api-token-permissions) |
| `WRL_STAGING_CAPTURE_API_KEY` | See [README step 4](README.md#4-configure-capture-api-key) -- legacy fallback; remove after tenant key migration |
| `WRL_STAGING_SIGNING_KEY` | See [README step 5](README.md#5-configure-signing-key) |
| `WRL_STAGING_IP_HASH_SEED` | See [README step 6](README.md#6-configure-ip-hash-seed-recommended) |
| `WRL_STAGING_CORALOGIX_SEND_KEY` | See [README step 7](README.md#7-configure-coralogix-log-ingestion-required-for-production-observability) |
| `WRL_STAGING_ADMIN_KEY` | See [README step 8a](#8a-configure-admin-key) -- required for per-tenant key management |

**Variables:**

| Name | Value |
|------|-------|
| `WRL_STAGING_BASE_URL` | `https://staging.webresourceledger.com` |

**Protection rules:** Do NOT add required reviewer -- staging must deploy without approval. The production pipeline triggers automatically after staging completes (`workflow_run`). Adding a reviewer gate to staging blocks the entire deploy chain.

See README steps 4-7 for generation commands. Worker secrets must be set separately via `wrangler secret put` -- the CD pipeline deploys code only.
