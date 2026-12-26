// Integration tests for src/billing.js
// Tests the billing endpoints via the Worker fetch handler.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { cleanDb, createTestSession, seedGithubUser } from './fixtures.js';
import { computePeriod, setStripeCustomerId, setPaymentMethodAdded, setBillingStatus, cacheStripeInvoice, clearStripeInvoiceCache } from '../src/db.js';
import { handleBillingCheckout } from '../src/billing.js';
import { checkQuota } from '../src/quotas.js';

beforeEach(async () => {
  await cleanDb(env.DB);
});

afterEach(() => vi.restoreAllMocks());

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function setupSessionAndTenant(db, envBindings, opts = {}) {
  const session = await createTestSession(db, envBindings, opts);
  // Accept ToS so billing endpoints are accessible
  await db.prepare(
    `UPDATE github_users SET tos_accepted_at = ?, tos_version = ? WHERE github_id = ?`,
  ).bind(new Date().toISOString(), '1.0', session.githubId).run();
  return session;
}

/**
 * Compute a valid Stripe webhook signature.
 */
async function computeStripeSignature(rawBody, secret, timestampOverride) {
  const timestamp = timestampOverride ?? Math.floor(Date.now() / 1000);
  const keyBytes = new TextEncoder().encode(secret);
  const cryptoKey = await crypto.subtle.importKey(
    'raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const signedPayload = `${timestamp}.${rawBody}`;
  const sigBytes = await crypto.subtle.sign(
    'HMAC', cryptoKey, new TextEncoder().encode(signedPayload),
  );
  const hex = Array.from(new Uint8Array(sigBytes), b => b.toString(16).padStart(2, '0')).join('');
  return { header: `t=${timestamp},v1=${hex}`, timestamp };
}

// ---------------------------------------------------------------------------
// POST /v1/billing/checkout
// ---------------------------------------------------------------------------

describe('POST /v1/billing/checkout', () => {
  /** The form asks a company for its VAT ID, and the bill gets the name and the address (phase 0378). */
  function expectBusinessFields(form) {
    expect(form.get('tax_id_collection[enabled]')).toBe('true');
    expect(form.get('billing_address_collection')).toBe('required');
    expect([form.get('customer_update[name]'), form.get('customer_update[address]')]).toEqual(['auto', 'auto']);
  }

  it('returns 401 without session', async () => {
    const res = await SELF.fetch('https://wrl.test/v1/billing/checkout', {
      method: 'POST',
      headers: { 'X-WRL-CSRF': '1' },
    });
    expect(res.status).toBe(401);
  });

  it('returns 403 without CSRF header', async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    const res = await SELF.fetch('https://wrl.test/v1/billing/checkout', {
      method: 'POST',
      headers: { Cookie: session.cookie },
    });
    expect(res.status).toBe(403);
  });

  it('returns 409 when payment method already exists', async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    await setPaymentMethodAdded(env.DB, session.tenantId);

    const res = await SELF.fetch('https://wrl.test/v1/billing/checkout', {
      method: 'POST',
      headers: { Cookie: session.cookie, 'X-WRL-CSRF': '1' },
    });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.detail).toContain('already configured');
  });

  it('calls Stripe and returns checkout URL on success', async () => {
    const session = await setupSessionAndTenant(env.DB, env);

    // Stub fetch to intercept Stripe API calls
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url) => {
      const urlStr = url instanceof URL ? url.toString() : String(url);
      if (urlStr.includes('api.stripe.com/v1/customers')) {
        return new Response(JSON.stringify({ id: 'cus_test_123', object: 'customer' }), { status: 200 });
      }
      if (urlStr.includes('api.stripe.com/v1/checkout/sessions')) {
        return new Response(JSON.stringify({
          id: 'cs_test_abc',
          url: 'https://checkout.stripe.com/session/cs_test_abc',
        }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${urlStr}`);
    }));

    const res = await SELF.fetch('https://wrl.test/v1/billing/checkout', {
      method: 'POST',
      headers: { Cookie: session.cookie, 'X-WRL-CSRF': '1' },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.url).toBe('https://checkout.stripe.com/session/cs_test_abc');

    // Verify Stripe customer was created (customer API was called)
    const stripeCalls = fetch.mock.calls;
    const customerCall = stripeCalls.find(([u]) => String(u).includes('/v1/customers'));
    expect(customerCall).toBeDefined();

    // Verify checkout session includes billing_cycle_anchor_config
    const checkoutCall = stripeCalls.find(([u]) => String(u).includes('/v1/checkout/sessions'));
    const checkoutBody = checkoutCall[1]?.body;
    const form = new URLSearchParams(checkoutBody);
    expect([form.get('line_items[0][price]'), form.get('line_items[1][price]')]).toEqual([env.STRIPE_CAPTURE_PRICE_ID, env.STRIPE_EIDAS_PRICE_ID]);
    expect(form.get('line_items[1][price]')).toBeTruthy();
    // Stripe's month is WRL's: from the 1st at midnight UTC
    const anchor = ['day_of_month', 'hour', 'minute', 'second'].map((unit) => form.get(`subscription_data[billing_cycle_anchor_config][${unit}]`));
    expect(anchor).toEqual(['1', '0', '0', '0']);
    expectBusinessFields(form);
  });

  it('reuses existing Stripe customer ID', async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    await setStripeCustomerId(env.DB, session.tenantId, 'cus_existing');

    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url) => {
      const urlStr = String(url);
      if (urlStr.includes('api.stripe.com/v1/checkout/sessions')) {
        return new Response(JSON.stringify({
          id: 'cs_test_reuse',
          url: 'https://checkout.stripe.com/session/cs_test_reuse',
        }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${urlStr}`);
    }));

    const res = await SELF.fetch('https://wrl.test/v1/billing/checkout', {
      method: 'POST',
      headers: { Cookie: session.cookie, 'X-WRL-CSRF': '1' },
    });
    expect(res.status).toBe(200);

    // Should NOT have called /v1/customers -- reused existing
    const customerCall = fetch.mock.calls.find(([u]) => String(u).includes('/v1/customers'));
    expect(customerCall).toBeUndefined();
  });

  // Backlog #60: the dashboard shows Stripe's payment form on its own page
  // (Embedded Checkout) instead of sending the user to checkout.stripe.com.
  function stubEmbeddedStripe() {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url) => {
      const urlStr = String(url);
      if (urlStr.includes('api.stripe.com/v1/checkout/sessions')) {
        return new Response(JSON.stringify({
          id: 'cs_test_embedded',
          client_secret: 'cs_test_embedded_secret_abc',
          url: null,
        }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${urlStr}`);
    }));
  }

  it('embedded: returns the client secret and publishable key instead of a URL', async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    await setStripeCustomerId(env.DB, session.tenantId, 'cus_existing');
    stubEmbeddedStripe();

    const res = await SELF.fetch('https://wrl.test/v1/billing/checkout', {
      method: 'POST',
      headers: { Cookie: session.cookie, 'X-WRL-CSRF': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ uiMode: 'embedded', returnUrl: 'https://wrl.test/ui#/billing' }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      clientSecret: 'cs_test_embedded_secret_abc',
      publishableKey: 'pk_test_placeholder_for_testing',
    });

    const checkoutBody = fetch.mock.calls.find(([u]) => String(u).includes('/v1/checkout/sessions'))[1].body;
    expect(checkoutBody).toContain('ui_mode=embedded');
    expect(checkoutBody).toContain('redirect_on_completion=if_required');
    expect(checkoutBody).toContain('return_url=https%3A%2F%2Fwrl.test%2Fui%23%2Fbilling');
    expectBusinessFields(new URLSearchParams(checkoutBody));
    expect(checkoutBody).not.toContain('success_url');
    expect(checkoutBody).not.toContain('cancel_url');
  });

  it('without uiMode the hosted page stays the default', async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    await setStripeCustomerId(env.DB, session.tenantId, 'cus_existing');
    stubEmbeddedStripe();

    await SELF.fetch('https://wrl.test/v1/billing/checkout', {
      method: 'POST',
      headers: { Cookie: session.cookie, 'X-WRL-CSRF': '1' },
    });

    const checkoutBody = fetch.mock.calls.find(([u]) => String(u).includes('/v1/checkout/sessions'))[1].body;
    expect(checkoutBody).not.toContain('ui_mode');
    expect(checkoutBody).toContain('success_url=');
  });

  it('embedded falls back to the hosted page when no publishable key is configured', async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    await setStripeCustomerId(env.DB, session.tenantId, 'cus_existing');
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({
      id: 'cs_test_hosted',
      url: 'https://checkout.stripe.com/session/cs_test_hosted',
    }), { status: 200 })));

    const res = await handleBillingCheckout(
      new Request('https://wrl.test/v1/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uiMode: 'embedded' }),
      }),
      { ...env, STRIPE_PUBLISHABLE_KEY: undefined, _session: { tenantId: session.tenantId } },
      { waitUntil() {} },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: 'https://checkout.stripe.com/session/cs_test_hosted' });
    expect(fetch.mock.calls[0][1].body).not.toContain('ui_mode');
  });
});

// ---------------------------------------------------------------------------
// POST /v1/billing/portal
// ---------------------------------------------------------------------------

describe('POST /v1/billing/portal', () => {
  it('returns 401 without session', async () => {
    const res = await SELF.fetch('https://wrl.test/v1/billing/portal', {
      method: 'POST',
      headers: { 'X-WRL-CSRF': '1' },
    });
    expect(res.status).toBe(401);
  });

  it('returns 400 when no Stripe customer exists', async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    const res = await SELF.fetch('https://wrl.test/v1/billing/portal', {
      method: 'POST',
      headers: { Cookie: session.cookie, 'X-WRL-CSRF': '1' },
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.detail).toContain('No billing account');
  });

  it('returns portal URL when Stripe customer exists', async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    await setStripeCustomerId(env.DB, session.tenantId, 'cus_portal_test');

    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url) => {
      const urlStr = String(url);
      if (urlStr.includes('api.stripe.com/v1/billing_portal/sessions')) {
        return new Response(JSON.stringify({
          id: 'bps_test',
          url: 'https://billing.stripe.com/session/bps_test',
        }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${urlStr}`);
    }));

    const res = await SELF.fetch('https://wrl.test/v1/billing/portal', {
      method: 'POST',
      headers: { Cookie: session.cookie, 'X-WRL-CSRF': '1' },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.url).toBe('https://billing.stripe.com/session/bps_test');
  });
});

