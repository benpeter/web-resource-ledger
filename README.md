# Web Resource Ledger (WRL)

[![CI](https://github.com/benpeter/web-resource-ledger/actions/workflows/ci.yml/badge.svg)](https://github.com/benpeter/web-resource-ledger/actions/workflows/ci.yml) [![License: PolyForm Shield 1.0.0](https://img.shields.io/badge/License-PolyForm%20Shield%201.0.0-blue.svg)](LICENSE) [![98% Vibe Coded](https://img.shields.io/badge/98%25-Vibe_Coded-ff69b4?style=flat&logo=claude&logoColor=white)](https://github.com/ai-ecoverse/vibe-coded-badge-action) [![Web Resource Ledger MCP connector](https://glama.ai/mcp/connectors/io.github.benpeter/web-resource-ledger/badges/score.svg)](https://glama.ai/mcp/connectors/io.github.benpeter/web-resource-ledger)

Cryptographic evidence of web content: signed, timestamped captures of web pages that anyone can check.

Submit a URL, get back a screenshot, rendered HTML, HTTP headers, and an Ed25519-signed WACZ bundle. The verification URL works for anyone, without an account. Deploy on your own infrastructure; your captures, your keys, your evidence.

WRL was built almost entirely by an LLM (Claude) with a human directing the work. Every phase, from MVP to production, is documented in [`docs/evolution/`](docs/evolution/). The prompts, agent debates, decisions, and outcomes are all public.

To capture a whole website, start a [crawl](https://docs.webresourceledger.com/crawls/) with one address and a page limit: WRL follows the links and captures each page once. A [schedule](https://docs.webresourceledger.com/schedules/#crawl-a-website) can repeat the crawl and say which pages are new, changed or gone.

For comprehensive guides on authentication, verification, batch captures, and MCP integration, see [docs.webresourceledger.com](https://docs.webresourceledger.com).

> **Status:** Production service, single-operator deployment. All three roadmap acts are complete. The API follows semantic versioning since 1.0.0 (see [CHANGELOG.md](CHANGELOG.md)), and every response names its version in the `WRL-API-Version` header.

## What you get

A single API call produces:

- **Dual screenshots** (PNG): before and after cookie consent dismissal, so both
  the banner presence and the underlying page content are preserved
- **Rendered HTML**: the DOM after JavaScript execution
- **Page text**: the words of the page without markup, for quoting and searching
- **HTTP response headers**: the server's response at capture time
- **Signed WACZ bundle**: all artifacts packaged, hashed, and signed with Ed25519
- **Verification URL**: a shareable link anyone can use to check that the capture has not changed and how old it is
- **Forms for US federal courts**: `GET /v1/captures/{captureId}/certificate` returns a PDF to sign, the declaration of the person who ordered the capture or, with `?form=qualified-person`, the certification by a qualified person under Rules 902(13) and 902(14). WRL's description of the process and of the capture is attached

## Content Security

WRL screens every submitted URL against threat intelligence databases before capture begins:

- URLs identified as threats (malware, phishing, etc.) are rejected at submission time with a 422 response.
- Existing captures are re-scanned daily. Captures that fail re-screening are quarantined: metadata remains accessible, artifact downloads return 451.
- Screening degrades gracefully: if the threat intelligence service is unavailable, captures proceed normally. The `threatCheck` field on a capture record reflects the outcome: `pass`, `fail`, or `unavailable`.

Configure the service via `GOOGLE_WEB_RISK_API_KEY` in your environment (see [step 8b](#8b-configure-content-security-screening-optional) below). The key is optional; omitting it disables screening and all captures report `threatCheck: unavailable`.

## Usage

```bash
export WRL_API_KEY=your_tenant_api_key
```

On `api.webresourceledger.com`, [sign in to the web UI](https://api.webresourceledger.com/ui) with GitHub or an emailed link: the first sign-in shows a key with the `capture` and `read` scopes, once, and Settings → API Keys creates more. On your own deployment (see [Setup](#setup)), create tenant keys with the admin API ([step 8a](#8a-configure-admin-key-required-for-per-tenant-key-management)), or use the legacy static `CAPTURE_API_KEY` value.

The examples below use `api.webresourceledger.com`. Replace with `localhost:8787` for local dev or your own deployment URL if self-hosting.

#### Step 1: Submit a capture

```bash
curl -X POST https://api.webresourceledger.com/v1/captures \
  -H "Authorization: Bearer $WRL_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com"}'
```

```json
{
  "id": "cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
  "statusUrl": "https://api.webresourceledger.com/v1/captures/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/status",
  "note": "Use GET /v1/captures to list and search your captures."
}
```

Your captures are always accessible. Use `GET /v1/captures` to list them, or save the capture ID for direct access.

#### Step 2: Poll for completion

```bash
curl https://api.webresourceledger.com/v1/captures/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/status
```

Poll until `status` is `complete` or `failed`. The response includes a `captureUrl` when complete.

#### Step 3: Retrieve artifacts

```bash
curl https://api.webresourceledger.com/v1/captures/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6
```

Returns the capture record: URLs for each artifact (screenshot, html, headers, wacz), a `verifyUrl`, a `certificateUrl`, and render details.

#### Step 4: Verify the bundle

```bash
curl https://api.webresourceledger.com/v1/verify/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6
```

Returns a JSON verification result with up to five checks: `artifactHashes`, `bundleHash`, `signature`, `timestamp` (the RFC 3161 timestamp obtained at capture time) and, for captures made with qualified timestamps turned on, `qualifiedTimestamp`. Legacy captures from before timestamps return three checks. The `verifyUrl` from step 3 also renders as a human-readable page in browsers.

Capture URLs are directly shareable: anyone with the capture ID can access the capture and its artifacts. No tokens needed.

> **Sharing:** Capture URLs are inherently shareable. Anyone with the URL can access the capture record and all artifacts. To let somebody check a capture, share the `verifyUrl`, which opens as a readable verification page.

#### Offline verification

For independent, offline verification, including full CMS/PKCS#7 certificate chain validation, use the CLI tool:

```bash
npx @w-r-l/verify capture.wacz --origin https://api.webresourceledger.com
```

See [`packages/verify/`](packages/verify/) for details.

#### Finding captures

`GET /v1/captures` lists your captures (requires your API key). Use it to browse and recover capture IDs.

```bash
curl https://api.webresourceledger.com/v1/captures \
  -H "Authorization: Bearer $WRL_API_KEY"
```

```json
{
  "data": [
    {
      "id": "cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
      "status": "complete",
      "url": "https://example.com",
      "createdAt": "2024-01-15T10:30:00.000Z",
      "completedAt": "2024-01-15T10:30:45.123Z"
    }
  ],
  "pagination": {
    "total": 1,
    "offset": 0,
    "limit": 20,
    "hasMore": false
  }
}
```

Optional query parameters: `limit` (1-100, default 20), `offset` (for paging), `status` (`pending`, `complete`, `failed`, or `quarantined`), `url` (start of the URL), `url_contains` (any part of it), `q` (words on the page or a part of the address), `created_after`, `created_before`, `sort` (`created_at` or `-created_at`, the default) and `schedule_id`.

Captures are rate-limited to 10 a minute per tenant by default; each URL in a batch counts. Verification is limited to 60 a minute per IP address. See [Limits](https://docs.webresourceledger.com/limits/) for the rest. Error responses use RFC 9457 `application/problem+json` format. For full details, see [`openapi.yaml`](openapi.yaml).

> **Detailed guides**: See [Getting Started](https://docs.webresourceledger.com) for a complete walkthrough, or browse the [API Reference](https://docs.webresourceledger.com/api-reference/) for the full endpoint catalog.

## Setup

### Prerequisites

- [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/) installed and authenticated
- Node.js 22+ (see `.nvmrc`)
- Cloudflare account with R2 and Browser Rendering enabled

### 1. Install dependencies

```bash
npm install
```

### 2. Create D1 database

```bash
wrangler d1 create wrl-metadata
```

Update the `database_id` in `wrangler.toml` under `[[d1_databases]]` with the returned ID. Then apply migrations:

```bash
wrangler d1 migrations apply wrl-metadata
```

### 2a. Create KV namespace (rate limiting)

KV is used only for rate limit counters. Create the namespace:

```bash
wrangler kv namespace create wrl-kv
```

Update `wrangler.toml` with the returned `id` and `preview_id`.

### 3. Create R2 bucket

```bash
wrangler r2 bucket create wrl-captures
wrangler r2 bucket create wrl-captures-preview
```

### 4. Configure capture API key (legacy fallback)

`CAPTURE_API_KEY` is a static bearer token that acts as a fallback when no tenant key is found in D1. For new deployments, consider setting up the admin API (step 8a) and creating tenant keys instead. For existing deployments, this key continues to work during migration.

In the usage examples above, this is `$WRL_API_KEY`.

Generate a key:

```bash
openssl rand -hex 32
```

Set the production secret:

```bash
wrangler secret put CAPTURE_API_KEY
```

For local dev, add to `.dev.vars`:

```
CAPTURE_API_KEY=<hex string from the command above>
```

**Security:** Never commit this value to version control. `.dev.vars` is already in `.gitignore`.

### 5. Configure signing key

WRL signs WACZ bundles with Ed25519. The signing key is optional: if `SIGNING_KEY` is not set, captures complete successfully but without WACZ bundles (screenshot, HTML, and headers are still stored).

Generate a key pair:

```bash
node scripts/generate-signing-key.js
```

The script prints a private key (PKCS8 DER, base64) and the corresponding public key (raw, base64). The public key is embedded automatically in every signed bundle for verification, so no separate distribution is needed.

Set the production secret:

```bash
wrangler secret put SIGNING_KEY
# Paste the private key (PKCS8 DER, base64) when prompted
```

For local dev, add to `.dev.vars`:

```
SIGNING_KEY=<base64 string from the script>
```

**Security:** Never commit the private key to version control. `.dev.vars` is already in `.gitignore`.

### 6. Configure IP hash seed (recommended)

`IP_HASH_SEED` is an HMAC seed used to hash IP addresses before they appear in logs. Without it, log entries have no IP correlation for abuse analysis.

Generate a seed:

```bash
openssl rand -hex 32
```

Set the production secret:

```bash
wrangler secret put IP_HASH_SEED
```

For local dev, add to `.dev.vars`:

```
IP_HASH_SEED=<hex string from the command above>
```

### 7. Configure Coralogix log ingestion (required for production observability)

`CORALOGIX_SEND_KEY` is the API key for structured log ingestion to Coralogix. Without it, the Worker runs normally but logs go to console only; no structured log ingestion occurs. For fork developers who do not use Coralogix, this key is effectively optional.

Find your send key in the Coralogix dashboard under **Settings > Send Your Data > API Keys**.

Set the production secret:

```bash
wrangler secret put CORALOGIX_SEND_KEY
```

For local dev, structured logs are emitted to the console. No key is needed for `wrangler dev`.

### 8. Configure CORS origins (optional)

`CORS_ORIGINS` is a comma-separated list of allowed origins for CORS preflight responses. Only needed if browser-based clients will call the API directly.

Set it as an environment variable in `wrangler.toml` (not a secret):

```toml
[vars]
CORS_ORIGINS = "https://app.example.com,https://www.example.com"
```

If omitted, cross-origin requests from browsers are blocked. Server-to-server requests are unaffected.

### 8a. Configure admin key (required for per-tenant key management)

`ADMIN_KEY` is the bearer token for the admin API (`/v1/admin/keys`). It grants the ability to create, list, and revoke per-tenant API keys. It does **not** grant capture or read access.

Generate a key:

```bash
openssl rand -hex 32
```

Set the production secret:

```bash
wrangler secret put ADMIN_KEY
```

For local dev, add to `.dev.vars`:

```
ADMIN_KEY=<hex string from the command above>
```

Once deployed, create your first tenant key:

```bash
curl -X POST https://api.webresourceledger.com/v1/admin/keys \
  -H "Authorization: Bearer $ADMIN_KEY" \
  -H "Content-Type: application/json" \
  -d '{"tenantId": "default", "scopes": ["capture"], "name": "default-key"}' | jq .
```

Use the returned `key` value as `$WRL_API_KEY` going forward. See [OPERATIONS.md](OPERATIONS.md#multi-tenant-key-migration) for the full migration runbook.

**Security:** Never commit this value to version control. `.dev.vars` is already in `.gitignore`.

### 8b. Configure content security screening (optional)

`GOOGLE_WEB_RISK_API_KEY` enables URL threat screening before capture and during daily re-scans. Without it, all captures report `threatCheck: unavailable` and no URLs are blocked.

Obtain a key from the Google Cloud Console with the Web Risk API enabled, then set the production secret:

```bash
wrangler secret put GOOGLE_WEB_RISK_API_KEY
```

For local dev, add to `.dev.vars`:

```
GOOGLE_WEB_RISK_API_KEY=<your api key>
```

**Security:** Never commit this value to version control. `.dev.vars` is already in `.gitignore`.

### 9. Deploy

```bash
wrangler deploy
```

Steps 1-9 are one-time setup. After initial deployment, the CD pipeline handles staging and production deploys automatically on every push to `main`. For the full deploy flow, environment configuration, rollback procedures, and how secrets map across Worker runtime, GitHub CI, and local development, see [OPERATIONS.md](OPERATIONS.md).

## MCP Server

WRL's MCP tools capture pages (one URL, a batch, or the URLs in a sitemap), crawl websites, retrieve, list, verify and compare captures, return certificate details and usage, manage schedules, turn emails about page changes on and off, and sign the hashes of files you have, such as a screenshot or a chat export. Any MCP-compatible agent or IDE can capture web pages and verify evidence without writing HTTP client code.

Glama lists WRL twice: as an [MCP server](https://glama.ai/mcp/servers/benpeter/web-resource-ledger) for this repository, and as a [connector](https://glama.ai/mcp/connectors/io.github.benpeter/web-resource-ledger) for the hosted endpoint at `https://api.webresourceledger.com/mcp`.

See the [MCP Server Guide](https://docs.webresourceledger.com/mcp/) for setup, the full tool reference and example workflows. Its source is [`site/content/mcp.md`](site/content/mcp.md); `npm run test:sync` fails when a tool in `src/mcp.js` is missing from it.

## Web UI

WRL includes a browser-based interface for submitting captures and browsing
results. Navigate to `/ui` on your WRL deployment to access it. Sign in with
GitHub or an emailed link, or connect with an API key that has the `capture` and
`read` scopes.

The UI is served directly from the Worker — no separate hosting or CORS
configuration required.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md) for local dev setup, test conventions, and contribution guidelines.

See [OPERATIONS.md](OPERATIONS.md) for deployment, rollback, and environment setup.

### Staging

`wrangler.toml` includes an `[env.staging]` configuration with its own R2 bucket, D1 database, and KV namespace (rate limiting only). Before deploying, you must create those resources in your own Cloudflare account (same as steps 2-3 above, but scoped to staging).

Create the staging D1 database:

```bash
wrangler d1 create wrl-metadata-staging
```

Update the `database_id` under `[[env.staging.d1_databases]]` in `wrangler.toml`, then apply migrations:

```bash
wrangler d1 migrations apply wrl-metadata-staging --env staging
```

Create the staging KV namespace (rate limiting only):

```bash
wrangler kv namespace create KV --env staging
```

Update the `id` field under `[env.staging.kv_namespaces]` in `wrangler.toml` with the returned ID.

Create the staging R2 bucket:

```bash
wrangler r2 bucket create wrl-captures-staging
```

Then deploy to staging:

```bash
wrangler deploy --env staging
```

Staging auto-deploys on merge to `main` via `deploy-staging.yml`. Secrets must be set separately for the staging environment:

```bash
wrangler secret put CAPTURE_API_KEY --env staging
wrangler secret put SIGNING_KEY --env staging
# repeat for any other secrets
```

Smoke tests run against a live deployment. Set `SMOKE_URL` and `SMOKE_API_KEY`, then:

```bash
npm run smoke
```

## Roadmap

WRL followed a three-act development plan. All three acts are complete:

1. **Solid Foundation** (complete): List endpoint, key versioning, CORS, security hardening. Closed trust gaps for single-operator use.
2. **Evidence-Grade** (complete): RFC 3161 timestamps, per-tenant keys, audit logging. Made captures independently verifiable.
3. **Infrastructure** (complete): MCP server, web UI, batch capture, scheduled captures, docs site, landing page, usage metering, webhooks. Expanded WRL into a platform.

[`docs/backlog.md`](docs/backlog.md) is the roadmap record from March to October 2026; open work is tracked privately since then. [GitHub issues](https://github.com/benpeter/web-resource-ledger/issues) are open for bug reports and requests.

## How WRL Was Built

WRL is a production web evidence service. It is also a documented experiment in LLM-driven software development. A human defined what to build and made product decisions; an LLM (Claude) wrote virtually all the code, tests, infrastructure, and documentation.

The full build history is in [`docs/evolution/`](docs/evolution/): more than 170 phases covering architecture decisions, agent disagreements, and human overrides. If you're interested in what LLM-driven development actually looks like at production scale, start there.

## Reference

### Key Rotation

Key rotation is safe: old captures continue to verify after rotation. Every time a capture is signed, the signing key is archived automatically. Each key is identified by a `keyId`: the first 8 hex characters of the SHA-256 of the raw 32-byte public key. The `keyId` is stored in the WACZ bundle's `signedData.signatures` array (v0.2.0) or `signedData` directly (v0.1.0 legacy) and in the D1 capture record. During verification, the system looks up the correct historical key by `keyId` rather than assuming the current key.

Rotation procedure:

1. Generate a new key pair: `node scripts/generate-signing-key.js`
2. Update the production secret: `wrangler secret put SIGNING_KEY`
3. Update local dev secret in `.dev.vars` (if applicable)

New captures are signed with the new key. Existing captures are verified against the archived key that signed them. The `/.well-known/signing-keys` endpoint lists the full key archive for third-party verifiers.

### Public Key Endpoint

`GET /.well-known/signing-key` returns the current Ed25519 public key. Third-party verifiers can fetch the key without trusting the `publicKey` embedded in individual WACZ bundles. Responses are cached for 1 hour at the edge.

```json
{
  "algorithm": "Ed25519",
  "publicKey": "<base64-encoded raw 32-byte key>",
  "keyId": "<8-char hex fingerprint>"
}
```

`keyId` is the first 8 hex characters of the SHA-256 of the raw public key bytes. Use it to match against the key archive when verifying historical captures.

### Key Archive Endpoint

`GET /.well-known/signing-keys` lists all historical signing keys. Use this endpoint to verify captures signed with any key, not just the current one.

```json
{
  "keys": [
    {
      "keyId": "<8-char hex fingerprint>",
      "algorithm": "Ed25519",
      "publicKey": "<base64-encoded raw 32-byte key>",
      "archivedAt": "<ISO 8601 timestamp>"
    }
  ]
}
```

Third-party verifiers: match the `keyId` from a WACZ bundle's `signedData` (v0.1.0) or `signedData.signatures` array (v0.2.0) against this list to retrieve the correct public key for signature verification. Rate-limited at the same limit as the singular endpoint.

### Health Endpoint

`GET /health` returns the current service status, legal document URLs, and build identity metadata.

```json
{
  "status": "ok",
  "legal": { "terms": "<url>", "policy": "<url>" },
  "build": { "commit": "<sha>", "version": "<semver>", "env": "production", "deployedAt": "<iso8601>" }
}
```

The `build` object is present when deployed via CI (injected at build time via `wrangler --define`). It is absent during local development. Useful for uptime monitoring, smoke tests, and deploy verification.

### Response Headers

All responses include:

- `Link`: points to the terms-of-service URL with `rel="terms-of-service"`. Present on every response.
- `Strict-Transport-Security`: includes `preload` and `includeSubDomains`. Present on every response.
- `WRL-API-Version`: the API version that produced the response (see [CHANGELOG.md](CHANGELOG.md)). Present on every response.
- `X-RateLimit-Limit`: the rate limit ceiling for the endpoint. Present on responses from rate-limited endpoints.

## Legal

- [Terms of Service](TERMS.md)
- [Content Moderation Policy](CONTENT-POLICY.md)

By using this API, you agree to the [Terms of Service](TERMS.md).

## License

[PolyForm Shield 1.0.0](LICENSE): source-available. You may use, modify, and self-host WRL for any purpose except offering a competing web capture service. See [LICENSE](LICENSE) for the full text. The offline verifier, [`packages/verify`](packages/verify) (`@w-r-l/verify` on npm), is under [Apache 2.0](packages/verify/LICENSE), so anyone can run and reuse it.
