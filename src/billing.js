/*
 * billing.js -- Stripe billing endpoint handlers
 *
 * Endpoints:
 *   POST /v1/billing/checkout  -- create a Stripe Checkout session (setup mode)
 *   POST /v1/billing/portal    -- create a Stripe Customer Portal session
 *   POST /v1/stripe/webhook    -- Stripe webhook handler (signature-verified)
 *
 * Checkout and portal require session auth (env._session).
 * The webhook endpoint is public but verifies Stripe-Signature.
 *
 * Tests: test/billing.test.js
 */ // tva

import { jsonResponse, problemResponse } from './responses.js';
import { log } from './log.js';
import { computeCip } from './ip-hash.js';
import {
  createCheckoutSession,
  createPortalSession,
  createCustomer,
  createSubscription,
  updateInvoice,
} from './stripe.js';
import {
  verifyStripeSignature,
  isEventProcessed,
  markEventProcessed,
} from './stripe-webhook.js';
import {
  getTenantBilling,
  setStripeCustomerId,
  setPaymentMethodAdded,
  setBillingStatus,
  getTenantByStripeCustomerId,
  setPlanEndsAt,
  endPaidPlan,
} from './db.js';
import { dispatchNotification } from './email-dispatch.js';
import { trackServerEvent } from './pirsch.js';
import { isAnalyticsExcluded } from './analytics.js';

const BILLING_CACHE = { 'Cache-Control': 'private, no-store' };

// Grace period duration: 7 days after payment failure
const GRACE_PERIOD_DAYS = 7;

// ---------------------------------------------------------------------------
// POST /v1/billing/checkout
// ---------------------------------------------------------------------------

/**
 * Create a Stripe Checkout session in setup mode.
 *
 * If the tenant doesn't have a Stripe customer yet, one is created first.
 * The Checkout session collects a payment method and creates a subscription
 * with the usage-based prices for captures and qualified timestamps.
 *
 * With `{"uiMode": "embedded"}` in the body (the dashboard, backlog #60) the
 * session is an Embedded Checkout one: the answer is `{clientSecret,
 * publishableKey}` for Stripe.js to show the form on WRL's page, and Stripe
 * sends the user to returnUrl only when a payment method needs a redirect.
 * Without it, or without STRIPE_PUBLISHABLE_KEY, the answer is `{url}` of
 * Stripe's hosted page, as before.
 *
 * @param {Request} request
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @returns {Promise<Response>}
 */