// ---------------------------------------------------------------------------
// POST /v1/stripe/webhook
// ---------------------------------------------------------------------------

describe('POST /v1/stripe/webhook', () => {
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET;

  it('rejects requests without Stripe-Signature header', async () => {
    const res = await SELF.fetch('https://wrl.test/v1/stripe/webhook', {
      method: 'POST',
      body: '{}',
    });
    expect(res.status).toBe(400);
  });

  it('rejects invalid signature', async () => {
    const res = await SELF.fetch('https://wrl.test/v1/stripe/webhook', {
      method: 'POST',
      headers: { 'Stripe-Signature': 't=1234,v1=bad' },
      body: '{}',
    });
    expect(res.status).toBe(400);
  });

  it('processes checkout.session.completed and sets payment method', async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    await setStripeCustomerId(env.DB, session.tenantId, 'cus_wh_test');

    const event = {
      id: 'evt_checkout_1',
      type: 'checkout.session.completed',
      data: { object: { customer: 'cus_wh_test', mode: 'subscription' } },
    };
    const rawBody = JSON.stringify(event);
    const { header } = await computeStripeSignature(rawBody, webhookSecret);

    const res = await SELF.fetch('https://wrl.test/v1/stripe/webhook', {
      method: 'POST',
      headers: { 'Stripe-Signature': header },
      body: rawBody,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.received).toBe(true);

    // Verify payment_method_added_at was set
    const row = await env.DB.prepare(
      'SELECT payment_method_added_at FROM tenants WHERE id = ?',
    ).bind(session.tenantId).first();
    expect(row.payment_method_added_at).not.toBeNull();
  });

  it('deduplicates events', async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    await setStripeCustomerId(env.DB, session.tenantId, 'cus_dedup');

    const event = {
      id: 'evt_dedup_1',
      type: 'checkout.session.completed',
      data: { object: { customer: 'cus_dedup' } },
    };
    const rawBody = JSON.stringify(event);
    const { header } = await computeStripeSignature(rawBody, webhookSecret);

    // First call
    const res1 = await SELF.fetch('https://wrl.test/v1/stripe/webhook', {
      method: 'POST',
      headers: { 'Stripe-Signature': header },
      body: rawBody,
    });
    expect(res1.status).toBe(200);

    // Second call with same event ID
    const { header: header2 } = await computeStripeSignature(rawBody, webhookSecret);
    const res2 = await SELF.fetch('https://wrl.test/v1/stripe/webhook', {
      method: 'POST',
      headers: { 'Stripe-Signature': header2 },
      body: rawBody,
    });
    expect(res2.status).toBe(200);
    const body = await res2.json();
    expect(body.deduplicated).toBe(true);
  });

  it('handles invoice.payment_failed and starts grace period', async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    await setStripeCustomerId(env.DB, session.tenantId, 'cus_fail');
    await setPaymentMethodAdded(env.DB, session.tenantId);

    const event = {
      id: 'evt_fail_1',
      type: 'invoice.payment_failed',
      data: { object: { customer: 'cus_fail' } },
    };
    const rawBody = JSON.stringify(event);
    const { header } = await computeStripeSignature(rawBody, webhookSecret);

    const res = await SELF.fetch('https://wrl.test/v1/stripe/webhook', {
      method: 'POST',
      headers: { 'Stripe-Signature': header },
      body: rawBody,
    });
    expect(res.status).toBe(200);

    const row = await env.DB.prepare(
      'SELECT billing_status, grace_period_end FROM tenants WHERE id = ?',
    ).bind(session.tenantId).first();
    expect(row.billing_status).toBe('grace_period');
    expect(row.grace_period_end).not.toBeNull();
  });

  it('handles invoice.paid and reactivates from grace period', async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    await setStripeCustomerId(env.DB, session.tenantId, 'cus_paid');
    const gracePeriodEnd = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    await setBillingStatus(env.DB, session.tenantId, 'grace_period', gracePeriodEnd);

    const event = {
      id: 'evt_paid_1',
      type: 'invoice.paid',
      data: { object: { customer: 'cus_paid' } },
    };
    const rawBody = JSON.stringify(event);
    const { header } = await computeStripeSignature(rawBody, webhookSecret);

    const res = await SELF.fetch('https://wrl.test/v1/stripe/webhook', {
      method: 'POST',
      headers: { 'Stripe-Signature': header },
      body: rawBody,
    });
    expect(res.status).toBe(200);

    const row = await env.DB.prepare(
      'SELECT billing_status, grace_period_end FROM tenants WHERE id = ?',
    ).bind(session.tenantId).first();
    expect(row.billing_status).toBe('active');
    expect(row.grace_period_end).toBeNull();
  });

  it('handles invoice.created and disables auto_advance on draft invoices', async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    await setStripeCustomerId(env.DB, session.tenantId, 'cus_inv_created');

    // Stub fetch to intercept the invoice update call
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url) => {
      const urlStr = String(url);
      if (urlStr.includes('api.stripe.com/v1/invoices/in_draft_123')) {
        return new Response(JSON.stringify({ id: 'in_draft_123', auto_advance: false }), { status: 200 });
      }
      // Coralogix, Pirsch, etc.
      return new Response('{}', { status: 200 });
    }));

    const event = {
      id: 'evt_inv_created_1',
      type: 'invoice.created',
      data: { object: { id: 'in_draft_123', customer: 'cus_inv_created', status: 'draft' } },
    };
    const rawBody = JSON.stringify(event);
    const { header } = await computeStripeSignature(rawBody, webhookSecret);

    const res = await SELF.fetch('https://wrl.test/v1/stripe/webhook', {
      method: 'POST',
      headers: { 'Stripe-Signature': header },
      body: rawBody,
    });
    expect(res.status).toBe(200);

    // Verify the invoice update API was called with auto_advance=false
    const invoiceCall = fetch.mock.calls.find(([u]) => String(u).includes('/v1/invoices/in_draft_123'));
    expect(invoiceCall).toBeDefined();
    const invoiceBody = invoiceCall[1]?.body;
    expect(invoiceBody).toContain('auto_advance=false');
    // The note a small business needs on each bill (phase 0378)
    expect(new URLSearchParams(invoiceBody).get('footer')).toMatch(/^No VAT is charged.*§ 19 UStG.*\n.*§ 19 UStG/);
  });

  it('silently acknowledges unhandled event types', async () => {
    const event = {
      id: 'evt_unhandled_1',
      type: 'payment_method.attached',
      data: { object: { id: 'pm_xxx' } },
    };
    const rawBody = JSON.stringify(event);
    const { header } = await computeStripeSignature(rawBody, webhookSecret);

    const res = await SELF.fetch('https://wrl.test/v1/stripe/webhook', {
      method: 'POST',
      headers: { 'Stripe-Signature': header },
      body: rawBody,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.received).toBe(true);
  });

  it('does not require session auth (public endpoint)', async () => {
    // Webhook should work without any Cookie header
    const event = {
      id: 'evt_noauth_1',
      type: 'payment_method.attached',
      data: { object: {} },
    };
    const rawBody = JSON.stringify(event);
    const { header } = await computeStripeSignature(rawBody, webhookSecret);

    const res = await SELF.fetch('https://wrl.test/v1/stripe/webhook', {
      method: 'POST',
      headers: { 'Stripe-Signature': header },
      body: rawBody,
    });
    // Should NOT be 401 (no session required)
    expect(res.status).toBe(200);
  });

  it('subscription.deleted clears invoice cache', async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    await setStripeCustomerId(env.DB, session.tenantId, 'cus_cache_del');
    await setPaymentMethodAdded(env.DB, session.tenantId);
    await cacheStripeInvoice(env.DB, session.tenantId, 1250, 'eur');

    // Verify cache was written
    const before = await env.DB.prepare(
      'SELECT stripe_invoice_amount_cents FROM tenants WHERE id = ?',
    ).bind(session.tenantId).first();
    expect(before.stripe_invoice_amount_cents).toBe(1250);

    const event = {
      id: 'evt_cache_del_1',
      type: 'customer.subscription.deleted',
      data: { object: { customer: 'cus_cache_del', id: 'sub_cache_del' } },
    };
    const rawBody = JSON.stringify(event);
    const { header } = await computeStripeSignature(rawBody, webhookSecret);

    const res = await SELF.fetch('https://wrl.test/v1/stripe/webhook', {
      method: 'POST',
      headers: { 'Stripe-Signature': header },
      body: rawBody,
    });
    expect(res.status).toBe(200);

    const after = await env.DB.prepare(
      'SELECT stripe_invoice_amount_cents, stripe_invoice_currency, stripe_invoice_cached_at FROM tenants WHERE id = ?',
    ).bind(session.tenantId).first();
    expect(after.stripe_invoice_amount_cents).toBeNull();
    expect(after.stripe_invoice_currency).toBeNull();
    expect(after.stripe_invoice_cached_at).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// The paid plan ends (phase 0364)
// ---------------------------------------------------------------------------

describe('the paid plan ends', () => {
  const CUSTOMER = 'cus_plan_ends';
  // The rate limit for account and billing requests counts per IP address
  let ip = 0;
  beforeEach(() => { ip += 1; });

  async function payingAccount() {
    const session = await setupSessionAndTenant(env.DB, env);
    await setStripeCustomerId(env.DB, session.tenantId, CUSTOMER);
    await setPaymentMethodAdded(env.DB, session.tenantId);
    return session;
  }

  async function stripeSends(type, object) {
    const rawBody = JSON.stringify({ id: `evt_${crypto.randomUUID()}`, type, data: { object: { customer: CUSTOMER, ...object } } });
    const { header } = await computeStripeSignature(rawBody, env.STRIPE_WEBHOOK_SECRET);
    const res = await SELF.fetch('https://wrl.test/v1/stripe/webhook', { method: 'POST', headers: { 'Stripe-Signature': header }, body: rawBody });
    expect(res.status).toBe(200);
  }

  const subscriptionEnds = (reason) => stripeSends('customer.subscription.deleted', { id: 'sub_1', status: 'canceled', cancellation_details: { reason } });

  async function usage(session) {
    const res = await SELF.fetch('https://wrl.test/v1/account/usage', { headers: { Cookie: session.cookie, 'CF-Connecting-IP': `10.98.0.${ip}` } });
    expect(res.status).toBe(200);
    return res.json();
  }

  async function checkout(session) {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url) => {
      if (!String(url).includes('api.stripe.com/v1/checkout/sessions')) throw new Error(`Unexpected fetch: ${url}`);
      return Response.json({ id: 'cs_test_again', url: 'https://checkout.stripe.com/session/cs_test_again' });
    }));
    return SELF.fetch('https://wrl.test/v1/billing/checkout', {
      method: 'POST',
      headers: { Cookie: session.cookie, 'X-WRL-CSRF': '1', 'CF-Connecting-IP': `10.98.0.${ip}` },
    });
  }

  it.each(['cancellation_requested', null])('cancelled (reason %s): the free plan, and the captures of this month count', async (reason) => {
    const session = await payingAccount();
    await env.DB.prepare('INSERT INTO usage_counters (tenant_id, period, capture_count) VALUES (?, ?, 120)').bind(session.tenantId, computePeriod()).run();

    await subscriptionEnds(reason);

    expect(await usage(session)).toMatchObject({
      billingStatus: 'free',
      hasPaymentMethod: false,
      hasBillingPortal: true,
      captures: { used: 120, limit: 200, remaining: 80 },
    });
  });

  it('an event without cancellation_details is a cancellation too', async () => {
    const session = await payingAccount();
    await stripeSends('customer.subscription.deleted', { id: 'sub_1' });
    expect((await usage(session)).billingStatus).toBe('free');
  });

  it('cancelled after more than 200 captures: none left this month', async () => {
    const session = await payingAccount();
    await env.DB.prepare('INSERT INTO usage_counters (tenant_id, period, capture_count) VALUES (?, ?, 900)').bind(session.tenantId, computePeriod()).run();

    await subscriptionEnds('cancellation_requested');

    expect(await checkQuota(env.DB, session.tenantId)).toMatchObject({ allowed: false, reason: 'payment_required', used: 900, limit: 200 });
    expect(await usage(session)).toMatchObject({ hasBillingPortal: true, captures: { used: 900, limit: 200, remaining: 0 } });
  });

  it('cancelled: a new checkout works, with the same Stripe customer', async () => {
    const session = await payingAccount();
    await subscriptionEnds('cancellation_requested');

    const res = await checkout(session);
    expect(res.status).toBe(200);
    expect(fetch.mock.calls).toHaveLength(1);
    expect(fetch.mock.calls[0][1].body).toContain(`customer=${CUSTOMER}`);

    await stripeSends('checkout.session.completed', { mode: 'subscription' });
    expect(await usage(session)).toMatchObject({ billingStatus: 'active', hasPaymentMethod: true });
  });

  it.each(['payment_failed', 'payment_disputed'])('ended by %s: blocked, and the way back is to pay', async (reason) => {
    const session = await payingAccount();
    await subscriptionEnds(reason);

    expect(await usage(session)).toMatchObject({ billingStatus: 'blocked', hasPaymentMethod: false });
    expect(await checkQuota(env.DB, session.tenantId)).toMatchObject({ allowed: false, reason: 'billing_blocked' });
    const refused = await checkout(session);
    expect(refused.status).toBe(409);
    expect((await refused.json()).detail).toBe("A bill isn't paid. Open the billing portal and pay it first.");
    expect(fetch).not.toHaveBeenCalled();

    // Paid, but there is no subscription any more: the free plan, not free of any limit
    await stripeSends('invoice.paid', {});
    expect(await usage(session)).toMatchObject({ billingStatus: 'free', hasPaymentMethod: false, captures: { limit: 200 } });
    expect((await checkout(session)).status).toBe(200);
  });

  it('cancelled with an unpaid bill: the free captures until the grace period ends, then blocked', async () => {
    const session = await payingAccount();
    await env.DB.prepare('INSERT INTO usage_counters (tenant_id, period, capture_count) VALUES (?, ?, 199)').bind(session.tenantId, computePeriod()).run();
    await stripeSends('invoice.payment_failed', {});
    await subscriptionEnds('cancellation_requested');

    const during = await usage(session);
    expect(during).toMatchObject({ billingStatus: 'grace_period', hasPaymentMethod: false, captures: { used: 199, limit: 200, remaining: 1 } });
    expect(Date.parse(during.gracePeriodEnd)).toBeGreaterThan(Date.now() + 6 * 24 * 3600 * 1000);
    expect((await checkQuota(env.DB, session.tenantId, 1)).allowed).toBe(true);
    expect(await checkQuota(env.DB, session.tenantId, 2)).toMatchObject({ allowed: false, reason: 'payment_required' });
    expect((await checkout(session)).status).toBe(409);

    await env.DB.prepare('UPDATE tenants SET grace_period_end = ? WHERE id = ?').bind(new Date(Date.now() - 1000).toISOString(), session.tenantId).run();
    expect((await checkQuota(env.DB, session.tenantId)).reason).toBe('billing_blocked');
  });

  const END = Date.UTC(2027, 0, 1, 13, 5, 0) / 1000;
  it.each([
    ['cancel_at_period_end', { cancel_at_period_end: true, cancel_at: END }],
    ['cancel_at_period_end without cancel_at', { cancel_at_period_end: true, cancel_at: null, items: { data: [{ current_period_end: END }] } }],
    ['cancel_at alone', { cancel_at_period_end: false, cancel_at: END }],
  ])('says when the paid plan ends: %s', async (_name, subscription) => {
    const session = await payingAccount();
    expect((await usage(session)).planEndsAt).toBe(null);

    await stripeSends('customer.subscription.updated', { id: 'sub_1', status: 'active', ...subscription });
    expect(await usage(session)).toMatchObject({ billingStatus: 'active', hasPaymentMethod: true, planEndsAt: '2027-01-01T13:05:00.000Z', captures: { limit: null } });

    // The customer changed his mind
    await stripeSends('customer.subscription.updated', { id: 'sub_1', status: 'active', cancel_at_period_end: false, cancel_at: null });
    expect((await usage(session)).planEndsAt).toBe(null);
  });

  it('has no end date after the end, also when an older event arrives late', async () => {
    const session = await payingAccount();
    const planned = { id: 'sub_1', status: 'active', cancel_at_period_end: true, cancel_at: END };
    await stripeSends('customer.subscription.updated', planned);
    await subscriptionEnds('cancellation_requested');
    expect((await usage(session)).planEndsAt).toBe(null);

    await stripeSends('customer.subscription.updated', planned);
    await stripeSends('checkout.session.completed', { mode: 'subscription' });
    expect(await usage(session)).toMatchObject({ billingStatus: 'active', planEndsAt: null });
  });

  it("changes no other account's plan", async () => {
    await payingAccount();
    const other = await setupSessionAndTenant(env.DB, env);
    await setStripeCustomerId(env.DB, other.tenantId, 'cus_other');
    await setPaymentMethodAdded(env.DB, other.tenantId);

    await stripeSends('customer.subscription.updated', { id: 'sub_1', status: 'active', cancel_at_period_end: true, cancel_at: END });
    await subscriptionEnds('cancellation_requested');
    expect(await usage(other)).toMatchObject({ billingStatus: 'active', hasPaymentMethod: true, planEndsAt: null });
  });
});

