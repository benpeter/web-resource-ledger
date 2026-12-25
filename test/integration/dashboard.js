// tva
// The dashboard in a real browser, signed in by email. The Worker answers every
// request the page makes.

import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { Buffer } from 'node:buffer';
import { acquire, connect } from '@cloudflare/playwright';
import worker from '../../src/index.js';
import { hashApiKey } from '../../src/auth.js';
import { createEmailUser, createSession } from '../../src/db.js';
import { createSessionCookie } from '../../src/session.js';

export const ORIGIN = 'https://dashboard.test';

/** @returns {Promise<{ browser: object, page: object }>} The caller closes the browser. */
export async function openDashboard({ email, tenantId }) {
  const testEnv = { ...env, SESSION_SECRET: 'ab'.repeat(32) };
  await createEmailUser(env.DB, { email, tenantId });
  await env.DB.prepare("UPDATE email_users SET tos_accepted_at = '2026-01-01T00:00:00.000Z', tos_version = '1.0' WHERE email = ?").bind(email).run();
  const sessionId = `session-of-${tenantId}`;
  await createSession(env.DB, { idHash: await hashApiKey(sessionId), email, tenantId, expiresAt: new Date(Date.now() + 3600_000).toISOString() });
  const cookie = (await createSessionCookie(testEnv, sessionId)).split(';')[0];

  const { sessionId: browserId } = await acquire(env.BROWSER, { keep_alive: 60000 });
  const browser = await connect(env.BROWSER, browserId);
  const page = await (await browser.newContext()).newPage();
  await page.route('**/*', async (route) => {
    const request = route.request();
    if (!request.url().startsWith(ORIGIN)) return route.abort();
    const ctx = createExecutionContext();
    const res = await worker.fetch(new Request(request.url(), {
      method: request.method(),
      headers: { ...request.headers(), Cookie: cookie },
      body: request.postDataBuffer(),
    }), testEnv, ctx);
    await waitOnExecutionContext(ctx);
    return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
  });
  return { browser, page };
}
