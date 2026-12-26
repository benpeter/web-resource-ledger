// tva
// Last reviewed: 2026-03-23
export const STRIPE_API_VERSION = '2025-04-30.basil';

const STRIPE_BASE = 'https://api.stripe.com';

/**
 * Recursively flatten a nested object into Stripe bracket-notation keys.
 *
 * Example:
 *   { items: [{ price: 'price_xxx', quantity: 1 }], metadata: { tenantId: 'abc' } }
 *   =>
 *   { 'items[0][price]': 'price_xxx', 'items[0][quantity]': '1', 'metadata[tenantId]': 'abc' }
 *
 * @param {object} obj
 * @param {string} [prefix]
 * @returns {Record<string, string>}
 */
export function flattenParams(obj, prefix = '') {
  const result = {};
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}[${key}]` : key;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(result, flattenParams(value, fullKey));
    } else if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        const itemKey = `${fullKey}[${i}]`;
        if (value[i] !== null && typeof value[i] === 'object') {
          Object.assign(result, flattenParams(value[i], itemKey));
        } else {
          result[itemKey] = String(value[i]);
        }
      }
    } else if (value !== undefined) {
      result[fullKey] = String(value);
    }
  }
  return result;
}

/**
 * Make a request to the Stripe API.
 *
 * Params are form-encoded (application/x-www-form-urlencoded) with bracket
 * notation for nested objects. On non-2xx, throws an Error with Stripe's
 * error message. The API key is never included in thrown errors.
 *
 * @param {{ STRIPE_SECRET_KEY: string }} env
 * @param {'GET'|'POST'|'DELETE'} method
 * @param {string} path  e.g. '/v1/customers'
 * @param {object} [params]
 * @param {string} [idempotencyKey]  Stripe answers a repeated request with the first result, for a day
 * @returns {Promise<object>}
 */
export async function stripeRequest(env, method, path, params, idempotencyKey) {
  let url = `${STRIPE_BASE}${path}`;
  const headers = {
    'Authorization': `Bearer ${env.STRIPE_SECRET_KEY}`,
    'Stripe-Version': STRIPE_API_VERSION,
  };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

  let body;
  if (params && Object.keys(params).length > 0) {
    const encoded = new URLSearchParams(flattenParams(params)).toString();
    if (method === 'GET') {
      url += `?${encoded}`;
    } else {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      body = encoded;
    }
  }

  const response = await fetch(url, { method, headers, body });
  const data = await response.json();

  if (!response.ok) {
    const msg = data?.error?.message ?? `Stripe API error ${response.status}`;
    const type = data?.error?.type ?? 'api_error';
    throw Object.assign(new Error(msg), { stripeErrorType: type, status: response.status });
  }

  return data;
}

/**
 * POST /v1/checkout/sessions
 * @param {{ STRIPE_SECRET_KEY: string }} env
 * @param {object} params
 */
export function createCheckoutSession(env, params) {
  return stripeRequest(env, 'POST', '/v1/checkout/sessions', params);
}

/**
 * POST /v1/billing_portal/sessions
 * @param {{ STRIPE_SECRET_KEY: string }} env
 * @param {object} params
 */
export function createPortalSession(env, params) {
  return stripeRequest(env, 'POST', '/v1/billing_portal/sessions', params);
}

/**
 * POST /v1/customers
 * @param {{ STRIPE_SECRET_KEY: string }} env
 * @param {object} params
 */
export function createCustomer(env, params) {
  return stripeRequest(env, 'POST', '/v1/customers', params);
}

/**
 * Deletes a customer, which also ends its subscriptions. A customer that is gone
 * already is fine: the hourly deletion of an account can stop after this step.
 *
 * @param {object} env
 * @param {string} customerId
 */
export async function deleteCustomer(env, customerId) {
  try {
    await stripeRequest(env, 'DELETE', `/v1/customers/${customerId}`);
  } catch (err) {
    if (err.status !== 404) throw err;
  }
}

/**
 * POST /v1/subscriptions
 * @param {{ STRIPE_SECRET_KEY: string }} env
 * @param {object} params
 */
export function createSubscription(env, params) {
  return stripeRequest(env, 'POST', '/v1/subscriptions', params);
}

/**
 * POST /v1/invoices/:id
 * @param {{ STRIPE_SECRET_KEY: string }} env
 * @param {string} invoiceId
 * @param {object} params
 */
export function updateInvoice(env, invoiceId, params) {
  return stripeRequest(env, 'POST', `/v1/invoices/${invoiceId}`, params);
}

/**
 * GET /v1/invoices: all drafts of the account.
 *
 * @param {{ STRIPE_SECRET_KEY: string }} env
 * @returns {Promise<object[]>}
 */
export async function listDraftInvoices(env) {
  const drafts = [];
  let page;
  do {
    page = await stripeRequest(env, 'GET', '/v1/invoices', { status: 'draft', limit: 100, starting_after: drafts.at(-1)?.id });
    drafts.push(...page.data);
  } while (page.has_more);
  return drafts;
}

/**
 * GET /v1/account: the tax ids of the seller that Stripe puts on a bill when it finalizes it.
 * A draft doesn't have them yet.
 *
 * @param {{ STRIPE_SECRET_KEY: string }} env
 * @returns {Promise<string[]>}
 */
export async function listDefaultTaxIds(env) {
  const { settings } = await stripeRequest(env, 'GET', '/v1/account');
  return settings.invoices.default_account_tax_ids ?? [];
}

/**
 * POST /v1/invoices/:id/finalize, without charging anybody. At EUR 0.00 the invoice is paid then.
 *
 * @param {{ STRIPE_SECRET_KEY: string }} env
 * @param {string} invoiceId
 */
export function finalizeInvoice(env, invoiceId) {
  return stripeRequest(env, 'POST', `/v1/invoices/${invoiceId}/finalize`, { auto_advance: false });
}

/**
 * POST /v1/invoiceitems: a line on a draft (`invoice`), or on the next bill (`subscription`).
 *
 * @param {{ STRIPE_SECRET_KEY: string }} env
 * @param {object} params
 * @param {string} idempotencyKey
 */
export function createInvoiceItem(env, params, idempotencyKey) {
  return stripeRequest(env, 'POST', '/v1/invoiceitems', params, idempotencyKey);
}

/**
 * GET /v1/invoiceitems: what waits for the next bill of a customer.
 *
 * @param {{ STRIPE_SECRET_KEY: string }} env
 * @param {string} customer
 * @returns {Promise<object[]>}
 */
export async function listPendingItems(env, customer) {
  return (await stripeRequest(env, 'GET', '/v1/invoiceitems', { customer, pending: true, limit: 100 })).data;
}

/**
 * GET /v1/subscriptions/:id
 * @param {{ STRIPE_SECRET_KEY: string }} env
 * @param {string} subscriptionId
 */
export function getSubscription(env, subscriptionId) {
  return stripeRequest(env, 'GET', `/v1/subscriptions/${subscriptionId}`);
}

/**
 * GET /v1/billing/meters: the ids of the active meters by event name.
 *
 * @param {{ STRIPE_SECRET_KEY: string }} env
 * @returns {Promise<Record<string, string>>}
 */
export async function listMeters(env) {
  const { data } = await stripeRequest(env, 'GET', '/v1/billing/meters', { status: 'active', limit: 100 });
  return Object.fromEntries(data.map((m) => [m.event_name, m.id]));
}

/**
 * What a meter counted for the customer and the period of an invoice. Stripe takes
 * full minutes only.
 *
 * @param {{ STRIPE_SECRET_KEY: string }} env
 * @param {string} meterId
 * @param {{ customer: string, period_start: number, period_end: number }} invoice
 * @returns {Promise<number>}
 */
export async function countedByMeter(env, meterId, invoice) {
  const { data } = await stripeRequest(env, 'GET', `/v1/billing/meters/${meterId}/event_summaries`, {
    customer: invoice.customer,
    start_time: Math.floor(invoice.period_start / 60) * 60,
    end_time: Math.ceil(invoice.period_end / 60) * 60,
  });
  return data.reduce((sum, s) => sum + s.aggregated_value, 0);
}

/**
 * POST /v1/billing/meter_events
 * @param {{ STRIPE_SECRET_KEY: string }} env
 * @param {object} params
 */
export function reportMeterEvent(env, params) {
  return stripeRequest(env, 'POST', '/v1/billing/meter_events', params);
}

/**
 * The next bill of a customer as it is now (POST /v1/invoices/create_preview), or
 * null without a subscription. It is behind: usage reported a minute ago can be missing.
 *
 * @param {{ STRIPE_SECRET_KEY: string }} env
 * @param {string} customerId
 * @returns {Promise<object|null>}
 */
export async function getUpcomingInvoice(env, customerId) {
  const { data: [subscription] } = await stripeRequest(env, 'GET', '/v1/subscriptions', { customer: customerId, limit: 1 });
  if (!subscription) return null;
  return stripeRequest(env, 'POST', '/v1/invoices/create_preview', { subscription: subscription.id });
}
