Thank you for considering contributing to Web Resource Ledger.

## Quick Start

```bash
git clone https://github.com/benpeter/web-resource-ledger.git
cd web-resource-ledger
nvm use
npm install
npm test
```

This works immediately, with no accounts or API keys. The test suite is fully self-contained via Miniflare's simulated Workers runtime.

## License

This project is licensed under [PolyForm Shield 1.0.0](LICENSE), a source-available
license. The source code is public and you are free to use, modify, and share it --
but you may not use it to offer a product that competes with Web Resource Ledger.
The offline verifier in `packages/verify` is the exception: it is under Apache 2.0
(`packages/verify/LICENSE`), and contributions to it are licensed under Apache 2.0.

By submitting a pull request, you agree that your contribution is licensed under the
same terms. If you have questions about whether your intended use is permitted, open
an issue and ask.

## Full Local Development (optional)

Running the actual capture pipeline requires:

- Cloudflare Workers Paid plan with Browser Rendering enabled
- A `.dev.vars` file. Create it from this template:

```ini
# Required
SIGNING_KEY=<your Ed25519 private key>
CAPTURE_API_KEY=<a secret API key you choose>
IP_HASH_SEED=<any random string, used for privacy-safe IP hashing>

# Optional -- structured log ingestion; omit to log to console only
CORALOGIX_SEND_KEY=<your Coralogix send key>

# Optional -- URL threat screening; omit for graceful degradation
GOOGLE_WEB_RISK_API_KEY=<your api key>

# Optional -- only needed when testing browser clients with CORS
CORS_ORIGINS=http://localhost:3000
```

- Then `npm run dev`

The README covers the Cloudflare setup in detail.

## Staging & Deployment

Merging to `main` triggers the full two-stage pipeline:

**CI tests** -> **staging deploy** -> **staging smoke** (`deploy-staging.yml`) -> **production deploy** -> **production smoke** (`deploy-production.yml`)

All staging jobs must pass before the production workflow triggers. A failed staging smoke test blocks the production deploy.

Deploys don't apply D1 migrations. If your change adds a file to `migrations/`, the maintainer applies it to both databases before merging; see [Database Migrations](OPERATIONS.md#database-migrations).

Using the GitHub Actions UI (Actions > Deploy to Staging > Run workflow) also triggers both stages on completion. Using the CLI deploys to staging only:

```bash
wrangler deploy --env staging
```

This does NOT trigger the production pipeline.

**Set staging secrets** (one-time, or when rotating):

```bash
wrangler secret put SIGNING_KEY --env staging
wrangler secret put CAPTURE_API_KEY --env staging
wrangler secret put IP_HASH_SEED --env staging
wrangler secret put CORALOGIX_SEND_KEY --env staging
```

**Run smoke tests against any environment:**

```bash
SMOKE_URL=https://wrl-staging.example.workers.dev \
SMOKE_API_KEY=<staging capture api key> \
npm run smoke
```

The smoke test validates five things: health endpoint returns `200 { status: "ok" }`,
required security headers are present, `/.well-known/signing-key` returns a valid
Ed25519 key, a capture round-trip completes (or at least enters the queue), and
the deployed commit SHA matches the expected `GITHUB_SHA` (with retry for propagation).

## Running Tests

The test suites, separate concerns:

```bash
npm test                    # Unit tests (~35s, mocked browser)
npm run test:integration    # Integration tests (~90s, real Chromium)
npm run test:sync           # Docs and landing pages agree with the code and each other: routes, MCP tools, limits, env vars, comparison tables, page titles
cd packages/verify && npm test   # The @w-r-l/verify CLI (plain node --test)
cd packages/extension && npm test          # The Chrome extension's logic, manifest and ZIP (plain node --test)
cd packages/extension && npm run test:e2e  # The extension in Chromium against a stub API (~80s, not in CI)
```

**Sync tests** (`npm run test:sync`) read the code, the docs and the landing pages as text. CI runs them with a build of the docs site in the `test-docs` job on every pull request, including docs-only ones, which the `test` job skips.

**Unit tests** (`npm test`) use mocked renderers and `fetchMock`: fast, no network, no browser. **Integration tests** (`npm run test:integration`) exercise the real capture pipeline through headless Chromium: browser rendering, WACZ bundling, TSA timestamping. The first run downloads Chromium automatically via miniflare.

A few gotchas worth knowing before you write tests:

- Tests run in `@cloudflare/vitest-plugin` (formerly `@cloudflare/vitest-pool-workers`), not plain Node.js. Some Node APIs are unavailable.
- Import `SELF`, `env` and `createExecutionContext` from `cloudflare:test`, and `fetchMock` from `./fetch-mock.js` (vitest-pool-workers 0.13 dropped the built-in one; the shim keeps its `get().intercept().reply()` calls).
- Storage is isolated per test file, not per test. Clean up in `beforeEach`: `cleanDb(env.DB)` for D1, and delete the `rl:` KV keys when a test goes through rate limits.
- Test signing keys are auto-generated at load time; no key setup is needed.
- **Unit tests only:** Tests that make outbound HTTP calls require `fetchMock`. Call `fetchMock.activate()` in `beforeEach` and `fetchMock.deactivate()` in `afterEach`. A `fetchMock` left active after a test will cause failures in later tests. This is a 20+ minute debugging trap if you don't know to look for it.
- **Integration tests only:** Each test pre-acquires a browser session via `acquire()` in `beforeEach`. This is required because miniflare's browser binding doesn't implement `limits()`.

## Design Philosophy

This project uses vanilla JavaScript with zero frontend frameworks. This is intentional, not a gap waiting to be filled. PRs that introduce frameworks (React, Vue, Tailwind, jQuery, etc.) or transpilation steps (TypeScript, Babel) will be declined. If you think a dependency is warranted, open an issue first to discuss.

The project follows the [Helix Manifesto](https://github.com/adobe/helix-home/blob/main/manifesto.md). YAGNI and KISS are the core principles: don't build it until you need it, and simple beats elegant.

## Making Changes

- Branch from `main`
- Keep PRs small and focused on a single concern
- Include tests for new features; regression tests for bug fixes
- Use conventional commit messages: `feat:`, `fix:`, `chore:`, `docs:`, etc.

## If You're Changing the API

Run `npm run lint:api` locally against `openapi.yaml` before pushing. CI runs this automatically, but catching issues locally saves a round trip.

## How This Project Is Built

`docs/evolution/` contains the design rationale for each development phase, including the prompts, decisions made, and outcomes. If you're wondering why something is the way it is, start there.

The backlog at `docs/backlog.md` shows planned work and current priorities.

## Getting Help

Open a GitHub Issue for questions, bugs, or feature ideas. Before starting a large contribution, check `docs/backlog.md` to see if it aligns with the project's direction.

---

- Security issues: see [SECURITY.md](SECURITY.md)
- Code of conduct: all contributors must follow our [Code of Conduct](CODE_OF_CONDUCT.md)
- License: [PolyForm Shield 1.0.0](LICENSE)
