// tva
import { defineConfig } from '@playwright/test';

// Needs Playwright's full Chromium (npx playwright install chromium), not the
// headless shell: only that one loads extensions.
export default defineConfig({
  testDir: '.',
  timeout: 90_000,
  workers: 1,
  reporter: 'list',
  outputDir: '../../../../test-results',
});
