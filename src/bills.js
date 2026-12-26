// tva
/**
 * bills.js -- the daily look at the bills Stripe made (phase 0377).
 *
 * Every bill stays a draft until the operator sends it (handleInvoiceCreated in
 * src/billing.js). Once a day this goes through the drafts of WRL's accounts:
 *
 *   - less than EUR 5 moves to the next bill: a negative line on this one and an
 *     item for the next one, both named for the customer. Then this bill is at
 *     EUR 0.00 and is closed.
 *   - bills of EUR 0.00 are closed.
 *   - the rest is in an email to OPERATOR_REPORT_EMAIL, which also comes when
 *     there is nothing to send.
 *
 * Both only happen when Stripe counted what WRL counted. A draft doesn't show the
 * usage that was reported after it was made, so the count comes from Stripe's
 * meters and the amount from WRL's prices.
 *
 * It runs at every full hour from 06:00 UTC until it is done for the day. The state
 * of an invoice says how far it got, so it can stop anywhere and start again.
 *
 * Tests: test/bills.test.js
 */

import { computePeriod, getTenantByStripeCustomerId } from './db.js';
import { log } from './log.js';
import { saveNextBill } from './meter-reporter.js';
import { sendMail } from './operator-report.js';
import { calculateCharges, calculateEidasCharge, INVOICE_THRESHOLD_EUR } from './pricing.js';
import { formatEur } from './quotas.js';
import { countedByMeter, createInvoiceItem, finalizeInvoice, getSubscription, listDefaultTaxIds, listDraftInvoices, listMeters, listPendingItems, updateInvoice } from './stripe.js';

const FIRST_HOUR = 6;
const LAST_HOUR = 23;
const DAY_MS = 24 * 60 * 60 * 1000;
// Up to this amount a German bill needs no tax number of the seller (§ 33 UStDV)
const SMALL_BILL_CENTS = 25000;

// What the customer reads on the two bills
const MOVED = 'Moved to the next bill: less than EUR 5.00';
const FROM = 'From the bill for';

