// tva
/**
 * The emails by ear (phase 0347): each has its title as the one h1, a list of
 * pages has a heading per page, and a link says which page it is about.
 */
import { describe, it, expect } from 'vitest';
import { approachingLimitEmail } from '../src/email/templates/approaching-limit.js';
import { captureFailureEmail } from '../src/email/templates/capture-failure.js';
import { crawlFinishedEmail } from '../src/email/templates/crawl-finished.js';
import { emailVerificationEmail } from '../src/email/templates/email-verification.js';
import { invoiceGeneratedEmail } from '../src/email/templates/invoice-generated.js';
import { limitReachedEmail } from '../src/email/templates/limit-reached.js';
import { loginLinkEmail } from '../src/email/templates/login-link.js';
import { pageChangesEmail } from '../src/email/templates/page-changes.js';
import { paymentFailureEmail } from '../src/email/templates/payment-failure.js';
import { siteCheckProblemsEmail } from '../src/email/templates/site-check-problems.js';
import { siteFirstRunEmail } from '../src/email/templates/site-first-run.js';
import { siteOwnershipEmail } from '../src/email/templates/site-ownership.js';
import { weeklyDigestEmail } from '../src/email/templates/weekly-digest.js';

const URL_A = 'https://example.com/';
const AT = '2026-12-25T09:00:00.000Z';
const LONG = 'https://example.com/' + 'a'.repeat(100);

const change = (url, over = {}) => ({
  url, times: 1, kind: 'text', httpStatus: null, previousStatus: null, addedWords: 1, removedWords: 1, places: [{ before: 'one', after: 'two' }], placeCount: 1, isFile: false, sameTextAs: null,
  changesEachTime: false, capturedAt: AT, comparedAt: AT, compareUrl: `${URL_A}ui#/diff`, verifyUrl: URL_A, settingsUrl: URL_A, ...over,
});
const section = (over) => ({ scope: 'schedule', name: 'Shops', run: null, from: AT, to: AT, pages: [], added: null, gone: null, runUrl: null, ...over });
const changes = (sections, over = {}) => {
  const n = sections.flatMap((s) => s.pages).length;
  return pageChangesEmail({ summary: null, sections, changedCount: n, moreUrl: URL_A, pageCount: n, settingsUrl: URL_A, unsubscribeUrl: URL_A, ...over });
};
const crawl = {
  id: 'crl_1', name: 'Shops', startUrls: [URL_A], scope: 'host', maxPages: 300, status: 'complete', endReason: 'all_pages_done', waitingUntil: null,
  counts: { found: 1, queued: 0, capturing: 0, captured: 1, failed: 0, leftOut: 0 }, leftOutReasons: {}, notListed: 0,
  hosts: [{ host: 'example.com', robots: { status: 200, startAllowed: true, crawlDelay: null }, refused: null }], finishedAt: AT,
};

const plain = (html) => html.replace(/<[^>]+>/g, '').trim();
/** ['h1 Title', 'h2 Page', ...] */
const headings = ({ html }) => [...html.matchAll(/<(h[1-6])[^>]*>([\s\S]*?)<\/\1>/g)].map(([, tag, text]) => `${tag} ${plain(text)}`);
const links = ({ html }) => [...html.matchAll(/<a [^>]*>([\s\S]*?)<\/a>/g)].map(([, text]) => plain(text));

