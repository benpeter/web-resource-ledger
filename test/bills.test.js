// tva
// The daily look at the bills (phase 0377): amounts under EUR 5 move to the next bill,
// bills of EUR 0.00 are closed, the rest is in an email to the operator. Stripe is a
// small copy of it in memory; a run with the real one is in docs/evolution/0377-bills-email.

import { env } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { runBills } from '../src/bills.js';
import { getNextBillExtras, setPaymentMethodAdded, setStripeCustomerId } from '../src/db.js';
import { cleanDb, seedGithubUser } from './fixtures.js';

const at = (iso) => Date.parse(iso) / 1000;
const SIX = new Date('2027-01-01T06:00:00Z');
const METERS = [{ id: 'mtr_c', event_name: 'captures' }, { id: 'mtr_e', event_name: 'eidas_timestamps' }];

let stripe;
let mails;

/** Stripe in memory: draft invoices, invoice items, what the meters counted. */
function fakeStripe() {
  const s = { invoices: [], items: [], counted: {}, subscriptions: {}, ownNumbers: null, calls: [], fail: () => false };
  const invoiceOf = (id) => s.invoices.find((i) => i.id === id);
  s.answer = async (url, init) => {
    const { pathname: path, searchParams: query } = new URL(url);
    const body = new URLSearchParams(init.body ?? '');
    const call = `${init.method} ${path}`;
    s.calls.push(call);
    if (s.fail(call, body)) return Response.json({ error: { message: 'Stripe is down' } }, { status: 503 });
    if (call === 'GET /v1/invoices') return Response.json({ data: s.invoices.filter((i) => i.status === query.get('status')), has_more: false });
    if (call === 'GET /v1/account') return Response.json({ settings: { invoices: { default_account_tax_ids: s.ownNumbers } } });
    if (call === 'GET /v1/billing/meters') return Response.json({ data: METERS });
    const [, meter] = path.match(/^\/v1\/billing\/meters\/(\w+)\/event_summaries$/) ?? [];
    if (meter) {
      const { event_name: name } = METERS.find((m) => m.id === meter);
      const month = new Date(query.get('end_time') * 1000 - 1).toISOString().slice(0, 7);
      const value = s.counted[`${query.get('customer')} ${month} ${name}`];
      return Response.json({ data: value ? [{ aggregated_value: value }] : [] });
    }
    if (call === 'GET /v1/invoiceitems') return Response.json({ data: s.items.filter((i) => i.customer === query.get('customer') && !i.invoice) });
    if (call === 'POST /v1/invoiceitems') {
      const key = init.headers['Idempotency-Key'];
      const known = s.items.find((i) => i.key === key);
      if (known) return Response.json(known);
      const item = {
        id: `ii_${s.items.length + 1}`, key, customer: body.get('customer'), invoice: body.get('invoice'), subscription: body.get('subscription'),
        amount: Number(body.get('amount')), description: body.get('description'),
        metadata: Object.fromEntries([...body].filter(([k]) => k.startsWith('metadata[')).map(([k, v]) => [k.slice(9, -1), v])),
      };
      s.items.push(item);
      const invoice = invoiceOf(item.invoice);
      if (invoice) {
        invoice.lines.data.push({ description: item.description, amount: item.amount, metadata: item.metadata, parent: { type: 'invoice_item_details' } });
        invoice.total += item.amount;
      }
      return Response.json(item);
    }
    const [, finalized] = path.match(/^\/v1\/invoices\/(\w+)\/finalize$/) ?? [];
    if (finalized) {
      const invoice = invoiceOf(finalized);
      invoice.status = 'paid';
      invoice.autoAdvance = body.get('auto_advance');
      return Response.json(invoice);
    }
    const [, updated] = path.match(/^\/v1\/invoices\/(in_\w+)$/) ?? [];
    if (updated) {
      const invoice = invoiceOf(updated);
      if (invoice.status !== 'draft') return Response.json({ error: { message: 'This invoice cannot be updated.' } }, { status: 400 });
      return Response.json(Object.assign(invoice, Object.fromEntries(body)));
    }
    const [, sub] = path.match(/^\/v1\/subscriptions\/(\w+)$/) ?? [];
    if (sub) return Response.json({ id: sub, status: s.subscriptions[sub] ?? 'active' });
    if (call === 'GET /v1/subscriptions') return Response.json({ data: [{ id: `sub_${query.get('customer')}` }] });
    if (call === 'POST /v1/invoices/create_preview') {
      const open = s.items.filter((i) => i.subscription === body.get('subscription') && !i.invoice);
      return Response.json({
        currency: 'eur', period_end: at('2027-02-01T00:00:00Z'), amount_due: open.reduce((sum, i) => sum + i.amount, 0),
        lines: { data: open.map((i) => ({ amount: i.amount, parent: { type: 'invoice_item_details' } })) },
      });
    }
    throw new Error(`Unexpected request: ${call}`);
  };
  return s;
}

