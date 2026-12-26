import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/wide-tables-sync.test.js', 'test/api-examples-sync.test.js', 'test/mcp-sync.test.js', 'test/log-severity-sync.test.js', 'test/llms-sync.test.js', 'test/routes-sync.test.js', 'test/rate-limits-sync.test.js', 'test/alerts-sync.test.js', 'test/env-sync.test.js', 'test/og-image-sync.test.js', 'test/sign-in-links-sync.test.js', 'test/webhook-headers-sync.test.js', 'test/compare-sync.test.js', 'test/page-meta-sync.test.js', 'test/find-your-page-sync.test.js', 'test/notifications-sync.test.js', 'test/docs-diagrams-sync.test.js', 'test/security-txt-sync.test.js', 'test/browser-import-sync.test.js', 'test/docs-links-sync.test.js', 'test/ui-links-sync.test.js', 'test/problem-fields-sync.test.js', 'test/docs-dashes-sync.test.js', 'test/autoconsent-version-sync.test.js', 'test/chat-exports-sync.test.js', 'test/github-actions-guide-sync.test.js', 'test/data-facts-sync.test.js', 'test/billing-docs-sync.test.js', 'test/citation-sync.test.js', 'test/court-claims-sync.test.js'],
  },
});