describe('the title of an email', () => {
  it.each([
    ['approaching limit', approachingLimitEmail({ used: 180, limit: 200, period: 'December 2026' }), 'Approaching free capture limit'],
    ['capture failure', captureFailureEmail({ url: URL_A, errorCategory: 'render_timeout', failedAt: AT }), 'Capture failed'],
    ['crawl finished', crawlFinishedEmail({ crawl, crawlUrl: URL_A, unsubscribeUrl: URL_A }), 'Crawl finished'],
    ['email verification', emailVerificationEmail({ verificationUrl: URL_A }), 'Verify your email address'],
    ['invoice generated', invoiceGeneratedEmail({ amountFormatted: '1', currency: 'EUR', period: 'December 2026' }), 'Invoice generated'],
    ['limit reached', limitReachedEmail({ used: 200, limit: 200, period: 'December 2026' }), 'Free capture limit reached'],
    ['login link', loginLinkEmail({ loginUrl: URL_A }), 'Sign in to Web Resource Ledger'],
    ['page changes', changes([section({ pages: [change(URL_A)] })]), 'Page changed'],
    ['payment failure', paymentFailureEmail({ gracePeriodEnd: AT }), 'Payment failed &mdash; action required'],
    ['site check problems', siteCheckProblemsEmail({ host: 'example.com', problem: 'left_out', leftOutCount: 1, reasons: [] }), 'Site check problems'],
    ['site first run', siteFirstRunEmail({ host: 'example.com', started: 1, captured: 1 }), 'First run done'],
    ['site ownership', siteOwnershipEmail({ host: 'example.com', kind: 'ended', checkedAt: AT }), 'Ownership verification ended'],
    ['weekly digest', weeklyDigestEmail({ periodStart: 'Dec 14', periodEnd: 'Dec 20', schedules: [] }), 'Weekly capture digest'],
  ])('is the only heading of its level: %s', (_, email, title) => {
    expect(headings(email).filter((h) => h.startsWith('h1'))).toEqual([`h1 ${title}`]);
  });
});

describe('a list of pages', () => {
  it('has a heading per page and links that name the page', () => {
    const email = changes([section({
      pages: [change('https://example.com/p1'), change('https://example.com/p2', { times: 3 }), change(LONG)],
      added: { total: 3, pages: [{ url: 'https://example.com/new', httpStatus: 200 }] }, gone: { total: 1, pages: [{ url: 'https://example.com/old', httpStatus: 404 }] }, runUrl: URL_A,
    })], { pageCount: 7 });
    expect(headings(email)).toEqual([
      'h1 3 changed, 3 new, 1 gone', 'h2 https://example.com/p1', 'h2 https://example.com/p2 (changed 3 times)', `h2 ${LONG}`, 'h2 New pages:', 'h2 Gone:',
    ]);
    expect(links(email).slice(0, 3)).toEqual(['Compare example.com/p1', 'Compare example.com/p2', `Compare ${LONG.slice(8, 88)}\u2026`]);
    // The text part has the address right above the link
    expect(email.text).toContain('  Compare: https://example.com/ui#/diff');
  });

  it('has the pages under the schedule or site in the summary of a day', () => {
    const email = changes([section({ pages: [change('https://example.com/p1')] }), section({ scope: 'site', name: 'example.org', pages: [change('https://example.org/')] })],
      { summary: { from: AT, to: AT }, notCompared: { total: 0, pages: [] } });
    expect(headings(email)).toEqual(['h1 Page changes', 'h2 Schedule: Shops', 'h3 https://example.com/p1', 'h2 Site: example.org', 'h3 https://example.org/']);
  });

  it('escapes the addresses', () => {
    const { html } = changes([section({ pages: [change('https://example.com/?q=<img src=x>'), change(URL_A)] })]);
    expect(html).not.toContain('<img src=x>');
    expect(html.match(/&lt;img src=x&gt;/g).length).toBeGreaterThanOrEqual(2);
  });

  it('names each site in the weekly digest', () => {
    const site = (host) => ({ host, captures: 1, textChanged: 0, changedUrls: [], newPages: 0, needAttention: 0, siteUrl: URL_A });
    const email = weeklyDigestEmail({ periodStart: 'Dec 14', periodEnd: 'Dec 20', schedules: [], sites: [site('example.com'), site('example.org')] });
    expect(headings(email)).toEqual(['h1 Weekly capture digest', 'h2 example.com', 'h2 example.org']);
  });
});