/** An account with a paid plan and its usage of a month, counted alike by WRL and Stripe. */
async function payer(n, login, { captures = 0, eidas = 0, month = '2026-12' } = {}) {
  const tenantId = `gh-${n}`;
  const customer = `cus_${n}`;
  await seedGithubUser(env.DB, { githubId: n, githubLogin: login, tenantId });
  await setStripeCustomerId(env.DB, tenantId, customer);
  await setPaymentMethodAdded(env.DB, tenantId);
  await env.DB.prepare('INSERT INTO usage_counters (tenant_id, period, capture_count, eidas_capture_count) VALUES (?, ?, ?, ?)').bind(tenantId, month, captures, eidas).run();
  stripe.counted[`${customer} ${month} captures`] = captures;
  stripe.counted[`${customer} ${month} eidas_timestamps`] = eidas;
  return { tenantId, customer };
}

/** The draft of a month. `shown`: usage in cents that the draft shows, before the last hour is on it. */
function draft(customer, { id = `in_${customer}`, shown = 0, start = '2026-12-10T13:16:23Z', end = '2027-01-01T00:00:00Z', others = [], ...rest } = {}) {
  const lines = [
    { description: 'Web Capture', amount: shown, metadata: {}, parent: { type: 'subscription_item_details' } },
    ...others.map(([description, amount]) => ({ description, amount, metadata: {}, parent: { type: 'invoice_item_details' } })),
  ];
  const invoice = {
    id, customer, status: 'draft', footer: 'Test footer', currency: 'eur', livemode: true, created: at(end), period_start: at(start), period_end: at(end),
    parent: { type: 'subscription_details', subscription_details: { subscription: `sub_${customer}` } },
    total: lines.reduce((sum, l) => sum + l.amount, 0), lines: { data: lines, has_more: false }, ...rest,
  };
  stripe.invoices.push(invoice);
  return invoice;
}

const billsEnv = (extra = {}) => ({ ...env, OPERATOR_REPORT_EMAIL: 'ops@example.com', RESEND_API_KEY: 're_test', ...extra });
const run = (now = SIX, extra) => runBills(billsEnv(extra), now);
const text = () => mails.at(-1).text;

