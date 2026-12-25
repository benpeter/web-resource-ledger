// tva
// The emails about a limit (phase 0365): at 80% of the free captures, the free
// storage or the monthly limit of the account, and when a capture is refused.

import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { checkQuota } from '../src/quotas.js';
import { sendApproachingEmails, sendLimitEmail } from '../src/limit-emails.js';
import { computePeriod } from '../src/db.js';
import { cleanDb, seedApiKey, seedCapture, seedUsageCounter, TEST_TENANT_KEY } from './fixtures.js';
import worker from '../src/index.js';

/** An account with a limit in cents, and how many captures it has made this month. */
async function account({ limit = null, captures = 0, paid = true } = {}) {
  await env.DB.prepare("UPDATE tenants SET payment_method_added_at = ?, monthly_limit_cents = ? WHERE id = 'default'")
    .bind(paid ? '2026-11-01T00:00:00.000Z' : null, limit).run();
  await env.DB.prepare('DELETE FROM usage_counters').run();
  await seedUsageCounter(env.DB, { period: computePeriod(), captureCount: captures });
}

describe('emails about a limit', () => {
  let sent;
  let mailEnv;

  beforeEach(async () => {
    await cleanDb(env.DB);
    for (const { name } of (await env.KV.list({ prefix: 'rl:' })).keys) await env.KV.delete(name);
    await seedApiKey(env.DB, TEST_TENANT_KEY);
    sent = [];
    mailEnv = { ...env, EMAIL_QUEUE: { async send(message) { sent.push(message); } } };
    await env.DB.prepare(
      "INSERT INTO notification_preferences (tenant_id, email, email_verified, email_source) VALUES ('default', 'user@example.com', 1, 'manual')",
    ).run();
  });

  const refused = async () => sendLimitEmail(mailEnv, 'default', await checkQuota(env.DB, 'default'));

  it('one at 80%, once a month', async () => {
    await account({ limit: 500, captures: 279 });
    await sendApproachingEmails(mailEnv, 'default');
    expect(sent).toEqual([]);
    await account({ limit: 500, captures: 280 });
    await sendApproachingEmails(mailEnv, 'default');
    await sendApproachingEmails(mailEnv, 'default');
    expect(sent.map((m) => [m.notificationType, m.subject])).toEqual([['approaching_limit', 'Approaching your monthly limit (EUR 4.00 of EUR 5.00)']]);
    expect(sent[0].text).toContain('Your captures this month cost EUR 4.00. You asked WRL to stop at EUR 5.00.');
    expect(sent[0].text).toContain('/ui#/billing');
    expect(`${sent[0].text}${sent[0].html}`).not.toMatch(/payment method|free/i);
  });

  it('the one at 80% also comes when captures in progress take up the rest', async () => {
    await account({ limit: 500, captures: 285 });
    for (let n = 1; n <= 15; n++) await seedCapture(env.DB, 'cap_' + String(n).padStart(32, '0'), { status: 'pending' });
    await sendApproachingEmails(mailEnv, 'default');
    expect(sent).toHaveLength(1);
  });

  it('one when a capture is refused, once a month', async () => {
    await account({ limit: 500, captures: 300 });
    await refused();
    await refused();
    expect(sent.map((m) => [m.notificationType, m.subject])).toEqual([['limit_reached', 'Monthly limit of EUR 5.00 reached']]);
    expect(sent[0].text).toContain('One more capture would cost more than your monthly limit of EUR 5.00 (EUR 5.00 used). New captures are paused until');
    expect(sent[0].text).toContain('/ui#/billing');
    expect(`${sent[0].text}${sent[0].html}`).not.toMatch(/payment method|free/i);
  });

  it('again for a new limit in the same month', async () => {
    await account({ limit: 500, captures: 300 });
    await refused();
    await account({ limit: 1000, captures: 400 });
    await refused();
    expect(sent.map((m) => m.subject)).toEqual(['Monthly limit of EUR 5.00 reached', 'Monthly limit of EUR 10.00 reached']);
  });

  it('none for a batch that is refused while a smaller one fits', async () => {
    await account({ limit: 500, captures: 297 });
    await sendLimitEmail(mailEnv, 'default', await checkQuota(env.DB, 'default', 5));
    expect(sent).toEqual([]);
  });

  it('none without a limit', async () => {
    await account({ captures: 5000 });
    await sendApproachingEmails(mailEnv, 'default');
    expect(sent).toEqual([]);
  });

  it('none at 80% of EUR 0: nothing was spent', async () => {
    await account({ limit: 0, captures: 100 });
    await sendApproachingEmails(mailEnv, 'default');
    expect(sent).toEqual([]);
  });

  it('the free limit sends its emails as before', async () => {
    await account({ captures: 160, paid: false });
    await sendApproachingEmails(mailEnv, 'default');
    await account({ captures: 200, paid: false });
    await refused();
    expect(sent.map((m) => m.subject)).toEqual(['Approaching free capture limit (160/200)', 'Free capture limit reached']);
  });

  it('a refused request sends it', async () => {
    await account({ limit: 500, captures: 300 });
    const ctx = createExecutionContext();
    await worker.fetch(new Request('https://worker.test/v1/captures', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TEST_TENANT_KEY}`, 'CF-Connecting-IP': '10.36.6.1' },
      body: JSON.stringify({ url: 'https://example.com' }),
    }), mailEnv, ctx);
    await waitOnExecutionContext(ctx);
    expect(sent.map((m) => m.subject)).toEqual(['Monthly limit of EUR 5.00 reached']);
  });
});
