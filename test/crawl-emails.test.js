// tva
// The emails about crawls (phase 0293): one when a crawl is done or stopped, one
// when it waits for captures. The crawls and their pages are written to D1 as the
// engine leaves them, and one tick of the cron does the rest.

import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { advanceCrawls, createCrawl } from '../src/crawls.js';
import { crawlFinishedEmail } from '../src/email/templates/crawl-finished.js';
import { PAGE_REASONS } from '../src/crawl-reasons.js';
import { escapeHtml } from '../src/verify-page.js';
import { computePeriod, upsertNotificationPreferences } from '../src/db.js';
import { seedUsageCounter, cleanDb } from './fixtures.js';

const MINUTE = 60 * 1000;
const T0 = Math.floor(Date.now() / MINUTE) * MINUTE;
const SCHEDULE = 'sch_' + 'c'.repeat(32);

let emails;
let testEnv;

async function tick(minute = 0) {
  const ctx = createExecutionContext();
  await advanceCrawls(testEnv, ctx, new Date(T0 + minute * MINUTE), {
    fetchImpl: async () => new Response('', { status: 404 }),
    resolvers: { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] },
  });
  await waitOnExecutionContext(ctx);
}

/**
 * A crawl whose pages are all done, so that the next tick ends it.
 *
 * @param {object} [crawl]
 * @param {[string, string|null, number][]} [crawl.pages]  State, reason and how many
 * @param {number} [crawl.minutes]  How long it has been running
 */
async function seedCrawl({
  urls = ['https://old.example.edu/'], scope = 'host', maxPages = 300, name, scheduleId, minutes = 12, pages = [['captured', null, 104]],
  endReason = null, hosts = null, status = 'running',
} = {}) {
  const { id } = await createCrawl(env.DB, { tenantId: 'default', scope, urls, maxPages, name, scheduleId, now: new Date(T0 - minutes * MINUTE) });
  await env.DB.prepare('DELETE FROM crawl_pages WHERE crawl_id = ?').bind(id).run();
  let n = 0;
  for (const [state, reason, count] of pages) {
    await env.DB.prepare(
      `INSERT INTO crawl_pages (crawl_id, n, url, url_key, host, found_by, state, reason, links_read)
       WITH RECURSIVE counter(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM counter WHERE i < ?2)
       SELECT ?1, ?3 + i, 'https://old.example.edu/' || (?3 + i), 'https://old.example.edu/' || (?3 + i), 'old.example.edu', 'link', ?4, ?5, 1 FROM counter`,
    ).bind(id, count, n, state, reason).run();
    n += count;
  }
  await env.DB.prepare('UPDATE crawls SET end_reason = ?, hosts = COALESCE(?, hosts), status = ? WHERE id = ?')
    .bind(endReason, hosts && JSON.stringify(hosts), status, id).run();
  return id;
}

const crawlMails = () => emails.filter((m) => m.notificationType === 'crawl_finished');
const types = () => emails.map((m) => m.notificationType);

beforeEach(async () => {
  emails = [];
  testEnv = {
    ...env,
    CAPTURE_QUEUE: { async sendBatch() {} },
    EMAIL_QUEUE: { async send(body) { emails.push(body); } },
  };
  await cleanDb(env.DB);
  await env.DB.prepare("INSERT OR IGNORE INTO tenants (id) VALUES ('default')").run();
  await upsertNotificationPreferences(env.DB, 'default', { email: 'user@example.com', emailVerified: true });
});