let resendIsDown;
beforeEach(async () => {
  await cleanDb(env.DB);
  for (const { name } of (await env.KV.list({ prefix: 'bills:' })).keys) await env.KV.delete(name);
  stripe = fakeStripe();
  mails = [];
  resendIsDown = false;
  vi.useFakeTimers({ now: SIX, toFake: ['Date'] });
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    if (String(url).startsWith('https://api.stripe.com/')) return stripe.answer(url, init);
    if (String(url) === 'https://api.resend.com/emails') {
      if (resendIsDown) return new Response('no', { status: 500 });
      mails.push(JSON.parse(init.body));
      return Response.json({ id: 'mail' });
    }
    throw new Error(`Unexpected request: ${url}`);
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('an amount under EUR 5', () => {
  it('moves to the next bill, and the customer can read where it went', async () => {
    const { tenantId, customer } = await payer(1, 'small', { captures: 250 });
    const invoice = draft(customer, { shown: 200 }); // 10 captures of the last hour are not on it yet

    await run();

    expect(invoice).toMatchObject({ status: 'paid', autoAdvance: 'false' });
    expect(stripe.items).toMatchObject([
      { customer, invoice: invoice.id, amount: -250, description: 'Moved to the next bill: less than EUR 5.00' },
      { customer, invoice: null, subscription: 'sub_cus_1', amount: 250, description: 'From the bill for December 2026' },
    ]);
    expect(await getNextBillExtras(env.DB, tenantId, '2027-01')).toBe(250);
    expect(mails).toHaveLength(1);
    expect(mails[0].subject).toBe('WRL bills: none to send');
    expect(text()).toContain('Amounts under EUR 5.00 moved to the next bill: 1');
  });

  it.each([
    ['the line on this bill', (call, body) => call === 'POST /v1/invoiceitems' && body.get('invoice')],
    ['the item for the next bill', (call, body) => call === 'POST /v1/invoiceitems' && body.get('subscription')],
    ['the end of this bill', (call) => call.endsWith('/finalize')],
  ])('is moved once when Stripe fails at %s', async (_step, fail) => {
    const { customer } = await payer(1, 'small', { captures: 250 });
    const invoice = draft(customer, { shown: 250 });
    stripe.fail = fail;
    await run();
    expect(invoice.status).toBe('draft');
    expect(mails[0].subject).toBe('WRL bills: none to send, 1 to check');
    expect(text()).toContain("Stripe refused a step: Stripe is down. WRL tries again tomorrow. Don't send this one before.");

    stripe.fail = () => false;
    stripe.items.forEach((i) => { i.key = null; }); // Stripe forgets the keys after a day
    await run(new Date('2027-01-02T06:00:00Z'));
    expect(stripe.items.map((i) => i.amount)).toEqual([-250, 250]);
    expect(invoice.status).toBe('paid');
    expect(mails[1].subject).toBe('WRL bills: none to send');
  });

  it('stays when the counts differ, and the email says so', async () => {
    const { customer } = await payer(1, 'small', { captures: 230, eidas: 3 });
    stripe.counted['cus_1 2026-12 captures'] = 20;
    const invoice = draft(customer);

    await run();

    expect(invoice.status).toBe('draft');
    expect(stripe.items).toEqual([]);
    expect(mails[0].subject).toBe('WRL bills: none to send, 1 to check');
    expect(text()).toContain("Stripe counted 20 captures, WRL 230. Don't send this one before you know why.");
    expect(text()).not.toContain('timestamps, WRL');
  });

  it('stays on the last bill after a cancellation', async () => {
    const { customer } = await payer(1, 'gone', { captures: 250 });
    stripe.subscriptions.sub_cus_1 = 'canceled';
    const invoice = draft(customer, { shown: 250 });

    await run();

    expect(invoice.status).toBe('draft');
    expect(stripe.items).toEqual([]);
    expect(mails[0].subject).toBe('WRL bills: 1 to send, EUR 2.50');
    expect(text()).toContain('The plan has ended, so there is no next bill. You decide if you send it.');
  });

  it('is on the bill of the month after, with what that month costs', async () => {
    const { customer } = await payer(1, 'small', { captures: 270, month: '2027-01' });
    draft(customer, { shown: 350, start: '2027-01-01T00:00:00Z', end: '2027-02-01T00:00:00Z', others: [['From the bill for December 2026', 250]] });

    await run(new Date('2027-02-01T06:00:00Z'));

    expect(stripe.items).toEqual([]);
    expect(mails[0].subject).toBe('WRL bills: 1 to send, EUR 6.00');
    expect(text()).toContain('January 2027: EUR 6.00');
  });
});

describe('a bill of EUR 0.00', () => {
  it('is closed and only counted', async () => {
    const { customer } = await payer(1, 'free', { captures: 180 });
    const invoice = draft(customer);
    await run();
    expect(invoice).toMatchObject({ status: 'paid', autoAdvance: 'false' });
    expect(stripe.items).toEqual([]);
    expect(mails[0].subject).toBe('WRL bills: none to send');
    expect(text()).toContain('Bills of EUR 0.00 closed: 1');
  });
});

describe('the email', () => {
  it('lists the bills, oldest first, with what is needed to send them', async () => {
    const second = await payer(2, 'octocat', { captures: 1000 });
    const first = await payer(1, 'hubot', { captures: 300, eidas: 60, month: '2026-11' });
    draft(second.customer, { shown: 4000 });
    draft(first.customer, { shown: 600, start: '2026-11-01T00:00:00Z', end: '2026-12-01T00:00:00Z', livemode: false });

    await run(new Date('2027-01-03T06:00:00Z'));

    expect(mails[0]).toMatchObject({ to: ['ops@example.com'], from: 'WRL Reports <notifications@webresourceledger.com>', subject: 'WRL bills: 2 to send, EUR 46.00' });
    const [one, two] = [text().indexOf('hubot'), text().indexOf('octocat')];
    expect(one).toBeGreaterThan(0);
    expect(two).toBeGreaterThan(one);
    expect(text()).toContain([
      '1. hubot (GitHub), gh-1',
      '   November 2026: EUR 6.00, 300 captures, 60 qualified timestamps',
      '   waits since 2026-12-01, 33 days',
      '   https://dashboard.stripe.com/test/invoices/in_cus_1',
    ].join('\n'));
    expect(text()).toContain('https://dashboard.stripe.com/invoices/in_cus_2');
    expect(text()).toContain('Turn on automatic collection');
  });

  it('comes every day, also when there is nothing', async () => {
    await run();
    expect(mails.map((m) => m.subject)).toEqual(['WRL bills: none to send']);
    await run(new Date('2027-01-02T06:00:00Z'));
    expect(mails).toHaveLength(2);
  });

  it('comes once a day, not before 06:00 UTC, and on the first day at the next full hour', async () => {
    await run(new Date('2027-01-01T05:00:00Z'));
    expect(stripe.calls).toEqual([]);
    await run(new Date('2027-01-01T14:00:00Z'));
    await run(new Date('2027-01-01T15:00:00Z'));
    expect(mails).toHaveLength(1);
  });

  it('is tried again at the next full hour, and still knows what the first try moved', async () => {
    const { customer } = await payer(1, 'small', { captures: 250 });
    draft(customer, { shown: 250 });
    resendIsDown = true;
    await run();
    expect(mails).toEqual([]);

    resendIsDown = false;
    await run(new Date('2027-01-01T07:00:00Z'));
    expect(text()).toContain('Amounts under EUR 5.00 moved to the next bill: 1');
  });

  it('says at the last try of the day that it could not be built', async () => {
    stripe.fail = () => true;
    await run();
    await run(new Date('2027-01-01T22:00:00Z'));
    expect(mails).toEqual([]);
    await run(new Date('2027-01-01T23:00:00Z'));
    expect(mails.map((m) => m.subject)).toEqual(['WRL bills: could not be built']);
    expect(text()).toContain('Stripe is down');
  });

  it('is not sent without an address, and small amounts still move', async () => {
    const { customer } = await payer(1, 'small', { captures: 250 });
    const invoice = draft(customer, { shown: 250 });
    await run(SIX, { OPERATOR_REPORT_EMAIL: undefined });
    expect(invoice.status).toBe('paid');
    expect(mails).toEqual([]);
  });
});

describe('a bill that tax law wants more from (phase 0378)', () => {
  const FOREIGN = 'The customer gave a VAT ID from another EU country (FR40303265045). This bill needs a look with your tax adviser before it goes out.';
  const NUMBER = 'Over EUR 250.00 a bill needs your tax number, and this one has none. Add it in Stripe before you send it.';

  it.each([
    ['a VAT ID from France', { customer_tax_ids: [{ type: 'eu_vat', value: 'FR40303265045' }] }, FOREIGN],
    ['a German VAT ID', { customer_tax_ids: [{ type: 'eu_vat', value: 'DE123456789' }] }, null],
    ['a number from outside the EU', { customer_tax_ids: [{ type: 'ch_vat', value: 'CHE-123.456.788 MWST' }] }, null],
  ])('%s', async (_name, fields, line) => {
    const { customer } = await payer(1, 'company', { captures: 1000 });
    draft(customer, { shown: 4000, ...fields });
    await run();
    expect(mails[0].subject).toBe(line ? 'WRL bills: none to send, 1 to check' : 'WRL bills: 1 to send, EUR 40.00');
    if (line) expect(text()).toContain(line);
    else expect(text()).not.toContain('VAT ID');
  });

  it.each([
    ['EUR 250.00', 5200, {}, null, false],
    ['EUR 250.05', 5201, {}, null, true],
    ["EUR 250.05 with the seller's number", 5201, { account_tax_ids: ['atxi_1'] }, null, false],
    // Stripe puts the default of the account on a bill when it finalizes it, so the draft has none
    ["EUR 250.05 when the account's settings have the number", 5201, {}, ['atxi_1'], false],
  ])('%s', async (_name, captures, fields, ownNumbers, missing) => {
    stripe.ownNumbers = ownNumbers;
    const { customer } = await payer(1, 'much', { captures });
    draft(customer, { shown: (captures - 200) * 5, ...fields });
    await run();
    expect(text().includes(NUMBER)).toBe(missing);
    expect(mails[0].subject).toBe(missing ? 'WRL bills: none to send, 1 to check' : `WRL bills: 1 to send, EUR ${captures === 5200 ? '250.00' : '250.05'}`);
  });
});

describe('the note about VAT (phase 0378)', () => {
  it('is put on a draft that has none, also on one that is closed', async () => {
    const { customer: big } = await payer(1, 'big', { captures: 1000 });
    const { customer: small } = await payer(2, 'small', { captures: 250 });
    const sent = draft(big, { shown: 4000, footer: null });
    const closed = draft(small, { shown: 250, footer: null });
    await run();
    expect(sent.footer).toBe('Test footer');
    expect(closed).toMatchObject({ status: 'paid', footer: 'Test footer' });
  });

  it('is on no bill of a self-hosted WRL that has none', async () => {
    const { customer } = await payer(1, 'big', { captures: 1000 });
    const invoice = draft(customer, { shown: 4000, footer: null });
    await run(SIX, { INVOICE_FOOTER: undefined });
    expect(invoice.footer).toBeNull();
    expect(mails[0].subject).toBe('WRL bills: 1 to send, EUR 40.00');
  });
});

describe('drafts that are not a month of an account', () => {
  it('leaves the bill of a customer WRL does not know alone', async () => {
    const invoice = draft('cus_other_business', { shown: 300 });
    await run();
    expect(invoice.status).toBe('draft');
    expect(stripe.items).toEqual([]);
    expect(mails[0].subject).toBe('WRL bills: none to send');
  });

  it("does nothing without Stripe's key", async () => {
    await run(SIX, { STRIPE_SECRET_KEY: undefined });
    expect(stripe.calls).toEqual([]);
    expect(mails).toEqual([]);
  });
});