const eur = (cents) => formatEur(cents / 100);
const monthName = (period) => new Date(`${period}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** What WRL counted for an account in a month, and who it is. */
async function readAccount(env, tenantId, period) {
  const row = await env.DB.prepare(
    `SELECT g.github_login AS login, (SELECT e.email FROM email_users e WHERE e.tenant_id = t.id LIMIT 1) AS email,
            COALESCE(u.capture_count, 0) AS captures, COALESCE(u.eidas_capture_count, 0) AS timestamps
     FROM tenants t LEFT JOIN github_users g ON g.tenant_id = t.id
     LEFT JOIN usage_counters u ON u.tenant_id = t.id AND u.period = ?
     WHERE t.id = ? LIMIT 1`,
  ).bind(period, tenantId).first();
  return {
    who: `${row.login ? `${row.login} (GitHub)` : (row.email ?? 'no name')}, ${tenantId}`,
    counted: { captures: row.captures, timestamps: row.timestamps },
  };
}

/**
 * Move the amount of a bill to the next one, or finish what an earlier run began.
 *
 * @param {object} env
 * @param {object} bill
 * @param {object|undefined} line  the line that an earlier run left on this bill
 */
async function moveToNextBill(env, bill, line) {
  const { invoice, period } = bill;
  const cents = line ? -line.amount : bill.cents;
  const item = { customer: invoice.customer, currency: 'eur' };
  if (!line) {
    await createInvoiceItem(env, { ...item, invoice: invoice.id, amount: -cents, description: MOVED, metadata: { wrl: 'moved' } }, `moved-${invoice.id}`);
    bill.cents = 0;
  }
  const pending = await listPendingItems(env, invoice.customer);
  if (!pending.some((i) => i.metadata?.from_invoice === invoice.id)) {
    await createInvoiceItem(env, {
      ...item, subscription: bill.subscription, amount: cents, description: `${FROM} ${monthName(period)}`, metadata: { from_invoice: invoice.id },
    }, `from-${invoice.id}`);
  }
}

/**
 * Move, close or list one draft.
 *
 * @param {object} env
 * @param {object} meters  meter ids by event name
 * @param {object} bill    { invoice, tenantId }, gets what the email needs
 * @returns {Promise<'moved'|'closed'|'listed'>}
 */
async function handleDraft(env, meters, bill) {
  const { invoice } = bill;
  // From before WRL put it on each draft, or its webhook didn't get through
  if (!invoice.footer && env.INVOICE_FOOTER) await updateInvoice(env, invoice.id, { footer: env.INVOICE_FOOTER });
  bill.period = computePeriod(new Date(invoice.period_end * 1000 - 1));
  Object.assign(bill, await readAccount(env, bill.tenantId, bill.period));
  bill.subscription = invoice.parent?.subscription_details?.subscription;
  if (!bill.subscription) return 'listed'; // made by hand in the dashboard

  const [captures, timestamps] = [
    await countedByMeter(env, meters.captures, invoice),
    await countedByMeter(env, meters.eidas_timestamps, invoice),
  ];
  bill.stripeCounted = { captures, timestamps };
  const { lines } = invoice;
  const shown = lines.data.filter((l) => l.parent?.type === 'subscription_item_details').reduce((sum, l) => sum + l.amount, 0);
  const usage = Math.round((calculateCharges(captures).amount + calculateEidasCharge(timestamps)) * 100);
  bill.cents = invoice.total - shown + usage;
  if (captures !== bill.counted.captures || timestamps !== bill.counted.timestamps) return 'listed';

  const line = lines.data.find((l) => l.metadata?.wrl === 'moved');
  let moves = Boolean(line);
  if (!moves && bill.cents > 0 && bill.cents < INVOICE_THRESHOLD_EUR * 100) {
    bill.isLast = (await getSubscription(env, bill.subscription)).status === 'canceled';
    moves = !bill.isLast;
  }
  if (moves) await moveToNextBill(env, bill, line);
  if (bill.cents !== 0) return 'listed';

  const { total } = await finalizeInvoice(env, invoice.id);
  if (total !== 0) await log(env, 5, 'billing', { event: 'billing.closed_bill_not_zero', stripeInvoiceId: invoice.id, tenantId: bill.tenantId, total });
  if (!moves) return 'closed';
  await saveNextBill(env, bill.tenantId, invoice.customer);
  return 'moved';
}

/**
 * Go through all drafts, oldest first.
 *
 * @param {object} env
 * @param {{ moved: number, closed: number }} state  counted up
 * @returns {Promise<object[]>}  the bills that are left for the operator
 */
async function goThroughDrafts(env, state) {
  const drafts = (await listDraftInvoices(env)).sort((a, b) => a.created - b.created);
  const meters = drafts.length ? await listMeters(env) : {};
  const left = [];
  for (const invoice of drafts) {
    const tenant = await getTenantByStripeCustomerId(env.DB, invoice.customer);
    if (!tenant) continue; // not a customer of WRL
    const bill = { invoice, tenantId: tenant.id, who: tenant.id, cents: invoice.total };
    try {
      const done = await handleDraft(env, meters, bill);
      if (done === 'listed') {
        bill.needsTaxNumber = bill.cents > SMALL_BILL_CENTS && !invoice.account_tax_ids?.length && !(await listDefaultTaxIds(env)).length;
        left.push(bill);
      } else {
        state[done] += 1;
      }
    } catch (err) {
      bill.error = String(err?.message ?? err).slice(0, 200);
      left.push(bill);
      await log(env, 4, 'billing', { event: 'billing.bill_error', stripeInvoiceId: invoice.id, tenantId: tenant.id, error: bill.error });
    }
  }
  return left;
}

/** Reasons not to send a bill yet, each a sentence for the email. */
function warnings({ invoice, needsTaxNumber, error, counted, stripeCounted }) {
  if (error) return [`Stripe refused a step: ${error.replace(/\.$/, '')}. WRL tries again tomorrow. Don't send this one before.`];
  const lines = [['captures', 'captures'], ['timestamps', 'qualified timestamps']]
    .filter(([key]) => stripeCounted && counted[key] !== stripeCounted[key])
    .map(([key, name]) => `Stripe counted ${stripeCounted[key]} ${name}, WRL ${counted[key]}. Don't send this one before you know why.`);
  // A company in another EU country owes the VAT itself, and its bill says so (§ 14a UStG). WRL has no rule for that.
  const foreign = invoice.customer_tax_ids?.find((id) => id.type === 'eu_vat' && !id.value.startsWith('DE'));
  if (foreign) lines.push(`The customer gave a VAT ID from another EU country (${foreign.value}). This bill needs a look with your tax adviser before it goes out.`);
  if (needsTaxNumber) lines.push(`Over ${eur(SMALL_BILL_CENTS)} a bill needs your tax number, and this one has none. Add it in Stripe before you send it.`);
  return lines;
}