describe('a bill of EUR 0.00', () => {
  it("doesn't bring back an account whose other bill isn't paid (phase 0377)", async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    await setStripeCustomerId(env.DB, session.tenantId, 'cus_zero');
    await setBillingStatus(env.DB, session.tenantId, 'grace_period', '2027-02-10T00:00:00.000Z');
    const paid = async (total) => {
      const rawBody = JSON.stringify({ id: `evt_${crypto.randomUUID()}`, type: 'invoice.paid', data: { object: { customer: 'cus_zero', total } } });
      const { header } = await computeStripeSignature(rawBody, env.STRIPE_WEBHOOK_SECRET);
      await SELF.fetch('https://wrl.test/v1/stripe/webhook', { method: 'POST', headers: { 'Stripe-Signature': header }, body: rawBody });
      return env.DB.prepare('SELECT billing_status FROM tenants WHERE id = ?').bind(session.tenantId).first('billing_status');
    };
    expect(await paid(0)).toBe('grace_period');
    expect(await paid(600)).toBe('active');
  });
});

describe('the grace period after a failed payment', () => {
  it('leaves captures without a limit, and says when it ends', async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    await setPaymentMethodAdded(env.DB, session.tenantId);
    const end = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();
    await setBillingStatus(env.DB, session.tenantId, 'grace_period', end);
    await env.DB.prepare('INSERT INTO usage_counters (tenant_id, period, capture_count) VALUES (?, ?, 900)').bind(session.tenantId, computePeriod()).run();

    expect(await checkQuota(env.DB, session.tenantId)).toMatchObject({ allowed: true, billingStatus: 'grace_period', quota: { capturesPerMonth: Infinity } });
    const res = await SELF.fetch('https://wrl.test/v1/account/usage', { headers: { Cookie: session.cookie, 'CF-Connecting-IP': '10.97.0.1' } });
    expect(await res.json()).toMatchObject({
      billingStatus: 'grace_period', gracePeriodEnd: end,
      captures: { used: 900, limit: null, remaining: null },
      storageBytes: { limit: null, remaining: null },
    });
  });
});

