// tva
// What WRL says about money outside the dashboard (phase 0366): the docs page
// Billing, the refund policy and the price table. A customer read "There are no
// subscriptions" and then "Subscribe" on Stripe's form. Reads the sources as
// text, like data-facts-sync.test.js.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { describe, it, expect } from 'vitest';
import { FREE_CAPTURE_LIMIT } from '../src/quotas.js';
import { INVOICE_THRESHOLD_EUR } from '../src/pricing.js';

const root = join(import.meta.dirname, '..');
const read = (path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : '');
const plain = (path) => read(path).replace(/&rsquo;/g, "'").replace(/<\/?(strong|em)>|\*\*/g, '').replace(/\s+/g, ' ');

const BILLING = 'site/content/billing.md';
const REFUNDS = 'landing/public/refund-policy.html';
const DOCS_URL = 'https://docs.webresourceledger.com/billing/';

describe('the docs page Billing', () => {
  it('has the numbers of the code', () => {
    const [, graceDays] = read('src/billing.js').match(/const GRACE_PERIOD_DAYS = (\d+);/);
    const text = plain(BILLING);
    expect(text).toContain(`${graceDays} days`);
    expect(text).toContain(`under €${INVOICE_THRESHOLD_EUR}`);
    expect(text).toContain(`${FREE_CAPTURE_LIMIT} free captures a month`);
  });

  it('has the words on the bills', () => {
    const [, moved, from] = read('src/bills.js').match(/const MOVED = '(.*?):[\s\S]*?const FROM = '(.*?)'/) ?? [];
    expect(plain(BILLING)).toContain(`"${moved}"`);
    expect(plain(BILLING)).toContain(`"${from} December 2026"`);
  });

  it('is linked from the price table, the limits, the refund policy and the navigation', () => {
    const [, pricing] = read('landing/public/index.html').match(/<section id="pricing"([\s\S]*?)<\/section>/);
    expect(pricing).toContain(`href="${DOCS_URL}"`);
    expect(read(REFUNDS)).toContain(`href="${DOCS_URL}"`);
    expect(read('site/content/limits.md')).toContain('](/billing/)');
    expect(read('site/_data/site.js')).toContain('url: "/billing/"');
  });
});

describe('the refund policy', () => {
  it('says that there is a subscription and how to cancel it', () => {
    const text = plain(REFUNDS);
    expect(text).not.toMatch(/no subscriptions|nothing to cancel|no recurring charges/i);
    expect(text).toContain('Cancel plan');
    expect(text).toContain(`${FREE_CAPTURE_LIMIT} free captures a month`);
  });
});

describe('the X-Quota-* headers', () => {
  it('the docs say which accounts get which', () => {
    const LIMITED = 'Only for accounts with a limit.';
    const [, table] = read('site/content/limits.md').match(/### Checking Usage([\s\S]*?)\n###/);
    expect(table).toMatch(/`X-Quota-Used` \| (?!.*Only)/);
    for (const name of ['Limit', 'Remaining']) expect(table).toMatch(new RegExp(`\`X-Quota-${name}\` \\|.*${LIMITED}`));
    const [, headers] = read('openapi.yaml').match(/\n {4}XQuotaLimit:([\s\S]*?)\n {4}WRLAPIVersion:/);
    expect(headers.split(LIMITED)).toHaveLength(3);
  });
});

describe('VAT (phase 0378)', () => {
  it('is not added, and no page or answer says something else', () => {
    expect(plain(BILLING)).toContain('Prices are final.');
    for (const path of ['openapi.yaml', 'landing/public/index.html', REFUNDS, 'landing/public/terms.html', BILLING, 'site/content/limits.md']) {
      expect(read(path), path).not.toMatch(/(before|without|plus|excluding|excl\.) (VAT|tax)|net price/i);
    }
  });

  it('the note on each bill names the law, in both languages, in production and on staging', () => {
    const notes = [...read('wrangler.toml').matchAll(/^INVOICE_FOOTER = "(.*)"$/gm)].map((m) => m[1]);
    expect(notes).toHaveLength(2);
    expect(notes[1]).toBe(notes[0]);
    expect(notes[0]).toContain('No VAT is charged');
    expect(notes[0]).toContain('Kleinunternehmer');
    expect(notes[0].match(/§ 19 UStG/g)).toHaveLength(2);
  });

  it('comes after the name and address of the seller, which Stripe leaves out of the live account', () => {
    const [, seller] = read('src/certificate.js').match(/address: '(.*?)'/);
    const start = `INVOICE_FOOTER = "Gerhard Benjamin Peter, ${seller.replace('ae', 'ä')}\\n`;
    expect(read('wrangler.toml').split(start), start).toHaveLength(3);
  });
});

describe('the Stripe prices', () => {
  // Prices can't change their meter. These two are on the meters that counted reports
  // instead of captures, and stripe-setup.mjs archives them (phase 0376).
  const OLD = ['price_1TE4aAR6ZdLyu7lGVLN895yU', 'price_1TE3yVJQK0cymoiEc5eoRpBv'];

  it('are set for captures and for timestamps, in production and on staging', () => {
    const ids = [...read('wrangler.toml').matchAll(/^STRIPE_(?:CAPTURE|EIDAS)_PRICE_ID = "(.*)"$/gm)].map((m) => m[1]);
    expect(new Set(ids).size, 'four different ids').toBe(4);
    for (const id of ids) expect(id, 'run stripe-setup.mjs and put its ids into wrangler.toml').toMatch(/^price_\w+$/);
    for (const id of OLD) expect(ids).not.toContain(id);
  });
});
