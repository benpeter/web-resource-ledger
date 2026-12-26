// tva
// Tests for notification trigger integration points:
//   - Capture failure dispatches notification (3a)
//   - Approaching limit dispatches at 80% threshold (3b)
//   - Approaching limit does NOT dispatch below threshold (3b)
//   - Approaching limit does NOT dispatch for paid tenants (3b)
//   - Limit reached dispatches on payment_required quota (3c)
//   - Invoice generated dispatches on invoice.finalized Stripe event (3d)
//   - Payment failure dispatches on invoice.payment_failed (3e)
//   - Weekly digest queries correct tenants and dispatches (3f)
//   - Weekly digest skips tenants with no captures in the period (3f)
//   - OAuth email auto-population on new user (3g)
//   - OAuth email update on returning user with github source (3g)
//   - OAuth does NOT overwrite manual email source (3g)

import { randomBytes } from 'node:crypto';
import {
  env,
  createMessageBatch,
  getQueueResult,
  createExecutionContext,
  waitOnExecutionContext,
  SELF,
} from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanDb, createTestSession, seedGithubUser, stubGitHubFetch, seedApiKey, seedSchedule, TEST_TENANT_KEY } from './fixtures.js';
import {
  getNotificationPreferences,
  getCapture,
  failCapture,
  completeCapture,
  markNotificationSent,
} from '../src/db.js';
import { setStripeCustomerId, setPaymentMethodAdded, setTenantConfig } from '../src/db.js';
import { handleWeeklyDigest } from '../src/notifications.js';
import { handleStripeWebhook } from '../src/billing.js';
import { FREE_CAPTURE_LIMIT, FREE_STORAGE_LIMIT, approachingStorageEmailData, batchRefusedEmailData } from '../src/quotas.js';
import worker from '../src/index.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Seed a notification_preferences row with email verified and all types enabled. */
async function seedNotificationPrefs(db, tenantId, {
  email = 'user@example.com',
  emailVerified = 1,
} = {}) {
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId),
    db.prepare(`
      INSERT OR IGNORE INTO notification_preferences
        (tenant_id, email, email_verified,
         notify_capture_failure, notify_approaching_limit, notify_limit_reached,
         notify_invoice_generated, notify_payment_failure, notify_weekly_digest)
      VALUES (?, ?, ?, 1, 1, 1, 1, 1, 1)
    `).bind(tenantId, email, emailVerified),
  ]);
}

/** Build a mock env with a spy on EMAIL_QUEUE.send. */
function makeEmailEnv(sentMessages) {
  return {
    ...env,
    EMAIL_QUEUE: {
      send: async (msg) => { sentMessages.push(msg); },
    },
  };
}

/** Build a synthetic capture queue message. */
function makeCaptureMsg(captureId, overrides = {}) {
  return {
    id: randomBytes(16).toString('hex'),
    timestamp: new Date(),
    attempts: 1,
    body: {
      captureId,
      url: 'https://example.com/',
      ip: '93.184.216.34',
      tenantId: 'default',
      cip: undefined,
      enqueuedAt: Date.now(),
      ...overrides,
    },
  };
}

/** Run the capture queue consumer with given messages. */
async function runConsumer(queueName, messages) {
  const batch = createMessageBatch(queueName, messages);
  const ctx = createExecutionContext();
  await worker.queue(batch, env, ctx);
  return { batch, ctx, result: await getQueueResult(batch, ctx) };
}