// ---------------------------------------------------------------------------
// Invoice cache DB functions
// ---------------------------------------------------------------------------

describe('Invoice cache DB functions', () => {
  it('cacheStripeInvoice writes and reads correctly', async () => {
    const session = await setupSessionAndTenant(env.DB, env);

    await cacheStripeInvoice(env.DB, session.tenantId, 4200, 'eur');

    const row = await env.DB.prepare(
      'SELECT stripe_invoice_amount_cents, stripe_invoice_currency, stripe_invoice_cached_at FROM tenants WHERE id = ?',
    ).bind(session.tenantId).first();
    expect(row.stripe_invoice_amount_cents).toBe(4200);
    expect(row.stripe_invoice_currency).toBe('eur');
    expect(row.stripe_invoice_cached_at).not.toBeNull();
  });

  it('clearStripeInvoiceCache nulls all columns', async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    await cacheStripeInvoice(env.DB, session.tenantId, 1000, 'eur');

    await clearStripeInvoiceCache(env.DB, session.tenantId);

    const row = await env.DB.prepare(
      'SELECT stripe_invoice_amount_cents, stripe_invoice_currency, stripe_invoice_cached_at FROM tenants WHERE id = ?',
    ).bind(session.tenantId).first();
    expect(row.stripe_invoice_amount_cents).toBeNull();
    expect(row.stripe_invoice_currency).toBeNull();
    expect(row.stripe_invoice_cached_at).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// GET /v1/account/usage -- source field
// ---------------------------------------------------------------------------

describe('GET /v1/account/usage source field', () => {
  // Use a distinct IP to avoid exhausting AUTH_RATE_LIMITER shared with other billing tests
  const ip = '10.99.0.1';

  it('returns source: stripe when paid tenant has cached invoice', async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    await setStripeCustomerId(env.DB, session.tenantId, 'cus_usage_stripe');
    await setPaymentMethodAdded(env.DB, session.tenantId);
    await cacheStripeInvoice(env.DB, session.tenantId, 750, 'eur');

    const res = await SELF.fetch('https://wrl.test/v1/account/usage', {
      headers: { Cookie: session.cookie, 'CF-Connecting-IP': ip },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.billing.currentCharges.source).toBe('stripe');
    expect(body.billing.currentCharges.amount).toBe(7.5);
    expect(body.billing.currentCharges.currency).toBe('EUR');
  });

  it('adds what Stripe has on the next bill to the captures of this month', async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    await setStripeCustomerId(env.DB, session.tenantId, 'cus_usage_both');
    await setPaymentMethodAdded(env.DB, session.tenantId);
    await env.DB.prepare('INSERT INTO usage_counters (tenant_id, period, capture_count) VALUES (?, ?, 230)').bind(session.tenantId, computePeriod()).run();
    await cacheStripeInvoice(env.DB, session.tenantId, 250, 'eur');
    const charges = async () => {
      const res = await SELF.fetch('https://wrl.test/v1/account/usage', { headers: { Cookie: session.cookie, 'CF-Connecting-IP': ip } });
      return (await res.json()).billing.currentCharges;
    };
    expect(await charges()).toEqual({ amount: 4, usage: 1.5, currency: 'EUR', source: 'stripe' });

    // From last month: that was on another bill
    await env.DB.prepare("UPDATE tenants SET stripe_invoice_cached_at = '2026-01-31T23:00:00.000Z' WHERE id = ?").bind(session.tenantId).run();
    expect(await charges()).toEqual({ amount: 1.5, usage: 1.5, currency: 'EUR', source: 'local' });
  });

  it('returns source: local for free tenants', async () => {
    const session = await setupSessionAndTenant(env.DB, env);

    const res = await SELF.fetch('https://wrl.test/v1/account/usage', {
      headers: { Cookie: session.cookie, 'CF-Connecting-IP': ip },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.billing.currentCharges.source).toBe('local');
  });

  it('returns source: local for paid tenant without cache', async () => {
    const session = await setupSessionAndTenant(env.DB, env);
    await setStripeCustomerId(env.DB, session.tenantId, 'cus_no_cache');
    await setPaymentMethodAdded(env.DB, session.tenantId);

    const res = await SELF.fetch('https://wrl.test/v1/account/usage', {
      headers: { Cookie: session.cookie, 'CF-Connecting-IP': ip },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.billing.currentCharges.source).toBe('local');
  });
});
