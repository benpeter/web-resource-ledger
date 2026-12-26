// tva
// Unit tests for ui-billing.js.
// Tests operate on the exported BILLING_JS string constant and on extracted
// pure-logic helpers (formatCurrency, billingStatusLabel, shouldShowCheckout,
// thresholdPercent, thresholdClass) evaluated via the Function constructor.
// No DOM environment, no fetch, no document -- all assertions target string
// content or the return values of extracted helper logic.

import { describe, it, expect } from 'vitest';
import { BILLING_JS } from '../src/ui/ui-billing.js';
import { UI_CSS } from '../src/ui/ui-css.js';
import { SETTINGS_JS } from '../src/ui/ui-settings.js';
import { miniDocument } from './mini-dom.js';

// ---------------------------------------------------------------------------
// evalFromSource -- extract and return a named function from a JS source string
// ---------------------------------------------------------------------------

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const formatCurrency    = evalFromSource(BILLING_JS, 'formatCurrency');
const billingStatusLabel  = evalFromSource(BILLING_JS, 'billingStatusLabel');
const shouldShowCheckout  = evalFromSource(BILLING_JS, 'shouldShowCheckout');
const thresholdPercent  = evalFromSource(BILLING_JS, 'thresholdPercent');
const thresholdClass    = evalFromSource(BILLING_JS, 'thresholdClass');

// ---------------------------------------------------------------------------
// Partition A -- billingStatusLabel display variants
// ---------------------------------------------------------------------------

describe('billingStatusLabel -- status display variants', () => {
  it('A1: "free" returns a non-empty human label', () => {
    const result = billingStatusLabel('free');
    expect(result).toBeTruthy();
    expect(result.length).toBeGreaterThan(0);
  });

  it('A2: "active" returns a distinct label from "free"', () => {
    expect(billingStatusLabel('active')).not.toBe(billingStatusLabel('free'));
  });

  it('A3: "grace_period" returns a label containing "grace" or "Grace"', () => {
    const result = billingStatusLabel('grace_period');
    expect(result.toLowerCase()).toContain('grace');
  });

  it('A4: "blocked" returns a label containing "blocked" or "Blocked"', () => {
    const result = billingStatusLabel('blocked');
    expect(result.toLowerCase()).toContain('blocked');
  });
});

// ---------------------------------------------------------------------------
// Partition B -- shouldShowCheckout CTA logic
// ---------------------------------------------------------------------------