describe('the email about a crawl that is done', () => {
  it('says what was captured, what failed and why pages are missing', async () => {
    const id = await seedCrawl({
      pages: [['captured', null, 104], ['failed', null, 2], ['left_out', 'file_type', 31], ['left_out', 'robots', 12], ['left_out', 'duplicate', 2]],
    });
    await tick();
    expect(types()).toEqual(['crawl_finished']);
    const [mail] = emails;
    expect(mail.subject).toBe('Crawl of old.example.edu finished: 104 pages captured');
    const at = new Date(T0).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
    expect(mail.text).toBe([
      'CRAWL FINISHED',
      '==============',
      '',
      'Crawl: old.example.edu',
      `Finished: ${at} UTC`,
      '',
      'WRL captured 104 pages. 2 failed. 45 were left out: 31 are images or other files, 12 are not allowed by robots.txt, 2 are redirects to a page in the list.',
      '',
      `All pages, with the reason for each page that is missing: https://api.webresourceledger.com/ui#/crawls/${id}`,
      `Signed list of the captures, for anyone to check: https://api.webresourceledger.com/v1/verify/${id}`,
      '',
      '---',
      `Unsubscribe from crawl emails: ${mail.unsubscribeUrl}`,
    ].join('\n'));
  });

  it('goes out once, and only for a crawl that took longer than 5 minutes', async () => {
    await seedCrawl({ minutes: 5 });
    await tick();
    expect(emails).toEqual([]);
    await seedCrawl({ minutes: 6 });
    await tick();
    await tick(1);
    expect(types()).toEqual(['crawl_finished']);
  });

  it('also goes out for a short crawl that WRL stopped', async () => {
    await seedCrawl({ minutes: 1, pages: [['captured', null, 5], ['left_out', 'site_refused', 4]], endReason: 'site_refused', hosts: { 'old.example.edu': { start: 1, robots: { status: 200 }, refused: { httpStatus: 403 } } } });
    await tick();
    expect(crawlMails()).toHaveLength(1);
  });

  it('does not go out for a cancelled crawl or a run of a schedule', async () => {
    await env.DB.prepare("INSERT INTO schedules (id, tenant_id, url, name, cron, next_run_at, created_at) VALUES (?, 'default', 'https://old.example.edu/', 'x', '0 0 * * *', '2027-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')").bind(SCHEDULE).run();
    await seedCrawl({ pages: [['captured', null, 5], ['left_out', 'cancelled', 4]], endReason: 'cancelled' });
    await seedCrawl({ scheduleId: SCHEDULE, scope: 'list', maxPages: undefined });
    await tick();
    const { results } = await env.DB.prepare('SELECT status FROM crawls ORDER BY status').all();
    expect(results.map((r) => r.status)).toEqual(['cancelled', 'complete']);
    expect(emails).toEqual([]);
  });

  it('has a switch, and no email goes to an address that is not verified', async () => {
    await upsertNotificationPreferences(env.DB, 'default', { notifications: { crawl_finished: false } });
    await seedCrawl();
    await tick();
    await upsertNotificationPreferences(env.DB, 'default', { emailVerified: false, notifications: { crawl_finished: true } });
    await seedCrawl();
    await tick();
    expect(emails).toEqual([]);
  });

  it('a crawl whose email fails still ends, and so do the others', async () => {
    await seedCrawl({ pages: [['captured', null, 1], ['left_out', 'a_reason_without_a_text', 1]] });
    const second = await seedCrawl();
    // One signed list a tick, and the email goes out with it
    await tick();
    await tick(1);
    const { results } = await env.DB.prepare('SELECT id, status FROM crawls').all();
    expect(new Set(results.map((r) => r.status))).toEqual(new Set(['complete']));
    expect(crawlMails().map((m) => m.text.includes(second))).toEqual([true]);
  });
});

