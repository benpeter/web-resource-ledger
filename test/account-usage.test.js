// tva
// Integration tests for GET /v1/account/usage endpoint.
// Uses SELF.fetch() -- requests go through the real worker.
// D1 is real (miniflare-backed). Session auth via createTestSession().

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { cleanDb, createTestSession, seedApiKey, seedUsageCounter } from './fixtures.js';
import { FREE_CAPTURE_LIMIT, FREE_STORAGE_LIMIT } from '../src/quotas.js';
import { computePeriod } from '../src/db.js';
import { setPaymentMethodAdded, setStripeCustomerId } from '../src/db.js';

const USAGE_URL = 'https://worker.test/v1/account/usage';

let ipCounter = 200; // Distinct range from other test files
function nextIp() {
  return `10.0.2.${ipCounter++}`;
}

/**
 * Create a test session with ToS accepted.
 * All /v1/account/* routes except /tos require tosAcceptedAt.
 */
async function createTosSession(overrides = {}) {
  const session = await createTestSession(env.DB, env, overrides);
  // Mark ToS as accepted in github_users so the session gate lets us through
  await env.DB.prepare(
    "UPDATE github_users SET tos_accepted_at = '2026-01-01T00:00:00.000Z', tos_version = '1.0' WHERE github_id = ?",
  ).bind(session.githubId).run();
  return session;
}

beforeEach(async () => {
  await cleanDb(env.DB);
});

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