export async function handleBillingCheckout(request, env, ctx) {
  const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
  const cip = await computeCip(env, clientIp);
  const { tenantId } = env._session;

  // Read current billing state
  const billing = await getTenantBilling(env.DB, tenantId);
  if (!billing) {
    return problemResponse(404, 'Tenant not found', BILLING_CACHE);
  }

  // The way back after an unpaid bill is to pay it, not to subscribe again
  if (billing.billingStatus !== 'active') {
    return problemResponse(409, "A bill isn't paid. Open the billing portal and pay it first.", BILLING_CACHE);
  }

  // Already has payment method -- direct to portal instead
  if (billing.paymentMethodAddedAt) {
    return problemResponse(409, 'Payment method already configured. Use the billing portal to manage your subscription.', BILLING_CACHE);
  }

  // Parse optional returnUrl from body -- restricted to same origin to prevent open redirect.
  const requestOrigin = new URL(request.url).origin;
  let returnUrl = `${requestOrigin}/ui`;
  let embedded = false;
  const contentType = request.headers.get('Content-Type') || '';
  if (contentType.includes('application/json')) {
    try {
      const body = await request.json();
      embedded = body.uiMode === 'embedded' && Boolean(env.STRIPE_PUBLISHABLE_KEY);
      if (body.returnUrl && typeof body.returnUrl === 'string') {
        try {
          const parsed = new URL(body.returnUrl);
          if (parsed.origin === requestOrigin) returnUrl = body.returnUrl;
        } catch {
          // Invalid URL -- use default
        }
      }
    } catch {
      // Empty body or invalid JSON is fine -- use default returnUrl
    }
  }

  try {
    // Create Stripe customer if needed
    let customerId = billing.stripeCustomerId;
    if (!customerId) {
      const customer = await createCustomer(env, {
        metadata: { tenantId, wrl: '1' },
      });
      customerId = customer.id;
      await setStripeCustomerId(env.DB, tenantId, customerId);
    }

    // Create Checkout session in subscription mode with usage-based prices
    const pages = embedded
      ? { ui_mode: 'embedded', redirect_on_completion: 'if_required', return_url: returnUrl }
      : { success_url: returnUrl, cancel_url: returnUrl };
    const session = await createCheckoutSession(env, {
      customer: customerId,
      mode: 'subscription',
      'line_items[0][price]': env.STRIPE_CAPTURE_PRICE_ID,
      'line_items[1][price]': env.STRIPE_EIDAS_PRICE_ID,
      // Stripe's month is the one WRL counts in: from the 1st at midnight UTC
      'subscription_data[billing_cycle_anchor_config][day_of_month]': '1',
      'subscription_data[billing_cycle_anchor_config][hour]': '0',
      'subscription_data[billing_cycle_anchor_config][minute]': '0',
      'subscription_data[billing_cycle_anchor_config][second]': '0',
      // For the bill: the name and the address, and the VAT ID of a company
      'tax_id_collection[enabled]': true,
      billing_address_collection: 'required',
      'customer_update[name]': 'auto',
      'customer_update[address]': 'auto',
      ...pages,
    });

    ctx.waitUntil(log(env, 3, 'billing', {
      event: 'billing.checkout_created',
      cip,
      tenantId,
      stripeSessionId: session.id,
      uiMode: embedded ? 'embedded' : 'hosted',
      responseStatus: 200,
    }) ?? Promise.resolve());

    if (embedded) {
      return jsonResponse({ clientSecret: session.client_secret, publishableKey: env.STRIPE_PUBLISHABLE_KEY }, 200, BILLING_CACHE);
    }
    return jsonResponse({ url: session.url }, 200, BILLING_CACHE);
  } catch (err) {
    ctx.waitUntil(log(env, 5, 'billing', {
      event: 'billing.checkout_error',
      cip,
      tenantId,
      error: err.message,
      responseStatus: 500,
    }) ?? Promise.resolve());
    return problemResponse(500, 'Failed to create checkout session', BILLING_CACHE);
  }
}

// ---------------------------------------------------------------------------
// POST /v1/billing/portal
// ---------------------------------------------------------------------------

/**
 * Create a Stripe Customer Portal session for managing subscription/payment.
 *
 * Requires an existing Stripe customer ID (i.e., tenant must have gone
 * through checkout at least once).
 *
 * @param {Request} request
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @returns {Promise<Response>}
 */
export async function handleBillingPortal(request, env, ctx) {
  const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
  const cip = await computeCip(env, clientIp);
  const { tenantId } = env._session;

  const billing = await getTenantBilling(env.DB, tenantId);
  if (!billing) {
    return problemResponse(404, 'Tenant not found', BILLING_CACHE);
  }

  if (!billing.stripeCustomerId) {
    return problemResponse(400, 'No billing account found. Complete checkout first.', BILLING_CACHE);
  }

  const portalRequestOrigin = new URL(request.url).origin;
  let returnUrl = `${portalRequestOrigin}/ui`;
  const contentType = request.headers.get('Content-Type') || '';
  if (contentType.includes('application/json')) {
    try {
      const body = await request.json();
      if (body.returnUrl && typeof body.returnUrl === 'string') {
        try {
          const parsed = new URL(body.returnUrl);
          if (parsed.origin === portalRequestOrigin) returnUrl = body.returnUrl;
        } catch {
          // Invalid URL -- use default
        }
      }
    } catch {
      // Empty body is fine
    }
  }

  try {
    const session = await createPortalSession(env, {
      customer: billing.stripeCustomerId,
      return_url: returnUrl,
    });

    ctx.waitUntil(log(env, 3, 'billing', {
      event: 'billing.portal_created',
      cip,
      tenantId,
      responseStatus: 200,
    }) ?? Promise.resolve());

    return jsonResponse({ url: session.url }, 200, BILLING_CACHE);
  } catch (err) {
    ctx.waitUntil(log(env, 5, 'billing', {
      event: 'billing.portal_error',
      cip,
      tenantId,
      error: err.message,
      responseStatus: 500,
    }) ?? Promise.resolve());
    return problemResponse(500, 'Failed to create portal session', BILLING_CACHE);
  }
}