describe('the texts, by the way a crawl ended', () => {
  const HOST = 'old.example.edu';
  const crawl = (over = {}) => ({
    id: 'crl_' + 'a'.repeat(32), name: null, startUrls: [`https://${HOST}/`], scope: 'host', maxPages: 300, status: 'complete', endReason: 'all_pages_done', waitingUntil: null,
    counts: { found: 104, queued: 0, capturing: 0, captured: 104, failed: 0, leftOut: 0 }, leftOutReasons: {}, notListed: 0,
    hosts: [{ host: HOST, robots: { status: 200, startAllowed: true, crawlDelay: null }, refused: null }], finishedAt: '2026-12-28T09:26:11.000Z', ...over,
  });
  const left = (reasons, captured) => {
    const leftOut = Object.values(reasons).reduce((a, b) => a + b, 0);
    return { counts: { found: captured + leftOut, queued: 0, capturing: 0, captured, failed: 0, leftOut }, leftOutReasons: reasons };
  };
  const mail = (over, more = {}) => crawlFinishedEmail({ crawl: crawl(over), crawlUrl: 'https://api.example.test/ui#/crawls/x', unsubscribeUrl: 'https://api.example.test/u', ...more });

  it.each([
    ['page_limit', { status: 'complete', endReason: 'page_limit', ...left({ page_limit: 120 }, 300) },
      `Crawl of ${HOST} reached its limit of 300 pages`,
      "The crawl stopped at your limit of 300 pages. WRL found 120 more pages. You can capture them from the crawl's page."],
    ['site_refused', { status: 'stopped', endReason: 'site_refused', ...left({ site_refused: 9 }, 41), hosts: [{ host: HOST, robots: { startAllowed: true }, refused: { httpStatus: 403 } }] },
      `Crawl of ${HOST} stopped: the site refused WRL`,
      'The site refused 5 pages in a row, so WRL stopped. The last answer was HTTP 403.'],
    ['site_refused without an answer', { status: 'stopped', endReason: 'site_refused', ...left({ site_refused: 9 }, 41), hosts: [{ host: HOST, robots: { startAllowed: true }, refused: { httpStatus: null } }] },
      `Crawl of ${HOST} stopped: the site refused WRL`,
      'The site refused 5 pages in a row, so WRL stopped. The last request got no answer.'],
    ['robots.txt', { ...left({ robots: 3 }, 1), hosts: [{ host: HOST, robots: { status: 200, startAllowed: false }, refused: null }] },
      `Crawl of ${HOST} finished: 1 page captured`,
      `robots.txt of ${HOST} does not allow WRL to follow links there. Only the pages you named were captured.`],
    ['quota', { status: 'stopped', endReason: 'quota', ...left({ quota: 112 }, 200) },
      `Crawl of ${HOST} ended with 112 pages left`,
      'The crawl waited 7 days for new captures. 112 pages were not captured.'],
    ['time_limit', { status: 'stopped', endReason: 'time_limit', ...left({ time_limit: 1600 }, 8400) },
      `Crawl of ${HOST} ended with 1,600 pages left`,
      'A crawl can run for 7 days. 1,600 pages were not captured.'],
    ['account', { status: 'stopped', endReason: 'account', ...left({ account: 1 }, 2) },
      `Crawl of ${HOST} ended with 1 page left`,
      "The crawl stopped because this account can't capture at the moment."],
  ])('%s', (_reason, over, subject, sentence) => {
    const { subject: actual, text, html } = mail(over);
    expect(actual).toBe(subject);
    expect(text.split('\n')).toContain(sentence);
    expect(text.startsWith(over.status === 'stopped' ? 'CRAWL STOPPED\n=============\n' : 'CRAWL FINISHED\n')).toBe(true);
    expect(html).toContain(escapeHtml(sentence));
  });

  it('numbers of one, more than one website, and a name', () => {
    const one = mail({ name: 'Harbour story', scope: 'list', startUrls: ['https://a.example/1', 'https://b.example/2'], ...left({ robots: 1, file_type: 1 }, 1), counts: { found: 4, queued: 0, capturing: 0, captured: 1, failed: 1, leftOut: 2 } });
    expect(one.subject).toBe('Crawl of a.example and other sites finished: 1 page captured');
    expect(one.text).toContain('Crawl: Harbour story\n');
    expect(one.text).toContain('WRL captured 1 page. 1 failed. 2 were left out: 1 is not allowed by robots.txt, 1 is an image or another file.');
    expect(mail(left({ trap: 1 }, 3)).text).toContain('1 was left out: 1 has an address that looks endless.');
  });

  it('has a text for each reason a page can be left out for', () => {
    // The first two belong to failed pages, a cancelled crawl sends no email, and only runs of schedules have pages that are gone
    for (const reason of PAGE_REASONS.filter((r) => !['no_result', 'not_started', 'cancelled', 'not_linked'].includes(r))) {
      expect(mail(left({ [reason]: 1 }, 3)).text).toMatch(/1 was left out: 1 (is|was|has) /);
      expect(mail(left({ [reason]: 2 }, 3)).text).toMatch(/2 were left out: 2 (are|were|have) /);
    }
  });

  it('has the same sentences in HTML, with everything escaped', () => {
    const { html, text } = mail({ name: '<b>x</b>', ...left({ robots: 12 }, 104) });
    expect(html).not.toContain('<b>x</b>');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    for (const sentence of ['WRL captured 104 pages. 12 were left out: 12 are not allowed by robots.txt.', '28 Dec 2026, 09:26 UTC']) {
      expect(html).toContain(sentence);
      expect(text).toContain(sentence);
    }
    expect(html).toContain('href="https://api.example.test/ui#/crawls/x"');
  });
});

