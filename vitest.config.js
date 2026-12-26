import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';
import { generateKeyPairSync } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Test keys generated at load time -- no key material committed to VCS
// Primary key: used as the current SIGNING_KEY
// Archived key: injected as TEST_ARCHIVED_KEY for key rotation test scenarios
const { privateKey: _testPrivateKey } = generateKeyPairSync('ed25519');
const testSigningKey = _testPrivateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');

const { privateKey: _testArchivedKey } = generateKeyPairSync('ed25519');
const testArchivedKey = _testArchivedKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');

const TEST_MIGRATIONS = await readD1Migrations(path.join(__dirname, 'migrations'));

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: {
        // Use test-specific config that omits [[queues.consumers]].
        // Auto-consumption triggers performCapture() with browser binding
        // during tests, causing isolated storage corruption in the runtime.
        configPath: './wrangler.test.toml',
      },
      miniflare: {
        browserRendering: { binding: 'BROWSER' },
        bindings: {
          TEST_MIGRATIONS,
          CAPTURE_API_KEY: 'test-api-key-for-vitest',
          ADMIN_KEY: 'test-admin-key-for-vitest',
          SIGNING_KEY: testSigningKey,
          TEST_ARCHIVED_KEY: testArchivedKey,
          CORS_ORIGINS: 'https://allowed.example.com,https://other-allowed.example.com',
          IP_HASH_SEED: 'test-ip-hash-seed-for-vitest',
          TSA_URL: 'http://timestamp.digicert.com',
          QUALIFIED_TSA_URL: 'https://qualified-tsa.test.invalid',
          GITHUB_CLIENT_ID: 'test-github-client-id',
          GITHUB_CLIENT_SECRET: 'test-github-client-secret',
          SESSION_SECRET: 'deadbeef'.repeat(8),
          STRIPE_SECRET_KEY: 'sk_test_placeholder_for_testing',
          STRIPE_WEBHOOK_SECRET: 'whsec_test_placeholder_for_testing',
          STRIPE_CAPTURE_PRICE_ID: 'price_test_placeholder_for_testing',
          STRIPE_EIDAS_PRICE_ID: 'price_eidas_test_placeholder_for_testing',
          STRIPE_PUBLISHABLE_KEY: 'pk_test_placeholder_for_testing',
          INVOICE_FOOTER: 'Test footer',
          RESEND_WEBHOOK_SECRET: 'whsec_dGVzdC1yZXNlbmQtd2ViaG9vay1zZWNyZXQtZm9yLXZpdGVzdA==',
          PIRSCH_ACCESS_KEY: 'test-pirsch-key-for-vitest',
          // Production excludes internal tenants from analytics; tests mirror that for 'default'.
          ANALYTICS_EXCLUDE_TENANTS: 'default',
        },
        // Queue producers come from wrangler.test.toml; consumers are
        // omitted there to prevent auto-consumption during tests.
      },
    }),
  ],
  test: {
    setupFiles: ['./test/apply-migrations.js'],
    exclude: ['test/integration/**', 'test/e2e/**', 'test/wide-tables-sync.test.js', 'test/api-examples-sync.test.js', 'test/mcp-sync.test.js', 'test/log-severity-sync.test.js', 'test/llms-sync.test.js', 'test/routes-sync.test.js', 'test/rate-limits-sync.test.js', 'test/alerts-sync.test.js', 'test/env-sync.test.js', 'test/og-image-sync.test.js', 'test/sign-in-links-sync.test.js', 'test/webhook-headers-sync.test.js', 'test/compare-sync.test.js', 'test/page-meta-sync.test.js', 'test/find-your-page-sync.test.js', 'test/notifications-sync.test.js', 'test/docs-diagrams-sync.test.js', 'test/security-txt-sync.test.js', 'test/browser-import-sync.test.js', 'test/docs-links-sync.test.js', 'test/ui-links-sync.test.js', 'test/problem-fields-sync.test.js', 'test/docs-dashes-sync.test.js', 'test/autoconsent-version-sync.test.js', 'test/chat-exports-sync.test.js', 'test/github-actions-guide-sync.test.js', 'test/data-facts-sync.test.js', 'test/billing-docs-sync.test.js', 'test/citation-sync.test.js', 'test/court-claims-sync.test.js', 'packages/**', 'node_modules/**', 'site/**', '.claude/worktrees/**'],
  },
});