// ---------------------------------------------------------------------------
// POST /v1/stripe/webhook
// ---------------------------------------------------------------------------

/**
 * Stripe webhook handler. Verifies signature, deduplicates events, and
 * dispatches to event-specific handlers.
 *
 * Supported events:
 *   - checkout.session.completed  → mark payment method added, activate billing
 *   - invoice.payment_failed     → start grace period
 *   - invoice.paid               → clear grace period, reactivate
 *   - customer.subscription.updated → save when the paid plan ends
 *   - customer.subscription.deleted → back to the free plan, or block captures
 *     when a bill isn't paid
 *
 * @param {Request} request
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @returns {Promise<Response>}
 */
export async function handleStripeWebhook(request, env, ctx) {
  const rawBody = await request.text();
  const signatureHeader = request.headers.get('Stripe-Signature');

  // Verify signature
  let event;
  try {
    event = await verifyStripeSignature(
      rawBody,
      signatureHeader,
      env.STRIPE_WEBHOOK_SECRET,
    );
  } catch (err) {
    ctx.waitUntil(log(env, 4, 'billing', {
      event: 'billing.webhook_signature_failed',
      error: err.message,
      responseStatus: 400,
    }) ?? Promise.resolve());
    return problemResponse(400, 'Webhook signature verification failed');
  }

  // Event dedup
  if (await isEventProcessed(env.KV, event.id)) {
    return jsonResponse({ received: true, deduplicated: true });
  }

  // Dispatch by event type
  try {
    await dispatchWebhookEvent(event, env, ctx);
  } catch (err) {
    ctx.waitUntil(log(env, 5, 'billing', {
      event: 'billing.webhook_handler_error',
      stripeEventType: event.type,
      stripeEventId: event.id,
      error: err.message,
      responseStatus: 500,
    }) ?? Promise.resolve());
    // Return 500 so Stripe retries
    return problemResponse(500, 'Webhook handler failed');
  }

  // Mark processed before returning -- must complete before Stripe sees the 200,
  // otherwise a retry during KV write latency could bypass the dedup check.
  await markEventProcessed(env.KV, event.id);

  return jsonResponse({ received: true });
}

/**
 * Route a Stripe webhook event to its handler.
 */
async function dispatchWebhookEvent(event, env, ctx) {
  switch (event.type) {
    case 'checkout.session.completed':
      await handleCheckoutCompleted(event, env, ctx);
      break;
    case 'invoice.created':
      await handleInvoiceCreated(event, env, ctx);
      break;
    case 'invoice.finalized':
      await handleInvoiceFinalized(event, env, ctx);
      break;
    case 'invoice.payment_failed':
      await handleInvoicePaymentFailed(event, env, ctx);
      break;
    case 'invoice.paid':
      await handleInvoicePaid(event, env, ctx);
      break;
    case 'customer.subscription.updated':
      await handleSubscriptionUpdated(event, env, ctx);
      break;
    case 'customer.subscription.deleted':
      await handleSubscriptionDeleted(event, env, ctx);
      break;
    default:
      // Unhandled event types are silently acknowledged
      ctx.waitUntil(log(env, 3, 'billing', {
        event: 'billing.webhook_unhandled',
        stripeEventType: event.type,
        stripeEventId: event.id,
      }) ?? Promise.resolve());
      break;
  }
}

/**
 * checkout.session.completed: tenant has added a payment method via Checkout.
 * Record payment_method_added_at and ensure billing is active.
 */