describe('the email about a crawl that waits', () => {
  const useCaptures = (captureCount) => seedUsageCounter(env.DB, { tenantId: 'default', period: computePeriod(), captureCount });

  it('goes out once per crawl, instead of the email about the limit', async () => {
    await useCaptures(200);
    const id = await seedCrawl({ pages: [['captured', null, 200], ['queued', null, 112]], maxPages: 500 });
    await tick();
    expect(types()).toEqual(['crawl_finished']);
    const [mail] = emails;
    expect(mail.subject).toBe('Crawl of old.example.edu is waiting: 200 of at least 312 pages captured');
    expect(mail.text).toContain('WRL captured 200 pages. The 200 free captures of this month are used up, and at least 112 pages are left.');
    expect(mail.text).toContain('With a payment method the crawl goes on by itself. The 112 pages cost about EUR 5.60: https://api.webresourceledger.com/ui#/billing');
    expect(mail.text).toContain(`See the crawl: https://api.webresourceledger.com/ui#/crawls/${id}`);

    await tick(1);
    // It went on and ran out again
    await env.DB.prepare("UPDATE crawls SET status = 'running' WHERE id = ?").bind(id).run();
    await tick(2);
    expect((await env.DB.prepare('SELECT status FROM crawls WHERE id = ?').bind(id).first()).status).toBe('waiting');
    expect(crawlMails()).toHaveLength(1);
  });

  it('with the crawl emails off, the email about the limit goes out as before', async () => {
    await upsertNotificationPreferences(env.DB, 'default', { notifications: { crawl_finished: false } });
    await useCaptures(200);
    await seedCrawl({ pages: [['captured', null, 200], ['queued', null, 112]], maxPages: 500 });
    await tick();
    expect(types()).toEqual(['limit_reached']);
  });

  it('counts only the pages that fit into the page limit', async () => {
    await useCaptures(200);
    await seedCrawl({ pages: [['captured', null, 200], ['queued', null, 112]], maxPages: 250 });
    await tick();
    expect(emails[0].subject).toBe('Crawl of old.example.edu is waiting: 200 of 250 pages captured');
    expect(emails[0].text).toContain('and 50 pages are left.');
    expect(emails[0].text).toContain('The 50 pages cost about EUR 2.50');
  });

  describe('the sentence about what happens next', () => {
    const waiting = {
      id: 'crl_' + 'a'.repeat(32), name: null, startUrls: ['https://old.example.edu/'], scope: 'host', maxPages: 500, status: 'waiting', endReason: null, waitingUntil: '2027-01-19T10:00:00.000Z',
      counts: { found: 312, queued: 112, capturing: 0, captured: 200, failed: 0, leftOut: 0 }, leftOutReasons: {}, notListed: 0, hosts: [], finishedAt: null,
    };
    const text = (wait) => crawlFinishedEmail({
      crawl: waiting, crawlUrl: 'https://x.test/c', unsubscribeUrl: 'https://x.test/u',
      wait: { limit: '200', paying: false, resetsAt: '2027-02-01T00:00:00.000Z', cost: 5.6, billingUrl: 'https://x.test/billing', ...wait },
    }).text;

    it('without a new month in the 7 days', () => {
      expect(text({})).toContain('Without one, it waits until 19 Jan 2027 and then ends. The pages captured so far stay in your account.');
    });

    it('with a new month in the 7 days', () => {
      expect(text({ resetsAt: '2027-01-15T00:00:00.000Z' }))
        .toContain('Without one, it goes on when the free captures of January start on 15 Jan 2027. The pages captured so far stay in your account.');
    });

    it('an account with a payment method and a limit of its own', () => {
      const own = text({ limit: '1,000', paying: true });
      expect(own).toContain('The 1,000 captures a month of this account are used up, and at least 112 pages are left.');
      expect(own).toContain('The crawl waits until 19 Jan 2027 and then ends. The pages captured so far stay in your account.');
      expect(own).not.toContain('payment method');
      expect(text({ limit: '1,000', paying: true, resetsAt: '2027-01-15T00:00:00.000Z' }))
        .toContain('The crawl goes on when a new month starts on 15 Jan 2027.');
    });

    it('a monthly limit that is reached', () => {
      const mine = { limit: 'EUR 20.00', monthly: true, paying: true };
      expect(text(mine)).toContain('The monthly limit of EUR 20.00 is reached, and at least 112 pages are left.');
      expect(text(mine)).toContain('With a higher limit the crawl goes on by itself. The 112 pages cost about EUR 5.60: https://x.test/billing');
      expect(text(mine)).toContain('Without one, it waits until 19 Jan 2027 and then ends.');
      expect(text(mine)).not.toContain('payment method');
      expect(text({ ...mine, resetsAt: '2027-01-15T00:00:00.000Z' })).toContain('Without one, it goes on when a new month starts on 15 Jan 2027.');
    });

    it('free storage that is used up', () => {
      const storage = text({ storage: true, limit: '10.0 GB', resetsAt: '2027-01-15T00:00:00.000Z' });
      expect(storage).toContain('The 10.0 GB of free storage of this month are used up, and at least 112 pages are left.');
      expect(storage).toContain('With a payment method the crawl goes on by itself.');
      expect(storage).toContain('Without one, it goes on when a new month starts on 15 Jan 2027.');
    });
  });
});