describe('shouldShowCheckout -- payment method CTA routing', () => {
  it('B1: no payment method + free status returns true (needs checkout)', () => {
    expect(shouldShowCheckout(false, 'free')).toBe(true);
  });

  it('B2: has payment method + active status returns false (use portal)', () => {
    expect(shouldShowCheckout(true, 'active')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Partition C -- eIDAS section visibility (string assertions)
// ---------------------------------------------------------------------------

describe('BILLING_JS -- eIDAS section visibility', () => {
  // eslint-disable-next-line no-new-func
  const shows = new Function(BILLING_JS + '\nreturn billing_showsQualified;')();

  it('C1: shown when the account setting is on', () => {
    expect(shows({ qualifiedTimestamps: { used: 0 } }, { qualifiedTimestamps: true })).toBe(true);
  });

  it('C2: shown when a capture, schedule or site used some with the setting off', () => {
    expect(shows({ qualifiedTimestamps: { used: 3 } }, { qualifiedTimestamps: false })).toBe(true);
    expect(shows({ qualifiedTimestamps: { used: 3 } }, null)).toBe(true);
  });

  it('C3: hidden when the setting is off and none were used', () => {
    expect(shows({ qualifiedTimestamps: { used: 0 } }, { qualifiedTimestamps: false })).toBe(false);
    expect(shows({}, null)).toBe(false);
  });

  it('C4: says how many of the free ones are used, and the charge', () => {
    const doc = { createElement: (tag) => ({ tag, style: {}, children: [], setAttribute() {}, appendChild(el) { this.children.push(el); } }) };
    // eslint-disable-next-line no-new-func
    const build = new Function('document', BILLING_JS + '\nreturn buildEidasSection;')(doc);
    const texts = [];
    (function walk(el) { if (el.textContent) texts.push(el.textContent); el.children.forEach(walk); })(
      build({ qualifiedTimestamps: { used: 80, free: 50, amount: 3, currency: 'EUR' } }));
    expect(texts).toContain('80 (50 free)');
    expect(texts.some((t) => t.includes('3.00'))).toBe(true);
    expect(texts).toContain('First 50 a month free, then EUR 0.10 each. Counts every capture that got one, whether the account setting, a schedule, a site or the capture asked for it.');
  });
});

// ---------------------------------------------------------------------------
// The paid plan ends, and unpaid bills (phase 0364)
// ---------------------------------------------------------------------------

describe('BILLING_JS -- what is on the next bill (phase 0377)', () => {
  // eslint-disable-next-line no-new-func
  const ui = new Function('document', 'formatPeriod', BILLING_JS + '\nreturn { period: buildPeriodSummary, threshold: buildThresholdSection };')(miniDocument(), String);
  const usage = (currentCharges) => ({ billingStatus: 'active', hasPaymentMethod: true, period: '2027-01', billing: { currentCharges, invoiceThreshold: { amount: 5, currency: 'EUR', met: currentCharges.amount >= 5 } } });

  it('says how much is from earlier bills, or taken off', () => {
    const text = (amount) => ui.period(usage({ amount, usage: 1.5, source: 'stripe' })).textContent;
    expect(text(4)).toContain('EUR 2.50 of this is from earlier bills.');
    expect(text(0.5)).toContain('A credit of EUR 1.00 is taken off.');
    for (const none of ['earlier bills', 'credit']) expect(text(1.5)).not.toContain(none);
  });

  it('says what happens to a small amount', () => {
    const text = (amount) => ui.threshold(usage({ amount, usage: amount })).textContent;
    expect(text(2.5)).toContain('Less than EUR 5.00 is not charged. It moves to the next bill.');
    expect(text(5)).not.toContain('It moves to the next bill.');
  });
});

describe('BILLING_JS -- the end of the paid plan', () => {
  // eslint-disable-next-line no-new-func
  const ui = new Function('document', BILLING_JS + '\nreturn { payment: buildPaymentSection, banner: billing_buildStatusBanner };')(miniDocument());
  const day = (iso) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  const PLAN = { billingStatus: 'active', hasPaymentMethod: true, planEndsAt: null };

  it('says when the plan ends and what comes then, and keeps the way to Stripe', () => {
    const planEndsAt = '2027-01-01T13:05:00.000Z';
    const section = ui.payment({ ...PLAN, planEndsAt });
    expect(section.querySelector('.alert').textContent).toBe(`The paid plan ends on ${day(planEndsAt)}. After that you have 200 free captures a month.`);
    expect(section.querySelector('button').textContent).toBe('Manage billing');
  });

  it('says nothing about an end when none is planned', () => {
    expect(ui.payment(PLAN).textContent).not.toContain('ends on');
  });

  it.each(['free', 'active', 'grace_period', 'blocked'])('links the docs page about bills, status %s', (billingStatus) => {
    const link = ui.payment({ billingStatus, hasPaymentMethod: billingStatus === 'active', planEndsAt: null }).querySelector('a');
    expect(link?.textContent).toBe('When the bill comes, failed payments and how to cancel');
    expect(link.href).toBe('https://docs.webresourceledger.com/billing/');
  });

  it('keeps the way to the invoices after the plan has ended', () => {
    const buttons = (hasBillingPortal) => ui.payment({ billingStatus: 'free', hasPaymentMethod: false, planEndsAt: null, hasBillingPortal })
      .querySelectorAll('button').map((b) => b.textContent);
    expect(buttons(true)).toEqual(['Set up billing', 'See your invoices']);
    expect(buttons(false)).toEqual(['Set up billing']);
  });

  it('asks to pay the bill when the account is blocked', () => {
    const banner = ui.banner({ billingStatus: 'blocked', hasPaymentMethod: false });
    expect(banner.textContent).toBe("Captures are paused because a bill isn't paid. Pay it, and they work again.Pay the bill");
    expect(ui.payment({ billingStatus: 'blocked', hasPaymentMethod: false }).querySelector('button').textContent).toBe('Pay the bill');
  });

  it('names the day until which a failed payment can be made up for', () => {
    const gracePeriodEnd = '2027-01-08T10:00:00.000Z';
    expect(ui.banner({ billingStatus: 'grace_period', hasPaymentMethod: true, gracePeriodEnd }).querySelector('p').textContent)
      .toBe(`A payment failed. Pay the bill or update your payment method by ${day(gracePeriodEnd)}, or captures stop.`);
  });
});

// ---------------------------------------------------------------------------
// Partition D -- formatCurrency pure helper
// ---------------------------------------------------------------------------

describe('formatCurrency -- currency formatting', () => {
  it('D1: formatCurrency(0) returns string containing "0.00"', () => {
    expect(formatCurrency(0)).toContain('0.00');
  });

  it('D2: formatCurrency(11.15) returns string containing "11.15"', () => {
    expect(formatCurrency(11.15)).toContain('11.15');
  });

  it('D3: formatCurrency(null) returns string containing "0.00" (defensive)', () => {
    expect(formatCurrency(null)).toContain('0.00');
  });

  it('D4: formatCurrency(1234.5) returns string containing "1234.50" or "1,234.50"', () => {
    const result = formatCurrency(1234.5);
    expect(result).toMatch(/1[,.]?234\.50/);
  });
});

// ---------------------------------------------------------------------------
// Partition D -- thresholdPercent pure helper
// ---------------------------------------------------------------------------

describe('thresholdPercent -- threshold bar percentage', () => {
  it('D5: thresholdPercent(0, 5) returns 0', () => {
    expect(thresholdPercent(0, 5)).toBe(0);
  });

  it('D6: thresholdPercent(2.5, 5) returns 50', () => {
    expect(thresholdPercent(2.5, 5)).toBe(50);
  });

  it('D7: thresholdPercent(5, 5) returns 100', () => {
    expect(thresholdPercent(5, 5)).toBe(100);
  });

  it('D8: thresholdPercent(7, 5) returns 100 (capped at maximum)', () => {
    expect(thresholdPercent(7, 5)).toBe(100);
  });
});

// ---------------------------------------------------------------------------
// Partition D -- thresholdClass pure helper
// ---------------------------------------------------------------------------

describe('thresholdClass -- threshold bar CSS class', () => {
  it('D9: thresholdClass(50) returns empty string (no warning)', () => {
    expect(thresholdClass(50)).toBe('');
  });

  it('D10: thresholdClass(85) returns string containing "warning"', () => {
    expect(thresholdClass(85)).toContain('warning');
  });

  it('D11: thresholdClass(96) returns string containing "critical"', () => {
    expect(thresholdClass(96)).toContain('critical');
  });
});

// ---------------------------------------------------------------------------
// Partition E -- BILLING_JS structural smoke checks
// ---------------------------------------------------------------------------

describe('BILLING_JS -- structural function presence', () => {
  it('E1: contains function renderBilling', () => {
    expect(BILLING_JS).toContain('function renderBilling');
  });

  it('E2: contains function mountBilling', () => {
    expect(BILLING_JS).toContain('function mountBilling');
  });

  it('E3: contains function buildBillingContent', () => {
    expect(BILLING_JS).toContain('function buildBillingContent');
  });

  it('E4: contains function formatCurrency', () => {
    expect(BILLING_JS).toContain('function formatCurrency');
  });

  it('E5: contains function billingStatusLabel', () => {
    expect(BILLING_JS).toContain('function billingStatusLabel');
  });

  it('E6: fetches /v1/account/usage endpoint', () => {
    expect(BILLING_JS).toContain('/v1/account/usage');
  });

  it('E7: references billing-stats-row CSS class', () => {
    expect(BILLING_JS).toContain('billing-stats-row');
  });

  it('E8: sets role="progressbar" on the threshold bar', () => {
    expect(BILLING_JS).toContain('progressbar');
    expect(BILLING_JS).toContain('role');
  });

  it('E9: sets aria-valuetext on the threshold bar', () => {
    expect(BILLING_JS).toContain('aria-valuetext');
  });

  it('E10: sets aria-describedby on Stripe portal and checkout links', () => {
    expect(BILLING_JS).toContain('aria-describedby');
  });
});

// ---------------------------------------------------------------------------
// Partition F -- Security: no innerHTML assignments
// ---------------------------------------------------------------------------

describe('BILLING_JS -- security: no innerHTML assignments', () => {
  it('F1: source contains no innerHTML assignments at all', () => {
    expect(BILLING_JS).not.toContain('innerHTML');
  });
});

// ---------------------------------------------------------------------------
// Partition G -- UI_CSS billing class presence
// ---------------------------------------------------------------------------

describe('UI_CSS -- billing section styles', () => {
  it('G1: contains .billing-stats-row class', () => {
    expect(UI_CSS).toContain('.billing-stats-row');
  });

  it('G2: contains .billing-stat-value class', () => {
    expect(UI_CSS).toContain('.billing-stat-value');
  });

  it('G3: contains .billing-tier-table class', () => {
    expect(UI_CSS).toContain('.billing-tier-table');
  });

  it('G4: contains .billing-tier-active class', () => {
    expect(UI_CSS).toContain('.billing-tier-active');
  });
});

// ---------------------------------------------------------------------------
// Partition G2 -- Regression: Fix 3 -- billing stat spans are display: block
// ---------------------------------------------------------------------------

describe('UI_CSS -- billing stat display (Fix 3 regression)', () => {
  it('G5: billing stat value is display: block', () => {
    // Regression guard: .billing-stat-value must use display:block so each
    // value and label stack vertically in the billing stats row.
    expect(UI_CSS).toContain('.billing-stat-value');
    expect(UI_CSS).toContain('display: block');
  });

  it('G6: billing stat label is display: block', () => {
    expect(UI_CSS).toContain('.billing-stat-label');
    // Both value and label must be block-level; the CSS contains at least one
    // "display: block" rule that applies to billing stat children.
    const idx = UI_CSS.indexOf('.billing-stat-value');
    const section = UI_CSS.slice(idx, idx + 200);
    expect(section).toContain('display: block');
  });
});

// ---------------------------------------------------------------------------
// Partition H -- Separation guard: billing logic must not leak into settings
// ---------------------------------------------------------------------------

describe('SETTINGS_JS -- separation guard', () => {
  it('H1: SETTINGS_JS does not contain billingStatusLabel (billing logic stays in billing module)', () => {
    expect(SETTINGS_JS).not.toContain('billingStatusLabel');
  });
});

// ---------------------------------------------------------------------------
// Partition I -- Regression: Fix B -- billing refresh row dedup (#190)
// ---------------------------------------------------------------------------

describe('BILLING_JS -- buildRefreshRow dedup guard', () => {
  it('I1: buildRefreshRow function body does not render "Status: " text', () => {
    // Extract the buildRefreshRow function body and assert it does not contain
    // the redundant status label that was removed in Fix B.
    const fnStart = BILLING_JS.indexOf('function buildRefreshRow');
    expect(fnStart).toBeGreaterThan(-1);
    // Grab enough text to cover the full function body (up to the next top-level function)
    const fnBody = BILLING_JS.slice(fnStart, fnStart + 600);
    expect(fnBody).not.toContain("'Status: '");
    expect(fnBody).not.toContain('"Status: "');
  });
});

// ---------------------------------------------------------------------------
// Partition J -- Embedded Checkout (backlog #60): Stripe's payment form shows
// in the billing section instead of on checkout.stripe.com
// ---------------------------------------------------------------------------

describe('checkoutAction -- what the checkout response asks the page to do', () => {
  const checkoutAction = evalFromSource(BILLING_JS, 'checkoutAction');

  it('J1: a client secret and publishable key mount the form on the page', () => {
    expect(checkoutAction({ clientSecret: 'cs_test_abc_secret_def', publishableKey: 'pk_test_abc' })).toBe('embedded');
  });

  it('J2: a checkout.stripe.com URL redirects as before', () => {
    expect(checkoutAction({ url: 'https://checkout.stripe.com/c/pay/cs_test_abc' })).toBe('redirect');
  });

  it('J3: a URL elsewhere or a key that is not a publishable one is refused', () => {
    expect(checkoutAction({ url: 'https://evil.example/pay' })).toBe('invalid');
    expect(checkoutAction({ clientSecret: 'cs_test_abc', publishableKey: 'sk_test_abc' })).toBe('invalid');
    expect(checkoutAction({ clientSecret: 'cs_test_abc' })).toBe('invalid');
    expect(checkoutAction(null)).toBe('invalid');
  });
});

describe('BILLING_JS -- Embedded Checkout', () => {
  it('J4: asks the server for the embedded form', () => {
    expect(BILLING_JS).toContain("uiMode: 'embedded'");
  });

  it('J5: loads Stripe.js for the pinned API version from js.stripe.com', () => {
    expect(BILLING_JS).toContain('https://js.stripe.com/basil/stripe.js');
  });

  it('J6: mounts Stripe Embedded Checkout and refreshes billing when it completes', () => {
    expect(BILLING_JS).toContain('initEmbeddedCheckout');
    expect(BILLING_JS).toContain('onComplete');
  });

  it('J7: the setup button no longer says the user leaves the site', () => {
    expect(BILLING_JS).toContain("setupBtn.setAttribute('aria-describedby', 'billing-checkout-desc')");
  });
});

// ---------------------------------------------------------------------------
// The monthly limit (phase 0365)
// ---------------------------------------------------------------------------

describe('BILLING_JS -- the monthly limit', () => {
  const PAYING = { billingStatus: 'active', hasPaymentMethod: true, planEndsAt: null, resetsAt: '2027-01-01T00:00:00.000Z' };
  const limited = (over) => ({ ...PAYING, billing: { monthlyLimit: { amount: 20, currency: 'EUR', used: 12.4, reached: false, ...over } } });
  const settle = () => new Promise((resolve) => { setTimeout(resolve, 80); });

  function page(answer = { ok: true, status: 200, json: async () => ({}) }) {
    const doc = miniDocument();
    const calls = [];
    const apiFetch = async (path, options) => { calls.push([path, options]); return answer; };
    // eslint-disable-next-line no-new-func
    const ui = new Function('document', 'apiFetch', BILLING_JS + `
      refreshBillingData = function() { return Promise.resolve(); };
      return { section: billing_buildLimitSection, live: function(el) { _billingLiveEl = el; } };`)(doc, apiFetch);
    const live = doc.createElement('div');
    ui.live(live);
    return { ui, calls, live };
  }

  it('suggests a limit when a payment method is there and none is set', () => {
    const section = page().ui.section({ ...PAYING, billing: { monthlyLimit: null } });
    expect(section.textContent).toContain('No limit is set, so the bill grows with every capture. Set an amount, and WRL stops for the month before it costs more.');
    expect(section.querySelector('label').textContent).toBe('Stop at EUR  a month');
    expect(section.querySelector('input').value).toBe('');
    expect(section.querySelector('button').textContent).toBe('Set limit');
  });

  it('shows none to an account that pays nothing', () => {
    expect(page().ui.section({ billingStatus: 'free', hasPaymentMethod: false, billing: { monthlyLimit: null } })).toBeNull();
  });

  it('shows how much of the limit is used', () => {
    const section = page().ui.section(limited());
    expect(section.textContent).toContain('EUR 12.40 of EUR 20.00');
    const bar = section.querySelector('[role="progressbar"]');
    expect([bar.getAttribute('aria-label'), bar.getAttribute('aria-valuetext')]).toEqual(['Monthly limit', 'EUR 12.40 of EUR 20.00']);
    expect(section.querySelector('input').value).toBe('20');
    expect(section.querySelector('button').textContent).toBe('Save');
    expect(section.querySelector('.alert')).toBeNull();
  });

  it('says when captures go on after the limit is reached', () => {
    const day = new Date(PAYING.resetsAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
    expect(page().ui.section(limited({ used: 20, reached: true })).querySelector('.alert').textContent)
      .toBe(`The limit is reached. WRL captures nothing more until ${day}, or until you raise the limit.`);
  });

  it.each([
    ['25.5', 25.5, 'Monthly limit set to EUR 25.50.'],
    ['0', 0, 'Monthly limit set to EUR 0.00.'],
    ['', null, 'Monthly limit removed.'],
  ])('saves %j as %j', async (typed, sent, said) => {
    const { ui, calls, live } = page();
    const section = ui.section(limited());
    section.querySelector('input').value = typed;
    section.querySelector('form').dispatch('submit');
    await settle();
    expect(calls[0][0]).toBe('/v1/account/settings');
    expect(calls[0][1]).toMatchObject({ method: 'PATCH', headers: { 'X-WRL-CSRF': '1' } });
    expect(JSON.parse(calls[0][1].body)).toEqual({ monthlyLimit: sent });
    expect(live.textContent).toBe(said);
  });

  it('shows what the API says when it refuses, and can be tried again', async () => {
    const { ui } = page({ ok: false, status: 400, json: async () => ({ detail: "Field 'monthlyLimit' must be an amount" }) });
    const section = ui.section(limited());
    section.querySelector('form').dispatch('submit');
    await settle();
    expect(section.querySelector('[role="alert"]').textContent).toBe("Field 'monthlyLimit' must be an amount");
    expect(section.querySelector('button').disabled).toBe(false);
  });
});