async function handleCheckoutCompleted(event, env, ctx) {
  const session = event.data?.object;
  const customerId = session?.customer;
  if (!customerId) return;

  const tenant = await getTenantByStripeCustomerId(env.DB, customerId);
  if (!tenant) {
    // Customer might have been created outside WRL -- log and skip
    ctx.waitUntil(log(env, 4, 'billing', {
      event: 'billing.webhook_tenant_not_found',
      stripeEventType: event.type,
      stripeCustomerId: customerId,
    }) ?? Promise.resolve());
    return;
  }

  await setPaymentMethodAdded(env.DB, tenant.id);

  // If tenant was in grace period or blocked, reactivate
  if (tenant.billingStatus !== 'active') {
    await setBillingStatus(env.DB, tenant.id, 'active');
  }

  // No tenant or Stripe ids in analytics (see src/analytics.js).
  if (!isAnalyticsExcluded(env, tenant.id)) {
    ctx.waitUntil(trackServerEvent(env, 'Payment Activated', { path: '/v1/billing/webhook' }) ?? Promise.resolve());
  }

  ctx.waitUntil(log(env, 3, 'billing', {
    event: 'billing.checkout_completed',
    tenantId: tenant.id,
    stripeCustomerId: customerId,
  }) ?? Promise.resolve());
}

/**
 * invoice.created: Stripe has created a draft invoice.
 * Disable auto_advance so the invoice stays in draft until manually finalized.
 * This gives us time to review usage and run a final meter flush before charging.
 * It also gets the note about VAT (INVOICE_FOOTER). Stripe's API has no setting for it on the account.
 */
async function handleInvoiceCreated(event, env, ctx) {
  const invoice = event.data?.object;
  if (!invoice?.id || invoice.status !== 'draft') return;

  const customerId = invoice.customer;
  if (!customerId) return;

  const tenant = await getTenantByStripeCustomerId(env.DB, customerId);
  if (!tenant) return;

  await updateInvoice(env, invoice.id, { auto_advance: false, footer: env.INVOICE_FOOTER });

  ctx.waitUntil(log(env, 3, 'billing', {
    event: 'billing.invoice_draft_held',
    tenantId: tenant.id,
    stripeInvoiceId: invoice.id,
  }) ?? Promise.resolve());
}

/**
 * invoice.finalized: a new invoice has been generated.
 * Dispatches an email notification to the tenant.
 */
async function handleInvoiceFinalized(event, env, ctx) {
  const invoice = event.data?.object;
  const customerId = invoice?.customer;
  if (!customerId) return;

  const tenant = await getTenantByStripeCustomerId(env.DB, customerId);
  if (!tenant) {
    ctx.waitUntil(log(env, 4, 'billing', {
      event: 'billing.webhook_tenant_not_found',
      stripeEventType: event.type,
      stripeCustomerId: customerId,
    }) ?? Promise.resolve());
    return;
  }

  // Nothing to pay: only free captures, or a small amount that moved to the next bill (src/bills.js)
  if (invoice.total === 0) return;

  const amountDue = invoice?.amount_due ?? 0;
  const currency = (invoice?.currency ?? 'eur').toUpperCase();
  const amountFormatted = (amountDue / 100).toFixed(2);

  // Compute billing period from invoice period_start (Unix timestamp)
  const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const periodStart = invoice?.period_start;
  const period = periodStart
    ? (() => { const d = new Date(periodStart * 1000); return `${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`; })()
    : '';

  const baseUrl = env.VERIFICATION_BASE_URL
    ? env.VERIFICATION_BASE_URL.replace(/\/$/, '')
    : 'https://api.webresourceledger.com';

  ctx.waitUntil(dispatchNotification(env, tenant.id, 'invoice_generated', {
    amountFormatted,
    currency,
    period,
    portalUrl: `${baseUrl}/ui#/billing`,
  }).catch(err => log(env, 4, 'email', { event: 'email.dispatch_error', error: err?.message, tenantId: tenant.id })));

  ctx.waitUntil(log(env, 3, 'billing', {
    event: 'billing.invoice_finalized',
    tenantId: tenant.id,
    stripeCustomerId: customerId,
  }) ?? Promise.resolve());
}

/**
 * invoice.payment_failed: start a 7-day grace period.
 * If already in grace period, do nothing (idempotent).
 */