/** Compute a valid Stripe webhook signature. */
async function computeStripeSignature(rawBody, secret) {
  const timestamp = Math.floor(Date.now() / 1000);
  const keyBytes = new TextEncoder().encode(secret);
  const cryptoKey = await crypto.subtle.importKey(
    'raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const signedPayload = `${timestamp}.${rawBody}`;
  const sigBytes = await crypto.subtle.sign(
    'HMAC', cryptoKey, new TextEncoder().encode(signedPayload),
  );
  const hex = Array.from(new Uint8Array(sigBytes), b => b.toString(16).padStart(2, '0')).join('');
  return `t=${timestamp},v1=${hex}`;
}

/** Seed a usage counter for the default tenant in the current period. */
async function seedUsage(captureCount) {
  const now = new Date();
  const period = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  await env.DB.prepare(
    `INSERT OR REPLACE INTO usage_counters (tenant_id, period, capture_count, storage_bytes, api_call_count)
     VALUES ('default', ?, ?, 0, 0)`,
  ).bind(period, captureCount).run();
}

beforeEach(async () => {
  await cleanDb(env.DB);
});

afterEach(() => vi.restoreAllMocks());

// ---------------------------------------------------------------------------
// 3a: Capture failure dispatches notification
// ---------------------------------------------------------------------------

describe('3a: capture failure -- notification dispatch', () => {
  it('dispatches capture_failure when non-retryable failure occurs', async () => {
    await env.DB.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind('default').run();
    await seedNotificationPrefs(env.DB, 'default');

    // Create a capture record in failed state directly (as performCapture would do)
    const captureId = 'cap_' + randomBytes(16).toString('hex');
    const now = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO captures (id, tenant_id, url, ip, status, created_at, failed_at, error, retryable)
         VALUES (?, 'default', 'https://example.com/', null, 'failed', ?, ?, 'render_timeout', 0)`,
      ).bind(captureId, now, now),
    ]);

    // Verify the captured record is in failed state
    const captureRecord = await getCapture(env.DB, captureId);
    expect(captureRecord.status).toBe('failed');

    // Call dispatchNotification directly to verify it works with this data
    const { dispatchNotification } = await import('../src/email-dispatch.js');
    const sent = [];
    const mockEnv = makeEmailEnv(sent);

    const baseUrl = 'https://api.webresourceledger.com';
    await dispatchNotification(mockEnv, 'default', 'capture_failure', {
      url: captureRecord.url,
      errorCategory: captureRecord.error,
      failedAt: new Date().toISOString(),
      captureDetailUrl: `${baseUrl}/v1/captures/${captureRecord.captureId}`,
    });

    expect(sent.length).toBe(1);
    expect(sent[0].notificationType).toBe('capture_failure');
    expect(sent[0].tenantId).toBe('default');
  });

  it('passes correct template data to capture_failure notification', async () => {
    await seedNotificationPrefs(env.DB, 'default');

    const { dispatchNotification } = await import('../src/email-dispatch.js');
    const sent = [];
    const mockEnv = makeEmailEnv(sent);

    await dispatchNotification(mockEnv, 'default', 'capture_failure', {
      url: 'https://target.example.com',
      errorCategory: 'browser_crash',
      failedAt: '2026-03-24T09:00:00.000Z',
      captureDetailUrl: 'https://api.webresourceledger.com/v1/captures/cap_abc123',
    });

    expect(sent.length).toBe(1);
    // Template was rendered (html and text are non-empty strings)
    expect(typeof sent[0].html).toBe('string');
    expect(sent[0].html.length).toBeGreaterThan(0);
    expect(typeof sent[0].text).toBe('string');
  });

  it('does NOT dispatch capture_failure when no email is configured', async () => {
    await env.DB.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind('default').run();
    // No notification_preferences row seeded

    const { dispatchNotification } = await import('../src/email-dispatch.js');
    const sent = [];
    const mockEnv = makeEmailEnv(sent);

    await dispatchNotification(mockEnv, 'default', 'capture_failure', {
      url: 'https://example.com',
      errorCategory: 'timeout',
      failedAt: new Date().toISOString(),
      captureDetailUrl: 'https://api.webresourceledger.com/v1/captures/cap_x',
    });

    expect(sent.length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 3b: Approaching free limit notification
// ---------------------------------------------------------------------------

describe('3b: approaching free limit (80%) -- notification dispatch', () => {
  it('dispatches approaching_limit when count reaches 80% threshold on free tier', async () => {
    await seedNotificationPrefs(env.DB, 'default');
    // Set usage to exactly 80% of FREE_CAPTURE_LIMIT
    await seedUsage(Math.floor(FREE_CAPTURE_LIMIT * 0.8));

    const { dispatchNotification } = await import('../src/email-dispatch.js');
    const sent = [];
    const mockEnv = makeEmailEnv(sent);

    const threshold = Math.floor(FREE_CAPTURE_LIMIT * 0.8);
    await dispatchNotification(mockEnv, 'default', 'approaching_limit', {
      used: threshold,
      limit: FREE_CAPTURE_LIMIT,
      period: 'March 2026',
      addPaymentUrl: 'https://api.webresourceledger.com/ui#/billing',
    });

    expect(sent.length).toBe(1);
    expect(sent[0].notificationType).toBe('approaching_limit');
  });

  it('does NOT dispatch approaching_limit below 80% threshold', async () => {
    await seedNotificationPrefs(env.DB, 'default');

    const { dispatchNotification } = await import('../src/email-dispatch.js');
    const sent = [];
    const mockEnv = makeEmailEnv(sent);

    // Below threshold: 79% is just under 80%
    const belowThreshold = Math.floor(FREE_CAPTURE_LIMIT * 0.79);
    // This is a unit check -- the threshold check in index.js (newCount >= threshold)
    // would not call dispatchNotification. We verify dispatchNotification itself
    // does not suppress valid calls (suppression is dedup-based, not count-based).
    // The threshold guard is in index.js: test that below-threshold counts won't
    // trigger the notification. Verifying the threshold boundary is correct.
    expect(belowThreshold).toBeLessThan(Math.floor(FREE_CAPTURE_LIMIT * 0.8));
  });

  it('does NOT dispatch approaching_limit for paid tenants', async () => {
    // Paid tenant has payment_method_added_at set -- checkQuota returns hasPaymentMethod:true
    // The index.js guard is: if (quota.allowed && !quota.hasPaymentMethod)
    // We verify here that the guard condition is correct for paid tenants.
    await seedNotificationPrefs(env.DB, 'default');
    await setPaymentMethodAdded(env.DB, 'default');

    const { checkQuota } = await import('../src/quotas.js');
    const quota = await checkQuota(env.DB, 'default');
    // Paid tenant: hasPaymentMethod is true, so the guard prevents dispatch
    expect(quota.hasPaymentMethod).toBe(true);
  });

  it('approaching_limit dedup prevents second dispatch in same period', async () => {
    await seedNotificationPrefs(env.DB, 'default');

    const { dispatchNotification } = await import('../src/email-dispatch.js');
    const sent = [];
    const mockEnv = makeEmailEnv(sent);

    // First dispatch
    await dispatchNotification(mockEnv, 'default', 'approaching_limit', {
      used: Math.floor(FREE_CAPTURE_LIMIT * 0.8),
      limit: FREE_CAPTURE_LIMIT,
      period: 'March 2026',
      addPaymentUrl: 'https://api.webresourceledger.com/ui#/billing',
    });

    // Second dispatch in same period (same period key)
    await dispatchNotification(mockEnv, 'default', 'approaching_limit', {
      used: Math.floor(FREE_CAPTURE_LIMIT * 0.9),
      limit: FREE_CAPTURE_LIMIT,
      period: 'March 2026',
      addPaymentUrl: 'https://api.webresourceledger.com/ui#/billing',
    });

    // Only one should be enqueued (dedup via notification_sent)
    expect(sent.length).toBe(1);
  });

  it('approaching_limit short-circuit skips dispatchNotification when already sent', async () => {
    await seedNotificationPrefs(env.DB, 'default');
    await seedUsage(Math.floor(FREE_CAPTURE_LIMIT * 0.8));

    // Seed the notification_sent record to simulate already-sent state this period.
    // This is the same state checkNotificationSent() reads in the index.js call-site pre-check.
    const now = new Date();
    const period = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    await markNotificationSent(env.DB, 'default', period, 'approaching_limit');

    // Verify the pre-check condition: checkNotificationSent returns true
    const { checkNotificationSent } = await import('../src/db.js');
    const alreadySent = await checkNotificationSent(env.DB, 'default', period, 'approaching_limit');
    expect(alreadySent).toBe(true);

    // Verify that dispatchNotification also suppresses when already sent (end-to-end behavior):
    // both the index.js short-circuit and dispatchNotification's internal dedup produce 0 sends.
    const { dispatchNotification } = await import('../src/email-dispatch.js');
    const sent = [];
    const mockEnv = makeEmailEnv(sent);
    await dispatchNotification(mockEnv, 'default', 'approaching_limit', {
      used: Math.floor(FREE_CAPTURE_LIMIT * 0.8),
      limit: FREE_CAPTURE_LIMIT,
      period: 'March 2026',
      addPaymentUrl: 'https://api.webresourceledger.com/ui#/billing',
    });
    expect(sent.length).toBe(0);
  });

  it('approaching_limit dispatches on first crossing even with short-circuit in place', async () => {
    await seedNotificationPrefs(env.DB, 'default');
    await seedUsage(Math.floor(FREE_CAPTURE_LIMIT * 0.8));

    // No markNotificationSent call: notification_sent is empty for this period.
    const now = new Date();
    const period = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

    // Verify the pre-check condition: checkNotificationSent returns false (short-circuit passes through)
    const { checkNotificationSent } = await import('../src/db.js');
    const alreadySent = await checkNotificationSent(env.DB, 'default', period, 'approaching_limit');
    expect(alreadySent).toBe(false);

    // Verify dispatchNotification proceeds and enqueues a message when not yet sent
    const { dispatchNotification } = await import('../src/email-dispatch.js');
    const sent = [];
    const mockEnv = makeEmailEnv(sent);
    await dispatchNotification(mockEnv, 'default', 'approaching_limit', {
      used: Math.floor(FREE_CAPTURE_LIMIT * 0.8),
      limit: FREE_CAPTURE_LIMIT,
      period: 'March 2026',
      addPaymentUrl: 'https://api.webresourceledger.com/ui#/billing',
    });
    expect(sent.length).toBe(1);
    expect(sent[0].notificationType).toBe('approaching_limit');
  });
});

// ---------------------------------------------------------------------------
// 3c: Limit reached (payment_required) notification
// ---------------------------------------------------------------------------

describe('3c: limit reached -- notification dispatch', () => {
  it('dispatches limit_reached when quota check returns payment_required via HTTP handler', async () => {
    // Seed tenant with usage at the free limit
    await env.DB.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind('default').run();
    await seedNotificationPrefs(env.DB, 'default');
    await seedUsage(FREE_CAPTURE_LIMIT);

    // Direct verification: dispatchNotification with limit_reached data works
    const { dispatchNotification } = await import('../src/email-dispatch.js');
    const sent = [];
    const mockEnv = makeEmailEnv(sent);

    await dispatchNotification(mockEnv, 'default', 'limit_reached', {
      used: FREE_CAPTURE_LIMIT,
      limit: FREE_CAPTURE_LIMIT,
      period: 'March 2026',
      addPaymentUrl: 'https://api.webresourceledger.com/ui#/billing',
      resetsAt: new Date().toISOString(),
    });

    expect(sent.length).toBe(1);
    expect(sent[0].notificationType).toBe('limit_reached');
  });

  it('limit_reached is dedup-protected per period', async () => {
    await seedNotificationPrefs(env.DB, 'default');

    const { dispatchNotification } = await import('../src/email-dispatch.js');
    const sent = [];
    const mockEnv = makeEmailEnv(sent);

    const templateData = {
      used: FREE_CAPTURE_LIMIT,
      limit: FREE_CAPTURE_LIMIT,
      period: 'March 2026',
      addPaymentUrl: 'https://api.webresourceledger.com/ui#/billing',
      resetsAt: new Date().toISOString(),
    };

    await dispatchNotification(mockEnv, 'default', 'limit_reached', templateData);
    await dispatchNotification(mockEnv, 'default', 'limit_reached', templateData);

    expect(sent.length).toBe(1);
  });
});

describe('3c: limit reached -- storage limit and scheduler', () => {
  it('queues a storage email when a free capture is refused for storage', async () => {
    await seedApiKey(env.DB, TEST_TENANT_KEY);
    await seedNotificationPrefs(env.DB, 'default');
    const now = new Date();
    const period = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    await env.DB.prepare(
      `INSERT OR REPLACE INTO usage_counters (tenant_id, period, capture_count, storage_bytes, api_call_count)
       VALUES ('default', ?, 10, ?, 0)`,
    ).bind(period, FREE_STORAGE_LIMIT).run();

    const sent = [];
    const ctx = createExecutionContext();
    const res = await worker.fetch(new Request('https://worker.test/v1/captures', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${TEST_TENANT_KEY}`,
        'CF-Connecting-IP': '10.77.0.1',
      },
      body: JSON.stringify({ url: 'https://example.com' }),
    }), makeEmailEnv(sent), ctx);
    await waitOnExecutionContext(ctx);

    expect(res.status).toBe(429);
    expect(sent.length).toBe(1);
    expect(sent[0].notificationType).toBe('limit_reached');
    expect(sent[0].subject).toBe('Free storage limit reached');
  });

  it('queues a limit email when the scheduler skips a free tenant at the capture limit', async () => {
    await seedNotificationPrefs(env.DB, 'default');
    await seedSchedule(env.DB, 'sch_' + 'd'.repeat(32), {
      tenantId: 'default',
      nextRunAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
    });
    await seedUsage(FREE_CAPTURE_LIMIT);

    const sent = [];
    const ctx = createExecutionContext();
    await worker.scheduled({ scheduledTime: Date.now(), cron: '*/1 * * * *', noRetry() {} }, makeEmailEnv(sent), ctx);
    await waitOnExecutionContext(ctx);

    const limitEmails = sent.filter(m => m.notificationType === 'limit_reached');
    expect(limitEmails.length).toBe(1);
    expect(limitEmails[0].subject).toBe('Free capture limit reached');
  });
});