/**
 * Subject and text of the email.
 *
 * @param {object[]} bills  from goThroughDrafts
 * @param {{ moved: number, closed: number }} state
 * @param {Date} now
 */
export function renderBills(bills, state, now) {
  const listed = bills.map((bill) => ({ ...bill, warnings: warnings(bill) }));
  const ready = listed.filter((b) => b.warnings.length === 0);
  const toCheck = listed.length - ready.length;
  const sum = ready.reduce((total, b) => total + b.cents, 0);
  const subject = `WRL bills: ${ready.length ? `${ready.length} to send, ${eur(sum)}` : 'none to send'}${toCheck ? `, ${toCheck} to check` : ''}`;

  const lines = [listed.length ? 'Drafts in Stripe that wait for you, oldest first:' : 'No draft in Stripe waits for you.', ''];
  listed.forEach((b, i) => {
    const days = Math.floor((now.getTime() - b.invoice.created * 1000) / DAY_MS);
    lines.push(
      `${i + 1}. ${b.who}`,
      `   ${b.period ? `${monthName(b.period)}: ` : ''}${eur(b.cents)}${b.stripeCounted ? `, ${b.stripeCounted.captures} captures, ${b.stripeCounted.timestamps} qualified timestamps` : ''}`,
      `   waits since ${new Date(b.invoice.created * 1000).toISOString().slice(0, 10)}${days ? `, ${days} ${days === 1 ? 'day' : 'days'}` : ''}`,
      `   https://dashboard.stripe.com/${b.invoice.livemode ? '' : 'test/'}invoices/${b.invoice.id}`,
      ...(b.isLast ? ['   The plan has ended, so there is no next bill. You decide if you send it.'] : []),
      ...b.warnings.map((w) => `   ${w}`),
      '',
    );
  });
  if (listed.length) {
    lines.push(
      'To send one: open the link, click the menu with the three dots and choose "Turn on automatic collection".',
      'Stripe then finalizes the bill and charges the card, and WRL emails the customer. The draft can show less',
      'than the amount here: Stripe adds the last hour of the month when it finalizes.',
      '',
    );
  }
  lines.push(`Amounts under ${formatEur(INVOICE_THRESHOLD_EUR)} moved to the next bill: ${state.moved}`, `Bills of EUR 0.00 closed: ${state.closed}`);
  return { subject, text: lines.join('\n') };
}

/**
 * The job. Does nothing when it is done for the day.
 *
 * @param {object} env
 * @param {Date} now  the cron's scheduled time, a full hour
 */
export async function runBills(env, now) {
  if (!env.STRIPE_SECRET_KEY || now.getUTCHours() < FIRST_HOUR) return;
  const key = `bills:${now.toISOString().slice(0, 10)}`;
  const state = (await env.KV.get(key, 'json')) ?? { moved: 0, closed: 0, done: false };
  if (state.done) return;
  const save = () => env.KV.put(key, JSON.stringify(state), { expirationTtl: 2 * DAY_MS / 1000 });

  let mail;
  try {
    const bills = await goThroughDrafts(env, state);
    await save();
    mail = renderBills(bills, state, now);
  } catch (err) {
    const error = String(err?.message ?? err).slice(0, 200);
    await log(env, 4, 'billing', { event: 'billing.bills_error', reason: 'build_failed', error });
    if (now.getUTCHours() < LAST_HOUR) return;
    mail = {
      subject: 'WRL bills: could not be built',
      text: `WRL tried every hour today and could not go through the bills: ${error}\n\nThe drafts are at https://dashboard.stripe.com/invoices?status=draft. Look for billing.bills_error in Coralogix.`,
    };
  }

  if (env.OPERATOR_REPORT_EMAIL) {
    try {
      await sendMail(env, env.OPERATOR_REPORT_EMAIL, mail);
    } catch (err) {
      await log(env, 4, 'billing', { event: 'billing.bills_error', reason: 'send_failed', error: String(err?.message ?? err).slice(0, 200) });
      return;
    }
  }
  state.done = true;
  await save();
  await log(env, 3, 'billing', { event: 'billing.bills_done', moved: state.moved, closed: state.closed });
}