async function handleInvoicePaymentFailed(event, env, ctx) {
  const invoice = event.data?.object;
  const customerId = invoice?.customer;
  if (!customerId) return;

  const tenant = await getTenantByStripeCustomerId(env.DB, customerId);
  if (!tenant) return;

  // Only transition from active to grace_period
  if (tenant.billingStatus === 'active') {
    const gracePeriodEnd = new Date(Date.now() + GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000).toISOString();
    await setBillingStatus(env.DB, tenant.id, 'grace_period', gracePeriodEnd);

    ctx.waitUntil(log(env, 4, 'billing', {
      event: 'billing.grace_period_started',
      tenantId: tenant.id,
      stripeCustomerId: customerId,
      gracePeriodEnd,
    }) ?? Promise.resolve());
  }

  // 3e: Notify tenant of payment failure regardless of prior billing status
  const paymentBaseUrl = env.VERIFICATION_BASE_URL
    ? env.VERIFICATION_BASE_URL.replace(/\/$/, '')
    : 'https://api.webresourceledger.com';
  ctx.waitUntil(dispatchNotification(env, tenant.id, 'payment_failure', {
    gracePeriodEnd: tenant.billingStatus === 'active'
      ? new Date(Date.now() + GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000).toISOString()
      : tenant.gracePeriodEnd,
    portalUrl: `${paymentBaseUrl}/ui#/billing`,
  }).catch(err => log(env, 4, 'email', { event: 'email.dispatch_error', error: err?.message, tenantId: tenant.id })));
}

/**
 * invoice.paid: payment succeeded. Clear any grace period and reactivate.
 * Stripe also sends it for a bill of EUR 0.00, which says nothing about an unpaid one.
 */
async function handleInvoicePaid(event, env, ctx) {
  const invoice = event.data?.object;
  const customerId = invoice?.customer;
  if (!customerId || invoice.total === 0) return;

  const tenant = await getTenantByStripeCustomerId(env.DB, customerId);
  if (!tenant) return;

  if (tenant.billingStatus !== 'active') {
    await setBillingStatus(env.DB, tenant.id, 'active');

    ctx.waitUntil(log(env, 3, 'billing', {
      event: 'billing.reactivated',
      tenantId: tenant.id,
      stripeCustomerId: customerId,
      previousStatus: tenant.billingStatus,
    }) ?? Promise.resolve());
  }
}

/**
 * customer.subscription.updated: the customer cancelled for the end of the
 * month, or took that back. Stripe says either cancel_at or cancel_at_period_end.
 */
async function handleSubscriptionUpdated(event, env, ctx) {
  const subscription = event.data?.object;
  const customerId = subscription?.customer;
  if (!customerId) return;

  const tenant = await getTenantByStripeCustomerId(env.DB, customerId);
  if (!tenant) return;

  const endsAt = subscription.cancel_at
    ?? (subscription.cancel_at_period_end ? subscription.items?.data?.[0]?.current_period_end : null);
  const planEndsAt = endsAt ? new Date(endsAt * 1000).toISOString() : null;
  await setPlanEndsAt(env.DB, tenant.id, planEndsAt);

  ctx.waitUntil(log(env, 3, 'billing', {
    event: 'billing.subscription_updated',
    tenantId: tenant.id,
    stripeCustomerId: customerId,
    planEndsAt,
  }) ?? Promise.resolve());
}

// cancellation_details.reason of a subscription that ended because of an unpaid bill.
// The third value is 'cancellation_requested'.
const UNPAID_REASONS = ['payment_failed', 'payment_disputed'];

/**
 * customer.subscription.deleted: the paid plan is over. A customer who
 * cancelled is on the free plan again. One who didn't pay is blocked, and
 * invoice.paid brings the free plan back.
 */
async function handleSubscriptionDeleted(event, env, ctx) {
  const subscription = event.data?.object;
  const customerId = subscription?.customer;
  if (!customerId) return;

  const tenant = await getTenantByStripeCustomerId(env.DB, customerId);
  if (!tenant) return;

  const reason = subscription.cancellation_details?.reason ?? null;
  await endPaidPlan(env.DB, tenant.id, { unpaid: UNPAID_REASONS.includes(reason) });

  ctx.waitUntil(log(env, 4, 'billing', {
    event: 'billing.subscription_deleted',
    tenantId: tenant.id,
    stripeCustomerId: customerId,
    reason,
  }) ?? Promise.resolve());
}