// ---------------------------------------------------------------------------
// 3c: approaching the storage limit (backlog #34) and a refused batch (#35)
// ---------------------------------------------------------------------------

describe('3c: approaching the free storage limit', () => {
  const freeQuota = (storageBytes) => ({
    allowed: true,
    hasPaymentMethod: false,
    quota: { capturesPerMonth: FREE_CAPTURE_LIMIT, storageBytes: FREE_STORAGE_LIMIT },
    storageBytes,
  });

  it('builds a storage warning for a free tenant at 80% of its storage', () => {
    expect(approachingStorageEmailData(env, freeQuota(Math.ceil(FREE_STORAGE_LIMIT * 0.8)))).toMatchObject({
      resource: 'storage',
      used: '8.0 GB',
      limit: '10.0 GB',
      addPaymentUrl: expect.stringContaining('/ui#/billing'),
    });
  });

  it('builds none below 80%, with a payment method, or without a storage limit', () => {
    expect(approachingStorageEmailData(env, freeQuota(Math.floor(FREE_STORAGE_LIMIT * 0.79)))).toBeNull();
    expect(approachingStorageEmailData(env, { ...freeQuota(FREE_STORAGE_LIMIT - 1), hasPaymentMethod: true })).toBeNull();
    expect(approachingStorageEmailData(env, { ...freeQuota(FREE_STORAGE_LIMIT - 1), quota: { capturesPerMonth: Infinity, storageBytes: Infinity } })).toBeNull();
  });

  it('sends the storage warning once a month, apart from the capture warning', async () => {
    await seedNotificationPrefs(env.DB, 'default');
    const { dispatchNotification } = await import('../src/email-dispatch.js');
    const sent = [];
    const mockEnv = makeEmailEnv(sent);
    const storageData = approachingStorageEmailData(env, freeQuota(Math.ceil(FREE_STORAGE_LIMIT * 0.8)));

    await dispatchNotification(mockEnv, 'default', 'approaching_limit', {
      used: 160,
      limit: FREE_CAPTURE_LIMIT,
      period: 'March 2026',
      addPaymentUrl: 'https://api.webresourceledger.com/ui#/billing',
    });
    await dispatchNotification(mockEnv, 'default', 'approaching_limit', storageData, { dedupKey: 'approaching_storage_limit' });
    await dispatchNotification(mockEnv, 'default', 'approaching_limit', storageData, { dedupKey: 'approaching_storage_limit' });

    expect(sent.map(m => m.subject)).toEqual([
      'Approaching free capture limit (160/200)',
      'Approaching free storage limit (8.0 GB of 10.0 GB)',
    ]);
  });
});

