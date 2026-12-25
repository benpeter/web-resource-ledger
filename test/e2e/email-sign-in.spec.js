/**
 * email-sign-in.spec.js -- the "Sign in" button of the emailed link
 *
 * The button is a form, and the server only accepts it from its own page. It
 * tells by headers the browser writes (Origin, Sec-Fetch-Site), so only a
 * real browser shows whether that works. The token is made up: it gets past
 * the check, and WRL then says that the link is no longer good.
 */

import { test, expect } from '@playwright/test';

test('the button on the page of a sign-in link is accepted', async ({ page }) => {
  await page.goto(`/auth/email/verify?token=${'e2e'.repeat(14)}x`);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/ui\?error=login_link_invalid/);
  await expect(page.getByText('That sign-in link has expired or was already used.')).toBeVisible();
});