describe('GET /v1/account/usage -- auth', () => {
  const ip = nextIp();

  it('returns 401 without a session cookie', async () => {
    const res = await SELF.fetch(USAGE_URL, {
      headers: { 'CF-Connecting-IP': ip },
    });
    expect(res.status).toBe(401);
  });

  it('returns 401 with a malformed session cookie', async () => {
    const res = await SELF.fetch(USAGE_URL, {
      headers: {
        Cookie: '__Host-wrl_session=notvalid',
        'CF-Connecting-IP': ip,
      },
    });
    expect(res.status).toBe(401);
  });

  it('returns 200 with a valid session cookie', async () => {
    const { cookie } = await createTosSession();
    const res = await SELF.fetch(USAGE_URL, {
      headers: {
        Cookie: cookie,
        'CF-Connecting-IP': ip,
      },
    });
    expect(res.status).toBe(200);
  });

  it('returns 200 with an API key that has the read scope', async () => {
    const rawKey = 'wrl_live_' + 'u'.repeat(43);
    await seedApiKey(env.DB, rawKey, { tenantId: 'usage-key-tenant', scopes: ['read'] });
    await seedUsageCounter(env.DB, { tenantId: 'usage-key-tenant', period: computePeriod(), captureCount: 7 });

    const res = await SELF.fetch(USAGE_URL, {
      headers: {
        Authorization: `Bearer ${rawKey}`,
        'CF-Connecting-IP': ip,
      },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.tenantId).toBe('usage-key-tenant');
    expect(body.captures.used).toBe(7);
  });

  it('returns 403 with an API key that lacks the read scope', async () => {
    const rawKey = 'wrl_live_' + 'v'.repeat(43);
    await seedApiKey(env.DB, rawKey, { tenantId: 'usage-key-tenant', scopes: ['admin'] });

    const res = await SELF.fetch(USAGE_URL, {
      headers: {
        Authorization: `Bearer ${rawKey}`,
        'CF-Connecting-IP': ip,
      },
    });
    expect(res.status).toBe(403);
  });

  it('returns 401 with an unknown API key', async () => {
    const res = await SELF.fetch(USAGE_URL, {
      headers: {
        Authorization: `Bearer wrl_live_${'w'.repeat(43)}`,
        'CF-Connecting-IP': ip,
      },
    });
    expect(res.status).toBe(401);
  });

  it('names the scopes of the key, and none for a signed-in browser', async () => {
    const rawKey = 'wrl_live_' + 'r'.repeat(43);
    await seedApiKey(env.DB, rawKey, { tenantId: 'usage-key-tenant', scopes: ['read'] });
    const byKey = await SELF.fetch(USAGE_URL, { headers: { Authorization: `Bearer ${rawKey}`, 'CF-Connecting-IP': ip } });
    expect((await byKey.json()).keyScopes).toEqual(['read']);
    const { cookie } = await createTosSession();
    const bySession = await SELF.fetch(USAGE_URL, { headers: { Cookie: cookie, 'CF-Connecting-IP': ip } });
    expect((await bySession.json()).keyScopes).toBeNull();
  });

  it('still refuses API keys on the other account routes', async () => {
    const rawKey = 'wrl_live_' + 'x'.repeat(43);
    await seedApiKey(env.DB, rawKey, { tenantId: 'usage-key-tenant', scopes: ['capture', 'read'] });

    const res = await SELF.fetch('https://worker.test/v1/account/keys', {
      headers: {
        Authorization: `Bearer ${rawKey}`,
        'CF-Connecting-IP': ip,
      },
    });
    expect(res.status).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// Response shape
// ---------------------------------------------------------------------------

describe('GET /v1/account/usage -- response shape', () => {
  const ip = nextIp();

  it('returns correct Content-Type', async () => {
    const { cookie } = await createTosSession();
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    expect(res.headers.get('Content-Type')).toContain('application/json');
  });

  it('returns Cache-Control: private, no-store', async () => {
    const { cookie } = await createTosSession();
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('response body has exactly the expected top-level fields', async () => {
    const { cookie } = await createTosSession();
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(
      ['billing', 'billingStatus', 'captures', 'gracePeriodEnd', 'hasBillingPortal', 'hasPaymentMethod', 'keyScopes', 'period', 'planEndsAt', 'qualifiedTimestamps', 'resetsAt', 'storageBytes', 'tenantId'].sort(),
    );
    expect(body.hasBillingPortal).toBe(false);
  });

  it('captures object has used, limit, remaining fields', async () => {
    const { cookie } = await createTosSession();
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const { captures } = await res.json();
    expect(typeof captures.used).toBe('number');
    expect(typeof captures.limit).toBe('number');
    expect(typeof captures.remaining).toBe('number');
  });

  it('storageBytes object has used, limit, remaining fields', async () => {
    const { cookie } = await createTosSession();
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const { storageBytes } = await res.json();
    expect(typeof storageBytes.used).toBe('number');
    expect(typeof storageBytes.limit).toBe('number');
    expect(typeof storageBytes.remaining).toBe('number');
  });

  it('resetsAt is a valid ISO 8601 timestamp', async () => {
    const { cookie } = await createTosSession();
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const { resetsAt } = await res.json();
    expect(new Date(resetsAt).toISOString()).toBe(resetsAt);
  });
});

// ---------------------------------------------------------------------------
// Billing status display
// ---------------------------------------------------------------------------

describe('GET /v1/account/usage -- billing status', () => {
  const ip = nextIp();

  it('free tenant (no payment method) shows billingStatus "free"', async () => {
    const { cookie } = await createTosSession();
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const body = await res.json();
    expect(body.billingStatus).toBe('free');
    expect(body.hasPaymentMethod).toBe(false);
  });

  it('does not expose internal tier name in the response', async () => {
    const { cookie } = await createTosSession();
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const body = await res.json();
    expect(Object.keys(body)).not.toContain('tier');
    expect(Object.keys(body)).not.toContain('tierDisplay');
  });

  it('captures.limit equals free tier quota for free tenant', async () => {
    const { cookie } = await createTosSession();
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const body = await res.json();
    expect(body.captures.limit).toBe(FREE_CAPTURE_LIMIT);
  });

  it('storageBytes.limit equals free tier quota for free tenant', async () => {
    const { cookie } = await createTosSession();
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const body = await res.json();
    expect(body.storageBytes.limit).toBe(FREE_STORAGE_LIMIT);
  });

  it('paid tenant shows billingStatus "active" with null limits (unlimited)', async () => {
    const { cookie, tenantId } = await createTosSession();
    await setPaymentMethodAdded(env.DB, tenantId);

    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const body = await res.json();
    expect(body.billingStatus).toBe('active');
    expect(body.hasPaymentMethod).toBe(true);
    // Paid tenants have unlimited captures -- limit and remaining are null
    expect(body.captures.limit).toBeNull();
    expect(body.captures.remaining).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Zero usage
// ---------------------------------------------------------------------------

describe('GET /v1/account/usage -- zero usage', () => {
  const ip = nextIp();

  it('returns 0 for captures.used when tenant has no usage row', async () => {
    const { cookie } = await createTosSession();
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const body = await res.json();
    expect(body.captures.used).toBe(0);
    expect(body.storageBytes.used).toBe(0);
  });

  it('remaining equals limit when usage is zero', async () => {
    const { cookie } = await createTosSession();
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const body = await res.json();
    expect(body.captures.remaining).toBe(body.captures.limit);
    expect(body.storageBytes.remaining).toBe(body.storageBytes.limit);
  });
});

// ---------------------------------------------------------------------------
// Usage data -- non-zero
// ---------------------------------------------------------------------------

describe('GET /v1/account/usage -- usage data', () => {
  const ip = nextIp();

  it('returns seeded usage for current period', async () => {
    const { cookie, tenantId } = await createTosSession();
    const period = computePeriod();

    await seedUsageCounter(env.DB, {
      tenantId,
      period,
      captureCount: 42,
      storageBytes: 123456,
    });

    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const body = await res.json();
    expect(body.captures.used).toBe(42);
    expect(body.storageBytes.used).toBe(123456);
    expect(body.period).toBe(period);
  });

  it('remaining is correctly computed as limit minus used', async () => {
    const { cookie, tenantId } = await createTosSession();
    const period = computePeriod();

    await seedUsageCounter(env.DB, { tenantId, period, captureCount: 30, storageBytes: 0 });

    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const body = await res.json();
    expect(body.captures.remaining).toBe(FREE_CAPTURE_LIMIT - 30);
  });

  it('remaining is 0 (not negative) when usage exceeds the limit', async () => {
    const { cookie, tenantId } = await createTosSession();
    const period = computePeriod();

    // Seed usage beyond the free tier capture limit
    const overLimit = FREE_CAPTURE_LIMIT + 10;
    await seedUsageCounter(env.DB, { tenantId, period, captureCount: overLimit });

    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const body = await res.json();
    expect(body.captures.remaining).toBe(0);
  });

  it('storageBytes.remaining is 0 (not negative) when at storage limit', async () => {
    const { cookie, tenantId } = await createTosSession();
    const period = computePeriod();

    await seedUsageCounter(env.DB, {
      tenantId,
      period,
      storageBytes: FREE_STORAGE_LIMIT,
    });

    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const body = await res.json();
    expect(body.storageBytes.remaining).toBe(0);
    // used and limit should still be accurate
    expect(body.storageBytes.used).toBe(FREE_STORAGE_LIMIT);
    expect(body.storageBytes.limit).toBe(FREE_STORAGE_LIMIT);
  });

  it('tenantId in response matches the session tenant', async () => {
    const { cookie, tenantId } = await createTosSession();
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const body = await res.json();
    expect(body.tenantId).toBe(tenantId);
  });

  it('period in response is current YYYY-MM period', async () => {
    const { cookie } = await createTosSession();
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const body = await res.json();
    expect(body.period).toBe(computePeriod());
  });
});

// ---------------------------------------------------------------------------
// resetsAt
// ---------------------------------------------------------------------------

describe('GET /v1/account/usage -- resetsAt', () => {
  const ip = nextIp();

  it('resetsAt is the first of next month at UTC midnight', async () => {
    const { cookie } = await createTosSession();
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const body = await res.json();
    const d = new Date(body.resetsAt);
    expect(d.getUTCDate()).toBe(1);
    expect(d.getUTCHours()).toBe(0);
    expect(d.getUTCMinutes()).toBe(0);
    expect(d.getUTCSeconds()).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Billing data
// ---------------------------------------------------------------------------

describe('GET /v1/account/usage -- billing data', () => {
  const ip = nextIp();
  const period = computePeriod();

  it('free tenant with 0 captures: amount 0, tier_0, threshold not met', async () => {
    const { cookie } = await createTosSession();
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const { billing } = await res.json();
    expect(billing.currentCharges.amount).toBe(0);
    expect(billing.currentCharges.currency).toBe('EUR');
    expect(billing.tier.id).toBe('tier_0');
    expect(billing.invoiceThreshold.met).toBe(false);
  });

  it('free tenant with 150 captures: amount 0, tier_0, threshold not met', async () => {
    const { cookie, tenantId } = await createTosSession();
    await seedUsageCounter(env.DB, { tenantId, period, captureCount: 150 });
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const { billing } = await res.json();
    expect(billing.currentCharges.amount).toBe(0);
    expect(billing.tier.id).toBe('tier_0');
    expect(billing.invoiceThreshold.met).toBe(false);
  });

  it('paid tenant with 250 captures: amount 2.50, tier_1, threshold not met', async () => {
    const { cookie, tenantId } = await createTosSession();
    await setStripeCustomerId(env.DB, tenantId, 'cus_billing_250');
    await setPaymentMethodAdded(env.DB, tenantId);
    await seedUsageCounter(env.DB, { tenantId, period, captureCount: 250 });
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const { billing } = await res.json();
    // tiers 1-200 free (tier_0), 201-250 = 50 * 0.05 = 2.50
    expect(billing.currentCharges.amount).toBe(2.50);
    expect(billing.currentCharges.currency).toBe('EUR');
    expect(billing.tier.id).toBe('tier_1');
    expect(billing.invoiceThreshold.met).toBe(false);
  });

  it('paid tenant with 10500 captures: amount 507.50, tier_2, threshold met', async () => {
    const { cookie, tenantId } = await createTosSession();
    await setStripeCustomerId(env.DB, tenantId, 'cus_billing_10500');
    await setPaymentMethodAdded(env.DB, tenantId);
    await seedUsageCounter(env.DB, { tenantId, period, captureCount: 10500 });
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const { billing } = await res.json();
    // 1-200 free, 201-10000 = 9800 * 0.05 = 490, 10001-10500 = 500 * 0.035 = 17.50
    // total = 507.50
    expect(billing.currentCharges.amount).toBe(507.50);
    expect(billing.tier.id).toBe('tier_2');
    expect(billing.invoiceThreshold.met).toBe(true);
  });

  it('billing.tiers is always an array of 4 tiers', async () => {
    const { cookie } = await createTosSession();
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const { billing } = await res.json();
    expect(Array.isArray(billing.tiers)).toBe(true);
    expect(billing.tiers).toHaveLength(4);
  });

  it('billing.invoiceThreshold.amount is 5.00', async () => {
    const { cookie } = await createTosSession();
    const res = await SELF.fetch(USAGE_URL, {
      headers: { Cookie: cookie, 'CF-Connecting-IP': ip },
    });
    const { billing } = await res.json();
    expect(billing.invoiceThreshold.amount).toBe(5.00);
    expect(billing.invoiceThreshold.currency).toBe('EUR');
  });
});

// ---------------------------------------------------------------------------
// Qualified (eIDAS) timestamps (phase 0286)
// ---------------------------------------------------------------------------

describe('GET /v1/account/usage -- qualified timestamps', () => {
  const ip = nextIp();
  const period = computePeriod();

  async function usage(cookie) {
    return (await SELF.fetch(USAGE_URL, { headers: { Cookie: cookie, 'CF-Connecting-IP': ip } })).json();
  }

  it('counts them, with the free ones and no charge while they last', async () => {
    const { cookie, tenantId } = await createTosSession();
    await seedUsageCounter(env.DB, { tenantId, period, captureCount: 20, eidasCaptureCount: 12 });
    expect((await usage(cookie)).qualifiedTimestamps).toEqual({ used: 12, free: 50, amount: 0, currency: 'EUR' });
  });

  it('is 0 without usage', async () => {
    const { cookie } = await createTosSession();
    expect((await usage(cookie)).qualifiedTimestamps.used).toBe(0);
  });

  it('charges the ones past the free 50 with a payment method, in the current charges too', async () => {
    const { cookie, tenantId } = await createTosSession();
    await setStripeCustomerId(env.DB, tenantId, 'cus_eidas_80');
    await setPaymentMethodAdded(env.DB, tenantId);
    await seedUsageCounter(env.DB, { tenantId, period, captureCount: 250, eidasCaptureCount: 80 });
    const body = await usage(cookie);
    expect(body.qualifiedTimestamps).toEqual({ used: 80, free: 50, amount: 3, currency: 'EUR' });
    // 50 captures * 0.05 + 30 timestamps * 0.10
    expect(body.billing.currentCharges.amount).toBe(5.5);
    expect(body.billing.invoiceThreshold.met).toBe(true);
  });

  it('charges nothing without a payment method, as the meter reports none', async () => {
    const { cookie, tenantId } = await createTosSession();
    await seedUsageCounter(env.DB, { tenantId, period, captureCount: 90, eidasCaptureCount: 80 });
    const body = await usage(cookie);
    expect(body.qualifiedTimestamps).toMatchObject({ used: 80, amount: 0 });
    expect(body.billing.currentCharges.amount).toBe(0);
  });

  it('counts them for an account that is over its capture limit', async () => {
    const { cookie, tenantId } = await createTosSession();
    await seedUsageCounter(env.DB, { tenantId, period, captureCount: FREE_CAPTURE_LIMIT + 1, eidasCaptureCount: 7 });
    expect((await usage(cookie)).qualifiedTimestamps.used).toBe(7);
  });
});