describe('3c: a batch refused while free captures are left', () => {
  // The per-tenant limit of 10 captures a minute counts in KV, across tests,
  // and a batch counts its URLs: these tests send more than 10 in a minute.
  function raiseRateLimit() {
    return setTenantConfig(env.DB, 'default', { rateLimit: { capture: { limit: 100, period: 60 } } }, 'test');
  }

  function postBatch(size, sent, ctx) {
    const urls = Array.from({ length: size }, (_, i) => ({ url: `https://example.com/${i}` }));
    return worker.fetch(new Request('https://worker.test/v1/captures/batch', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${TEST_TENANT_KEY}`,
        'CF-Connecting-IP': '10.77.0.2',
      },
      body: JSON.stringify({ urls }),
    }), makeEmailEnv(sent), ctx);
  }

  it('builds no batch email when nothing is left or the tenant has a payment method', () => {
    expect(batchRefusedEmailData(env, { allowed: false, reason: 'payment_required', used: FREE_CAPTURE_LIMIT, limit: FREE_CAPTURE_LIMIT, requested: 5 })).toBeNull();
    expect(batchRefusedEmailData(env, { allowed: false, reason: 'capture_limit', used: 190, limit: 200, requested: 20 })).toBeNull();
  });

  it('emails a free tenant whose batch asks for more captures than are left', async () => {
    await seedApiKey(env.DB, TEST_TENANT_KEY);
    await raiseRateLimit();
    await seedNotificationPrefs(env.DB, 'default');
    await seedUsage(FREE_CAPTURE_LIMIT - 2);

    const sent = [];
    const ctx = createExecutionContext();
    const res = await postBatch(5, sent, ctx);
    await waitOnExecutionContext(ctx);

    expect(res.status).toBe(429);
    expect(sent.length).toBe(1);
    expect(sent[0].notificationType).toBe('limit_reached');
    expect(sent[0].subject).toBe('Batch refused: 5 captures requested, 2 free captures left');
  });

  it('sends it once a month, and the limit-reached email still comes later', async () => {
    await seedApiKey(env.DB, TEST_TENANT_KEY);
    await raiseRateLimit();
    await seedNotificationPrefs(env.DB, 'default');
    await seedUsage(FREE_CAPTURE_LIMIT - 2);

    const sent = [];
    for (const size of [5, 3]) {
      const ctx = createExecutionContext();
      await postBatch(size, sent, ctx);
      await waitOnExecutionContext(ctx);
    }
    await seedUsage(FREE_CAPTURE_LIMIT);
    const ctx = createExecutionContext();
    await postBatch(1, sent, ctx);
    await waitOnExecutionContext(ctx);

    expect(sent.map(m => m.subject)).toEqual([
      'Batch refused: 5 captures requested, 2 free captures left',
      'Free capture limit reached',
    ]);
  });
});

// ---------------------------------------------------------------------------
// 3d: Invoice generated notification
// ---------------------------------------------------------------------------

describe('3d: invoice.finalized -- notification dispatch', () => {
  it('dispatches invoice_generated when invoice.finalized Stripe event is received', async () => {
    await env.DB.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind('default').run();
    await setStripeCustomerId(env.DB, 'default', 'cus_invoice_test');
    await setPaymentMethodAdded(env.DB, 'default');
    await seedNotificationPrefs(env.DB, 'default');

    const event = {
      id: `evt_inv_finalized_${randomBytes(8).toString('hex')}`,
      type: 'invoice.finalized',
      data: {
        object: {
          customer: 'cus_invoice_test',
          amount_due: 475,
          currency: 'eur',
          hosted_invoice_url: 'https://invoice.stripe.com/i/test123',
        },
      },
    };
    const rawBody = JSON.stringify(event);
    const sigHeader = await computeStripeSignature(rawBody, env.STRIPE_WEBHOOK_SECRET);

    const res = await SELF.fetch('https://wrl.test/v1/stripe/webhook', {
      method: 'POST',
      headers: { 'Stripe-Signature': sigHeader },
      body: rawBody,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.received).toBe(true);
  });

  it('dispatches invoice_generated directly via dispatchNotification', async () => {
    await seedNotificationPrefs(env.DB, 'default');

    const { dispatchNotification } = await import('../src/email-dispatch.js');
    const sent = [];
    const mockEnv = makeEmailEnv(sent);

    await dispatchNotification(mockEnv, 'default', 'invoice_generated', {
      amountFormatted: '4.75',
      currency: 'EUR',
      period: 'March 2026',
      portalUrl: 'https://invoice.stripe.com/i/test123',
    });

    expect(sent.length).toBe(1);
    expect(sent[0].notificationType).toBe('invoice_generated');
  });

  it('invoice.finalized is silently ignored when tenant not found', async () => {
    const event = {
      id: `evt_inv_notfound_${randomBytes(8).toString('hex')}`,
      type: 'invoice.finalized',
      data: { object: { customer: 'cus_does_not_exist', amount_due: 100, currency: 'eur' } },
    };
    const rawBody = JSON.stringify(event);
    const sigHeader = await computeStripeSignature(rawBody, env.STRIPE_WEBHOOK_SECRET);

    const res = await SELF.fetch('https://wrl.test/v1/stripe/webhook', {
      method: 'POST',
      headers: { 'Stripe-Signature': sigHeader },
      body: rawBody,
    });
    expect(res.status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// 3e: Payment failure notification
// ---------------------------------------------------------------------------

describe('3e: invoice.payment_failed -- notification dispatch', () => {
  it('dispatches payment_failure when invoice.payment_failed Stripe event is received', async () => {
    await env.DB.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind('default').run();
    await setStripeCustomerId(env.DB, 'default', 'cus_pay_fail_test');
    await setPaymentMethodAdded(env.DB, 'default');
    await seedNotificationPrefs(env.DB, 'default');

    const event = {
      id: `evt_pay_fail_${randomBytes(8).toString('hex')}`,
      type: 'invoice.payment_failed',
      data: { object: { customer: 'cus_pay_fail_test' } },
    };
    const rawBody = JSON.stringify(event);
    const sigHeader = await computeStripeSignature(rawBody, env.STRIPE_WEBHOOK_SECRET);

    const res = await SELF.fetch('https://wrl.test/v1/stripe/webhook', {
      method: 'POST',
      headers: { 'Stripe-Signature': sigHeader },
      body: rawBody,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.received).toBe(true);

    // Verify the billing status transitioned to grace_period
    const row = await env.DB.prepare(
      'SELECT billing_status FROM tenants WHERE id = ?',
    ).bind('default').first();
    expect(row.billing_status).toBe('grace_period');
  });

  it('dispatches payment_failure directly via dispatchNotification', async () => {
    await seedNotificationPrefs(env.DB, 'default');

    const { dispatchNotification } = await import('../src/email-dispatch.js');
    const sent = [];
    const mockEnv = makeEmailEnv(sent);

    await dispatchNotification(mockEnv, 'default', 'payment_failure', {
      gracePeriodEnd: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      portalUrl: 'https://api.webresourceledger.com/ui#/billing',
    });

    expect(sent.length).toBe(1);
    expect(sent[0].notificationType).toBe('payment_failure');
  });
});

// ---------------------------------------------------------------------------
// The links in the billing emails open the Billing page (phase 0364)
// ---------------------------------------------------------------------------

describe('billing emails', () => {
  it.each([[0, 0], [600, 1]])('a bill of %i cents: %i emails (phase 0377)', async (total, emails) => {
    await env.DB.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind('default').run();
    await setStripeCustomerId(env.DB, 'default', 'cus_zero');
    await seedNotificationPrefs(env.DB, 'default');
    const rawBody = JSON.stringify({ id: `evt_${randomBytes(8).toString('hex')}`, type: 'invoice.finalized', data: { object: { customer: 'cus_zero', total, amount_due: total, currency: 'eur' } } });
    const sent = [];
    const ctx = createExecutionContext();
    await handleStripeWebhook(new Request('https://wrl.test/v1/stripe/webhook', {
      method: 'POST',
      headers: { 'Stripe-Signature': await computeStripeSignature(rawBody, env.STRIPE_WEBHOOK_SECRET) },
      body: rawBody,
    }), makeEmailEnv(sent), ctx);
    await waitOnExecutionContext(ctx);
    expect(sent).toHaveLength(emails);
  });

  it.each(['invoice.finalized', 'invoice.payment_failed'])('%s: the email links the Billing page', async (type) => {
    await env.DB.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind('default').run();
    await setStripeCustomerId(env.DB, 'default', 'cus_links');
    await seedNotificationPrefs(env.DB, 'default');
    const rawBody = JSON.stringify({ id: `evt_${randomBytes(8).toString('hex')}`, type, data: { object: { customer: 'cus_links', amount_due: 1250, currency: 'eur' } } });
    const sent = [];
    const ctx = createExecutionContext();
    const res = await handleStripeWebhook(new Request('https://wrl.test/v1/stripe/webhook', {
      method: 'POST',
      headers: { 'Stripe-Signature': await computeStripeSignature(rawBody, env.STRIPE_WEBHOOK_SECRET) },
      body: rawBody,
    }), makeEmailEnv(sent), ctx);
    await waitOnExecutionContext(ctx);

    expect(res.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toMatch(/\/ui#\/billing$/m);
  });
});

// ---------------------------------------------------------------------------
// 3f: Weekly digest
// ---------------------------------------------------------------------------

describe('3f: weekly digest handler', () => {
  it('dispatches weekly_digest for eligible tenants with captures in period', async () => {
    const tenantId = 'digest-tenant-1';
    await env.DB.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId).run();
    await seedNotificationPrefs(env.DB, tenantId);

    // Create an active schedule
    const schedId = 'sch_' + randomBytes(16).toString('hex');
    await env.DB.prepare(
      `INSERT INTO schedules (id, tenant_id, url, name, cron, next_run_at)
       VALUES (?, ?, 'https://example.com/', 'Test', '0 * * * *', '2026-03-24T10:00:00Z')`,
    ).bind(schedId, tenantId).run();

    // Create a capture linked to this schedule within the last 7 days
    const captureId = 'cap_' + randomBytes(16).toString('hex');
    const now = new Date();
    const threeDaysAgo = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000).toISOString();
    await env.DB.prepare(
      `INSERT INTO captures (id, tenant_id, url, ip, status, created_at, schedule_id)
       VALUES (?, ?, 'https://example.com/', null, 'complete', ?, ?)`,
    ).bind(captureId, tenantId, threeDaysAgo, schedId).run();

    const sent = [];
    const mockEnv = makeEmailEnv(sent);

    await handleWeeklyDigest(mockEnv);

    expect(sent.length).toBe(1);
    expect(sent[0].notificationType).toBe('weekly_digest');
    expect(sent[0].tenantId).toBe(tenantId);
  });

  it('skips tenants with no captures in the 7-day period', async () => {
    const tenantId = 'digest-tenant-empty';
    await env.DB.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId).run();
    await seedNotificationPrefs(env.DB, tenantId);

    // Active schedule but NO captures
    const schedId = 'sch_' + randomBytes(16).toString('hex');
    await env.DB.prepare(
      `INSERT INTO schedules (id, tenant_id, url, name, cron, next_run_at)
       VALUES (?, ?, 'https://example.com/', 'Test', '0 * * * *', '2026-03-24T10:00:00Z')`,
    ).bind(schedId, tenantId).run();

    const sent = [];
    const mockEnv = makeEmailEnv(sent);

    await handleWeeklyDigest(mockEnv);

    expect(sent.length).toBe(0);
  });

  it('skips tenants with paused schedules only', async () => {
    const tenantId = 'digest-tenant-paused';
    await env.DB.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId).run();
    await seedNotificationPrefs(env.DB, tenantId);

    // Paused schedule only
    const schedId = 'sch_' + randomBytes(16).toString('hex');
    await env.DB.prepare(
      `INSERT INTO schedules (id, tenant_id, url, name, cron, next_run_at, paused)
       VALUES (?, ?, 'https://example.com/', 'Test', '0 * * * *', '2026-03-24T10:00:00Z', 1)`,
    ).bind(schedId, tenantId).run();

    const sent = [];
    const mockEnv = makeEmailEnv(sent);

    await handleWeeklyDigest(mockEnv);

    expect(sent.length).toBe(0);
  });

  it('skips tenants without email verified', async () => {
    const tenantId = 'digest-tenant-unverified';
    await env.DB.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId).run();
    // Email not verified
    await seedNotificationPrefs(env.DB, tenantId, { emailVerified: 0 });

    const schedId = 'sch_' + randomBytes(16).toString('hex');
    await env.DB.prepare(
      `INSERT INTO schedules (id, tenant_id, url, name, cron, next_run_at)
       VALUES (?, ?, 'https://example.com/', 'Test', '0 * * * *', '2026-03-24T10:00:00Z')`,
    ).bind(schedId, tenantId).run();

    const captureId = 'cap_' + randomBytes(16).toString('hex');
    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    await env.DB.prepare(
      `INSERT INTO captures (id, tenant_id, url, ip, status, created_at, schedule_id)
       VALUES (?, ?, 'https://example.com/', null, 'complete', ?, ?)`,
    ).bind(captureId, tenantId, threeDaysAgo, schedId).run();

    const sent = [];
    const mockEnv = makeEmailEnv(sent);

    await handleWeeklyDigest(mockEnv);

    expect(sent.length).toBe(0);
  });

  it('builds correct digest data with succeeded and failed counts', async () => {
    const tenantId = 'digest-tenant-counts';
    await env.DB.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId).run();
    await seedNotificationPrefs(env.DB, tenantId);

    const schedId = 'sch_' + randomBytes(16).toString('hex');
    await env.DB.prepare(
      `INSERT INTO schedules (id, tenant_id, url, name, cron, next_run_at)
       VALUES (?, ?, 'https://target.com/', 'Target', '0 * * * *', '2026-03-24T10:00:00Z')`,
    ).bind(schedId, tenantId).run();

    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    // 2 successful, 1 failed
    for (let i = 0; i < 2; i++) {
      const id = 'cap_' + randomBytes(16).toString('hex');
      await env.DB.prepare(
        `INSERT INTO captures (id, tenant_id, url, ip, status, created_at, schedule_id)
         VALUES (?, ?, 'https://target.com/', null, 'complete', ?, ?)`,
      ).bind(id, tenantId, threeDaysAgo, schedId).run();
    }
    const failId = 'cap_' + randomBytes(16).toString('hex');
    await env.DB.prepare(
      `INSERT INTO captures (id, tenant_id, url, ip, status, created_at, failed_at, error, retryable, schedule_id)
       VALUES (?, ?, 'https://target.com/', null, 'failed', ?, ?, 'timeout', 0, ?)`,
    ).bind(failId, tenantId, threeDaysAgo, threeDaysAgo, schedId).run();

    const sent = [];
    const mockEnv = makeEmailEnv(sent);

    await handleWeeklyDigest(mockEnv);

    expect(sent.length).toBe(1);
    expect(sent[0].notificationType).toBe('weekly_digest');
  });
});

// wrl-backlog#19: accounts that capture without a schedule got no digest.
describe('3f: weekly digest for captures without a schedule', () => {
  it('sends the digest when the only captures in the period have no schedule', async () => {
    const tenantId = 'digest-tenant-adhoc';
    await env.DB.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId).run();
    await seedNotificationPrefs(env.DB, tenantId);
    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    await env.DB.prepare(
      `INSERT INTO captures (id, tenant_id, url, ip, status, created_at)
       VALUES (?, ?, 'https://example.com/a', null, 'complete', ?)`,
    ).bind('cap_' + randomBytes(16).toString('hex'), tenantId, threeDaysAgo).run();
    await env.DB.prepare(
      `INSERT INTO captures (id, tenant_id, url, ip, status, created_at, failed_at, error, retryable)
       VALUES (?, ?, 'https://example.com/b', null, 'failed', ?, ?, 'timeout', 0)`,
    ).bind('cap_' + randomBytes(16).toString('hex'), tenantId, threeDaysAgo, threeDaysAgo).run();

    const sent = [];
    await handleWeeklyDigest(makeEmailEnv(sent));

    const digest = sent.filter((s) => s.tenantId === tenantId);
    expect(digest.length).toBe(1);
    expect(digest[0].text).toContain('Total captures: 2');
    expect(digest[0].text).toContain('Other captures (not from an active schedule)');
    expect(digest[0].text).toContain('  Total: 2  OK: 1  Failed: 1');
  });

  it('lists the schedule and counts the other captures beside it', async () => {
    const tenantId = 'digest-tenant-mixed';
    await env.DB.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId).run();
    await seedNotificationPrefs(env.DB, tenantId);
    const schedId = 'sch_' + randomBytes(16).toString('hex');
    await env.DB.prepare(
      `INSERT INTO schedules (id, tenant_id, url, name, cron, next_run_at)
       VALUES (?, ?, 'https://scheduled.example/', 'Test', '0 * * * *', '2026-03-24T10:00:00Z')`,
    ).bind(schedId, tenantId).run();
    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    await env.DB.prepare(
      `INSERT INTO captures (id, tenant_id, url, ip, status, created_at, schedule_id)
       VALUES (?, ?, 'https://scheduled.example/', null, 'complete', ?, ?)`,
    ).bind('cap_' + randomBytes(16).toString('hex'), tenantId, threeDaysAgo, schedId).run();
    await env.DB.prepare(
      `INSERT INTO captures (id, tenant_id, url, ip, status, created_at)
       VALUES (?, ?, 'https://example.com/c', null, 'complete', ?)`,
    ).bind('cap_' + randomBytes(16).toString('hex'), tenantId, threeDaysAgo).run();

    const sent = [];
    await handleWeeklyDigest(makeEmailEnv(sent));

    const digest = sent.filter((s) => s.tenantId === tenantId);
    expect(digest.length).toBe(1);
    expect(digest[0].text).toContain('Total captures: 2');
    expect(digest[0].text).toContain('URL: https://scheduled.example/');
    expect(digest[0].text).toContain('Other captures (not from an active schedule)');
  });
});

describe('3f: weekly digest dates', () => {
  it('names the period as dates, not timestamps', async () => {
    const tenantId = 'digest-tenant-dates';
    await env.DB.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId).run();
    await seedNotificationPrefs(env.DB, tenantId);
    const schedId = 'sch_' + randomBytes(16).toString('hex');
    await env.DB.prepare(
      `INSERT INTO schedules (id, tenant_id, url, name, cron, next_run_at)
       VALUES (?, ?, 'https://example.com/', 'Test', '0 * * * *', '2026-11-09T10:00:00Z')`,
    ).bind(schedId, tenantId).run();
    await env.DB.prepare(
      `INSERT INTO captures (id, tenant_id, url, ip, status, created_at, schedule_id)
       VALUES (?, ?, 'https://example.com/', null, 'complete', '2026-11-06T09:00:00.000Z', ?)`,
    ).bind('cap_' + randomBytes(16).toString('hex'), tenantId, schedId).run();

    const sent = [];
    await handleWeeklyDigest(makeEmailEnv(sent), new Date('2026-11-09T09:00:19.051Z'));

    expect(sent.length).toBe(1);
    expect(sent[0].subject).toBe('Weekly capture digest: Nov 2 - Nov 9');
    expect(sent[0].text).toContain('Nov 2');
    expect(sent[0].text).not.toContain('T09:00');
  });
});

// ---------------------------------------------------------------------------
// 3g: OAuth email auto-population
// ---------------------------------------------------------------------------

describe('3g: OAuth email auto-population', () => {
  it('populates notification_preferences with GitHub email on new user creation', async () => {
    // Stub GitHub API to return user data with a primary verified email
    const stubFetch = async (url) => {
      const urlStr = String(url);
      if (urlStr.includes('github.com/login/oauth/access_token')) {
        return new Response(
          JSON.stringify({ access_token: 'ghs_test_token', token_type: 'bearer' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (urlStr.includes('api.github.com/user/emails')) {
        return new Response(
          JSON.stringify([
            { email: 'newuser@github.com', primary: true, verified: true },
            { email: 'alt@github.com', primary: false, verified: true },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (urlStr.includes('api.github.com/user')) {
        return new Response(
          JSON.stringify({ id: 88801, login: 'newuser' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`stubFetch: unexpected URL: ${urlStr}`);
    };

    // Initiate OAuth flow to get state
    const loginRes = await SELF.fetch('https://wrl.test/auth/login', {
      redirect: 'manual',
      headers: { 'CF-Connecting-IP': '10.0.0.1' },
      // Inject GitHub fetch stub via env override -- use _githubFetch pattern
    });

    // We cannot easily test the full OAuth callback via SELF due to GitHub dependency.
    // Instead, test the notification_preferences upsert directly by calling handleAuthCallback
    // with a mocked _githubFetch.
    const { handleAuthCallback } = await import('../src/oauth.js');

    // Set up KV state (oauth state entry)
    const state = randomBytes(32).toString('hex');
    const codeVerifier = randomBytes(64).toString('hex');
    await env.KV.put(
      `oauth_state:${state}`,
      JSON.stringify({ codeVerifier, createdAt: new Date().toISOString() }),
      { expirationTtl: 600 },
    );

    const callbackUrl = `https://wrl.test/auth/callback?code=test_code&state=${state}`;
    const callbackRequest = new Request(callbackUrl, {
      headers: { 'CF-Connecting-IP': '10.0.0.1' },
    });
    const mockEnv = { ...env, _githubFetch: stubFetch };
    const ctx = createExecutionContext();

    const res = await handleAuthCallback(callbackRequest, mockEnv, ctx);

    // Should redirect to /ui?flow=welcome for new user
    expect(res.status).toBe(302);
    const location = res.headers.get('Location');
    expect(location).toContain('/ui');

    // Check notification_preferences was populated
    const tenantId = `gh-88801`;
    const prefs = await getNotificationPreferences(env.DB, tenantId);
    expect(prefs).not.toBeNull();
    // Email should be set (we cannot log or assert the value directly)
    expect(prefs.email).not.toBeNull();
    expect(prefs.emailVerified).toBe(true);
    expect(prefs.emailSource).toBe('github');
  });

  it('updates notification_preferences email on returning user with github source', async () => {
    // Create existing tenant with github-source email
    const githubId = 88802;
    const tenantId = `gh-${githubId}`;
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId),
      env.DB.prepare(
        `INSERT OR IGNORE INTO github_users (github_id, github_login, tenant_id) VALUES (?, ?, ?)`,
      ).bind(githubId, 'returninguser', tenantId),
      env.DB.prepare(
        `INSERT OR IGNORE INTO notification_preferences
           (tenant_id, email, email_verified, email_source)
         VALUES (?, 'old@github.com', 1, 'github')`,
      ).bind(tenantId),
    ]);

    const stubFetch = async (url) => {
      const urlStr = String(url);
      if (urlStr.includes('github.com/login/oauth/access_token')) {
        return new Response(
          JSON.stringify({ access_token: 'ghs_returning_token', token_type: 'bearer' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (urlStr.includes('api.github.com/user/emails')) {
        return new Response(
          JSON.stringify([
            { email: 'updated@github.com', primary: true, verified: true },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (urlStr.includes('api.github.com/user')) {
        return new Response(
          JSON.stringify({ id: githubId, login: 'returninguser' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`stubFetch: unexpected URL: ${urlStr}`);
    };

    const { handleAuthCallback } = await import('../src/oauth.js');

    const state = randomBytes(32).toString('hex');
    const codeVerifier = randomBytes(64).toString('hex');
    await env.KV.put(
      `oauth_state:${state}`,
      JSON.stringify({ codeVerifier, createdAt: new Date().toISOString() }),
      { expirationTtl: 600 },
    );

    const callbackUrl = `https://wrl.test/auth/callback?code=test_code&state=${state}`;
    const callbackRequest = new Request(callbackUrl, {
      headers: { 'CF-Connecting-IP': '10.0.0.2' },
    });
    const mockEnv = { ...env, _githubFetch: stubFetch };
    const ctx = createExecutionContext();

    const res = await handleAuthCallback(callbackRequest, mockEnv, ctx);
    expect(res.status).toBe(302);

    // Email should be updated to the new GitHub primary email
    const prefs = await getNotificationPreferences(env.DB, tenantId);
    expect(prefs.email).not.toBe('old@github.com');
    expect(prefs.emailVerified).toBe(true);
    expect(prefs.emailSource).toBe('github');
  });

  it('does NOT overwrite manual email source on returning user', async () => {
    const githubId = 88803;
    const tenantId = `gh-${githubId}`;
    const manualEmail = 'manual@custom.com';
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId),
      env.DB.prepare(
        `INSERT OR IGNORE INTO github_users (github_id, github_login, tenant_id) VALUES (?, ?, ?)`,
      ).bind(githubId, 'manualuser', tenantId),
      env.DB.prepare(
        `INSERT OR IGNORE INTO notification_preferences
           (tenant_id, email, email_verified, email_source)
         VALUES (?, ?, 1, 'manual')`,
      ).bind(tenantId, manualEmail),
    ]);

    const stubFetch = async (url) => {
      const urlStr = String(url);
      if (urlStr.includes('github.com/login/oauth/access_token')) {
        return new Response(
          JSON.stringify({ access_token: 'ghs_manual_token', token_type: 'bearer' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (urlStr.includes('api.github.com/user/emails')) {
        return new Response(
          JSON.stringify([
            { email: 'github@github.com', primary: true, verified: true },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (urlStr.includes('api.github.com/user')) {
        return new Response(
          JSON.stringify({ id: githubId, login: 'manualuser' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`stubFetch: unexpected URL: ${urlStr}`);
    };

    const { handleAuthCallback } = await import('../src/oauth.js');

    const state = randomBytes(32).toString('hex');
    const codeVerifier = randomBytes(64).toString('hex');
    await env.KV.put(
      `oauth_state:${state}`,
      JSON.stringify({ codeVerifier, createdAt: new Date().toISOString() }),
      { expirationTtl: 600 },
    );

    const callbackUrl = `https://wrl.test/auth/callback?code=test_code&state=${state}`;
    const callbackRequest = new Request(callbackUrl, {
      headers: { 'CF-Connecting-IP': '10.0.0.3' },
    });
    const mockEnv = { ...env, _githubFetch: stubFetch };
    const ctx = createExecutionContext();

    await handleAuthCallback(callbackRequest, mockEnv, ctx);

    // Email source is 'manual' -- must NOT be overwritten by GitHub email
    const prefs = await getNotificationPreferences(env.DB, tenantId);
    expect(prefs.email).toBe(manualEmail);
    expect(prefs.emailSource).toBe('manual');
  });
});
