// tva
// Emails about page changes (phase 0311): when the minute cron sends one, what
// it says, and what stops it. test/change-notifications.test.js has the rules
// for what counts as a change.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture, failCapture, upsertNotificationPreferences } from '../src/db.js';
import { detectChange } from '../src/change-detection.js';
import { reportChange } from '../src/change-notifications.js';
import { saveWatch, deleteWatch } from '../src/change-watches.js';
import { sendChangeEmails } from '../src/change-emails.js';
import { seedApiKey, seedSchedule, cleanDb, TEST_TENANT_KEY, TEST_SCHEDULE_ID } from './fixtures.js';

const PAGE = 'https://example.com/pricing';
const RUN = 'crl_' + 'a'.repeat(32);
const RUN_2 = 'crl_' + 'b'.repeat(32);
const UI = 'https://api.webresourceledger.com/ui#';
const capId = (n) => 'cap_' + String(n).padStart(32, '0');
// Times on 26 December, such as day('09:00')
const day = (time) => `2026-12-26T${time}:00.000Z`;
const pages = (n) => Array.from({ length: n }, (_, i) => `https://example.com/p${i + 1}`);

let sent;
let testEnv;
let captures;

const tick = (time, overrides = {}) => sendChangeEmails({ ...testEnv, ...overrides }, new Date(time.includes('T') ? time : day(time)));

async function capture(at, body, {
  url = PAGE, status = 200, tenantId = 'default', scheduleId = null, crawlId = null, viewport = null, quality = 'full', render = {},
} = {}) {
  const id = capId(++captures);
  await createCapture(env.DB, id, url, '1.2.3.4', tenantId, scheduleId);
  await env.DB.prepare('UPDATE captures SET created_at = ?, crawl_id = ? WHERE id = ?').bind(at, crawlId, id).run();
  const artifacts = { html: `captures/${id}/rendered.html`, headers: `captures/${id}/headers.json` };
  await env.BUCKET.put(artifacts.html, `<html><body>${body}</body></html>`);
  await completeCapture(env.DB, id, artifacts, null, quality, { httpStatus: status, ...render }, viewport && { viewport });
  await env.DB.prepare('UPDATE captures SET completed_at = ? WHERE id = ?').bind(at, id).run();
  await detectChange(env, id);
  return id;
}

/** A capture that shows a change, reported at the time of the capture. */
async function change(at, body, options) {
  const id = await capture(at, body, options);
  expect(await reportChange(testEnv, id)).not.toBeNull();
  await env.DB.prepare('UPDATE change_events SET created_at = ? WHERE capture_id = ?').bind(at, id).run();
  return id;
}

const watch = (scope, target, fields, tenantId = 'default') => saveWatch(env.DB, tenantId, scope, target, fields, new Date('2026-12-25T12:00:00.000Z'));
const FIRST = '2026-12-25T10:00:00.000Z';
const words = (n) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');

async function run(id, createdAt, finishedAt, captured) {
  await env.DB.prepare(
    `INSERT INTO crawls (id, tenant_id, schedule_id, scope, max_pages, status, counts, created_at, finished_at)
     VALUES (?, 'default', ?, 'list', ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET status = excluded.status, finished_at = excluded.finished_at`,
  ).bind(id, TEST_SCHEDULE_ID, captured, finishedAt ? 'complete' : 'running', JSON.stringify({ captured }), createdAt, finishedAt).run();
}

const verifyAddress = (tenantId = 'default', email = 'owner@example.com') => upsertNotificationPreferences(env.DB, tenantId, { email, emailVerified: true });
const settings = async () => (await SELF.fetch('https://example.com/v1/change-notifications', {
  headers: { Authorization: `Bearer ${TEST_TENANT_KEY}` },
})).json();

beforeEach(async () => {
  sent = [];
  captures = 0;
  testEnv = {
    ...env,
    VERIFICATION_BASE_URL: 'https://api.webresourceledger.com',
    EMAIL_QUEUE: { async send(message) { sent.push(message); } },
  };
  await cleanDb(env.DB);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: 'default', scopes: ['capture', 'read'] });
  await seedSchedule(env.DB, TEST_SCHEDULE_ID, { name: 'Competitor pricing' });
  await verifyAddress();
});

describe('one page, as it happens', () => {
  beforeEach(() => watch('page', PAGE, { email: 'immediate' }));

  it('shows the words before and after, with links to the comparison and the proof', async () => {
    const before = await capture(day('08:00'), 'Team plan $49 per month, billed yearly');
    const after = await change(day('09:00'), 'Team plan $59 per month, billed yearly');
    await tick('09:10');
    expect(sent).toMatchObject([{ notificationType: 'page_changes', to: 'owner@example.com', subject: 'example.com/pricing changed' }]);
    expect(sent[0].text).toBe([
      'PAGE CHANGED',
      '============',
      '',
      'Page: https://example.com/pricing',
      'New capture: 26 Dec 2026, 09:00 UTC',
      'Compared with: the capture of 26 Dec 2026, 08:00 UTC',
      'Difference: 1 word added, 1 word removed',
      '',
      'Before: Team plan $49 per month, billed yearly',
      'Now:    Team plan $59 per month, billed yearly',
      '',
      `Compare the two captures: ${UI}/diff/${before}/${after}`,
      `Verify the new capture: https://api.webresourceledger.com/v1/verify/${after}`,
      '',
      'You turned on change emails for this page.',
      `Change or stop them: ${UI}/sites/example.com/history?url=${encodeURIComponent(PAGE)}`,
      '',
      '---',
      `Unsubscribe from all page change emails: ${sent[0].unsubscribeUrl}`,
    ].join('\n'));
  });

  const plans = (days, price, names = 'old') => [
    `Sale ends in ${days} days`, `Team plan ${price} per month, billed yearly`, `${names} quote`, `${names} news`, `${names} jobs`,
  ].join(' one two three four five six seven eight nine ten ');

  it('shows three places that differ, those with a price first, and counts the others (phase 0360)', async () => {
    await capture(day('08:00'), plans(8, '$49'));
    await change(day('09:00'), plans(6, '$59', 'new'));
    await tick('09:10');
    const [, shown] = sent[0].text.split('Difference: 5 words added, 5 words removed\n\n');
    const places = shown.split('\n\n');
    expect(places[0]).toMatch(/^Before: .*Team plan \$49 per month.*\nNow: {4}.*Team plan \$59 per month/);
    expect(places[1]).toMatch(/^Before: Sale ends in 8 days .*\nNow: {4}Sale ends in 6 days /);
    expect(places[2]).toMatch(/^Before: .*old quote.*\nNow: {4}.*new quote/);
    expect(places[3]).toBe('And 2 more places');
    expect(sent[0].html).toContain('And 2 more places');
  });

  it('shows the one place of a change that was stored before phase 0360', async () => {
    await capture(day('08:00'), 'Team plan $49');
    const id = await change(day('09:00'), 'Team plan $59');
    await env.DB.prepare('UPDATE change_events SET places = NULL WHERE capture_id = ?').bind(id).run();
    await tick('09:10');
    expect(sent[0].text).toContain('Before: Team plan $49\nNow:    Team plan $59\n\nCompare');
  });

  it('says when the page answers with an error, and when it is back', async () => {
    await capture(day('08:00'), 'Team plan $49');
    await change(day('09:00'), 'Not here', { status: 404 });
    await tick('09:10');
    expect(sent[0].subject).toBe('example.com/pricing now answers HTTP 404');
    expect(sent[0].text).toContain('The page now answers HTTP 404. Before, it answered HTTP 200.');
    expect(sent[0].text).not.toMatch(/Difference|Before: |Now: /);

    await change(day('10:00'), 'Team plan $49');
    await tick('10:10');
    expect(sent[1].subject).toBe('example.com/pricing is back');
    expect(sent[1].text).toContain('The page is back. It answers HTTP 200 again.');
    expect(sent[1].text).not.toMatch(/Difference|Before: |Now: /);
  });

  it('says so when the text is too long to compare', async () => {
    const long = 'word '.repeat(120_000);
    await capture(day('08:00'), long);
    await change(day('09:00'), `${long} more`);
    await tick('09:10');
    expect(sent[0].text).toContain('The page is too long to show the difference here.');
  });

  it('escapes the text of the page, and says the same in the HTML part', async () => {
    await capture(day('08:00'), 'Offer &lt;b&gt;now&lt;/b&gt; &amp; later');
    await change(day('09:00'), 'Offer &lt;img src=x onerror=alert(1)&gt; &amp; later');
    await tick('09:10');
    const { html, text } = sent[0];
    expect(text).toContain('Now:    Offer <img src=x onerror=alert(1)> & later');
    expect(html).toContain('Offer &lt;img src=x onerror=alert(1)&gt; &amp; later');
    expect(html).not.toContain('<img');

    const plain = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
    const shown = plain(html.replace(/<[^>]*>/g, ' '));
    const lines = text.split('\n---')[0].split('\n').filter((line) => line && !line.includes('https://') && !/^=+$/.test(line));
    for (const line of lines.slice(1)) expect(shown).toContain(plain(line));
    expect(html).toContain('Compare the captures');
    expect(html).toContain(sent[0].unsubscribeUrl.replace(/&/g, '&amp;'));
  });

  it('waits 10 minutes after the first change of captures without a run, and an hour after an email', async () => {
    await capture(day('08:00'), 'one');
    await change(day('09:00'), 'two');
    await tick('09:09');
    expect(sent).toEqual([]);
    await tick('09:10');
    expect(sent).toHaveLength(1);
    await change(day('09:20'), 'three');
    await tick('10:09');
    expect(sent).toHaveLength(1);
    await tick('10:10');
    expect(sent).toHaveLength(2);
    await tick('11:30');
    expect(sent).toHaveLength(2);
  });

  it('compares captures of one window size when a page was captured in two (phase 0350)', async () => {
    const PHONE = { width: 390, height: 844 };
    const desktop = await capture(FIRST, 'price 10 of 2');
    await capture('2026-12-25T10:01:00.000Z', 'price 10 of 4', { viewport: PHONE });
    const desktopNew = await change(day('09:00'), 'price 20 of 2');
    const phoneNew = await change(day('09:01'), 'price 20 of 4', { viewport: PHONE });
    await tick('09:20');
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain(`${UI}/diff/${desktop}/${desktopNew}`);
    expect(sent[0].text).toContain('Before: price 10 of 2');
    expect(sent[0].text).toContain('Now:    price 20 of 2');
    expect(sent[0].text).not.toContain(phoneNew);
    expect(sent[0].text).not.toContain('Window:');

    const phoneOnly = await change(day('11:00'), 'price 30 of 4', { viewport: PHONE });
    await tick('11:10');
    expect(sent[1].text).toContain('Window: 390 x 844');
    expect(sent[1].text).toContain(`${UI}/diff/${phoneNew}/${phoneOnly}`);
  });

  it('shows a page that changed several times once, from the first to the last state', async () => {
    const first = await capture(day('08:00'), 'Team plan $49 per month, billed yearly');
    await change(day('09:00'), 'Team plan $59 per month, billed yearly');
    const last = await change(day('09:05'), 'Team plan $69 per month, billed yearly');
    await tick('09:10');
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain('Before: Team plan $49 per month, billed yearly\nNow:    Team plan $69 per month, billed yearly');
    expect(sent[0].text).toContain(`/diff/${first}/${last}`);
    expect(sent[0].text).toContain(`Page: ${PAGE} (changed 2 times)\n`);
  });

  it('says so when a page changed and has its old text again', async () => {
    await capture(day('08:00'), 'Team plan $49');
    await change(day('09:00'), 'Team plan $59');
    await change(day('09:05'), 'Team plan $49');
    await tick('09:10');
    expect(sent[0].text).toContain('The page has the text of 26 Dec 2026, 08:00 UTC again.');
    expect(sent[0].text).not.toMatch(/Before: |Now: /);
  });

  it('offers to ignore a part of a page that changed in each of its last 5 captures', async () => {
    await capture(day('01:00'), 'clock 1');
    for (let hour = 2; hour <= 5; hour++) await change(day(`0${hour}:00`), `clock ${hour}`);
    await tick('05:10');
    expect(sent[0].text).not.toContain('last 5 captures');
    await change(day('06:00'), 'clock 6');
    await tick('06:10');
    expect(sent[1].text).toContain(`Changed in each of the last 5 captures. You can ignore a part of this page or mute it: ${UI}/sites/example.com/history?url=`);
  });

  it('two crons at the same time send one email', async () => {
    await capture(day('08:00'), 'one');
    await change(day('09:00'), 'two');
    await Promise.all([tick('09:10'), tick('09:10'), tick('09:11')]);
    expect(sent).toHaveLength(1);
  });
});

describe('a run of a schedule, as it happens', () => {
  const watchSchedule = (fields) => watch('schedule', TEST_SCHEDULE_ID, { email: 'immediate', ...fields });

  /** The run captures each page, and each one changed. */
  async function changeAll(urls, at, body, crawlId, options) {
    for (const url of urls) await change(at, body, { url, crawlId, scheduleId: TEST_SCHEDULE_ID, ...options });
  }

  it('sends one email with all pages when the run is done', async () => {
    await watchSchedule();
    const urls = pages(4);
    for (const url of urls) await capture(day('08:00'), 'one', { url });
    await run(RUN, day('09:00'), null, 60);
    await changeAll(urls.slice(0, 3), day('09:02'), 'two', RUN);
    await changeAll([urls[3]], day('09:02'), 'gone', RUN, { status: 404 });
    await tick('09:30');
    expect(sent).toEqual([]);

    // The last capture of a run may still be compared in the minute the run ends
    await run(RUN, day('09:00'), day('09:31'), 60);
    await tick('09:31');
    expect(sent).toEqual([]);
    await tick('09:32');
    expect(sent.map((m) => m.subject)).toEqual(['4 pages changed: Competitor pricing']);
    const { text } = sent[0];
    expect(text).toContain('4 PAGES CHANGED\n===============\n\nSchedule: Competitor pricing\nRun: 26 Dec 2026, 09:00 UTC, 60 pages captured\n');
    expect(text).toContain('https://example.com/p1\n  1 word added, 1 word removed\n  Before: one\n  Now:    two\n  Compare: ');
    expect(text).toContain('https://example.com/p4\n  The page now answers HTTP 404. Before, it answered HTTP 200.\n  Compare: ');
    expect(text).toContain(`You turned on change emails for this schedule.\nChange or stop them: ${UI}/schedules?edit=${TEST_SCHEDULE_ID}`);
    expect(text).not.toContain('more page');
    await tick('10:32');
    expect(sent).toHaveLength(1);
  });

  it('shows the places of each page that differ (phase 0360)', async () => {
    await watchSchedule();
    const [first, second] = pages(2);
    const gap = words(12);
    await capture(FIRST, `Sale 8 days ${gap} Team $49`, { url: first });
    await capture(FIRST, 'one', { url: second });
    await run(RUN, day('09:00'), null, 0);
    await change(day('09:01'), `Sale 6 days ${gap} Team $59`, { url: first, scheduleId: TEST_SCHEDULE_ID, crawlId: RUN });
    await change(day('09:02'), 'two', { url: second, scheduleId: TEST_SCHEDULE_ID, crawlId: RUN });
    await run(RUN, day('09:00'), day('09:03'), 2);
    await tick('09:05');
    const [block] = sent[0].text.split(`${second}\n`);
    expect(block).toMatch(/Before: .*Team \$49\n {2}Now: {4}.*Team \$59\n {2}Before: Sale 8 days.*\n {2}Now: {4}Sale 6 days/);
  });

  it('names the schedule in the email about a single page', async () => {
    await watchSchedule();
    await capture(day('08:00'), 'one');
    await run(RUN, day('09:00'), day('09:02'), 60);
    await changeAll([PAGE], day('09:01'), 'two', RUN);
    await tick('09:03');
    expect(sent[0].subject).toBe('example.com/pricing changed');
    expect(sent[0].text).toContain('You turned on change emails for the schedule "Competitor pricing".');
  });

  it('lists 20 pages and counts the rest', async () => {
    await watchSchedule();
    const urls = pages(25);
    for (const url of urls) await capture(day('08:00'), 'one', { url });
    await run(RUN, day('09:00'), day('09:05'), 25);
    await changeAll(urls, day('09:02'), 'two', RUN);
    await tick('09:06');
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe('25 pages changed: Competitor pricing');
    expect(sent[0].text.match(/Compare: /g)).toHaveLength(20);
    expect(sent[0].text).toContain(`And 5 more pages: ${UI}/captures?schedule=${TEST_SCHEDULE_ID}`);
  });

  it('keeps the changes of a second run within the hour for the next email', async () => {
    await watchSchedule();
    const [a, b] = pages(2);
    for (const url of [a, b]) await capture(day('08:00'), 'one', { url });
    await run(RUN, day('09:00'), day('09:01'), 2);
    await changeAll([a, b], day('09:01'), 'two', RUN);
    await tick('09:02');
    expect(sent).toHaveLength(1);

    await run(RUN_2, day('09:15'), day('09:16'), 2);
    await changeAll([a], day('09:16'), 'three', RUN_2);
    const third = 'crl_' + 'c'.repeat(32);
    await run(third, day('09:30'), day('09:31'), 2);
    await changeAll([b], day('09:31'), 'three', third);
    await tick('10:01');
    expect(sent).toHaveLength(1);
    await tick('10:02');
    expect(sent).toHaveLength(2);
    expect(sent[1].subject).toBe('2 pages changed: Competitor pricing');
    expect(sent[1].text).toContain('Captured: 26 Dec 2026, 09:16 UTC to 26 Dec 2026, 09:31 UTC');
    expect(sent[1].text).not.toContain('Run: ');
  });

  it('sends the changes of a run whose record was deleted', async () => {
    await watchSchedule();
    await capture(day('08:00'), 'one');
    await run(RUN, day('09:00'), null, 1);
    await changeAll([PAGE], day('09:01'), 'two', RUN);
    await env.DB.batch([
      env.DB.prepare('UPDATE captures SET crawl_id = NULL WHERE crawl_id = ?').bind(RUN),
      env.DB.prepare('DELETE FROM crawls WHERE id = ?').bind(RUN),
    ]);
    await tick('09:02');
    expect(sent).toHaveLength(1);
  });
});

describe('a run of a schedule that crawls (phase 0312)', () => {
  const page = (path) => `https://example.com${path}`;

  /**
   * A run that was compared with the one before.
   * found: [path, change, http status]; a page that no link leads to has no status.
   */
  async function crawled(id, startedAt, comparedAt, found, { captured = 60 } = {}) {
    const count = (change) => found.filter((entry) => entry[1] === change).length;
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO crawls (id, tenant_id, schedule_id, scope, max_pages, status, counts, compared, manifest_state, created_at, finished_at)
         VALUES (?, 'default', ?, 'host', 100, 'complete', ?, ?, 'done', ?, ?)`,
      ).bind(id, TEST_SCHEDULE_ID, JSON.stringify({ captured }), JSON.stringify({
        previousCrawlId: 'crl_' + '0'.repeat(32), previousStartedAt: FIRST,
        newPages: count('new'), changedPages: count('changed'), gonePages: count('gone'), at: comparedAt,
      }), startedAt, startedAt),
      ...found.map(([path, change, status = null], i) => env.DB.prepare(
        `INSERT INTO crawl_pages (crawl_id, n, url, url_key, host, found_by, state, reason, http_status, change)
         VALUES (?, ?, ?, ?, 'example.com', 'link', ?, ?, ?, ?)`,
      ).bind(id, i + 1, page(path), page(path), status ? 'captured' : 'left_out', status ? null : 'not_linked', status, change)),
    ]);
  }
  const later = (at, minutes) => new Date(Date.parse(at) + minutes * 60_000).toISOString();

  beforeEach(() => watch('schedule', TEST_SCHEDULE_ID, { email: 'immediate' }));

  it('sends one email about one new page when no text changed', async () => {
    await crawled(RUN, day('09:00'), day('09:12'), [['/launch', 'new', 200]]);
    await tick('09:12');
    await tick('09:13');
    await tick('11:00');
    expect(sent.map((m) => m.subject)).toEqual(['Competitor pricing: 1 new page']);
    expect(sent[0].text).toBe([
      '1 NEW PAGE',
      '==========',
      '',
      'Schedule: Competitor pricing',
      'Run: 26 Dec 2026, 09:00 UTC, 60 pages captured',
      '',
      'New pages:',
      '  https://example.com/launch',
      '',
      `See the run: ${UI}/crawls/${RUN}`,
      '',
      'You turned on change emails for this schedule.',
      `Change or stop them: ${UI}/schedules?edit=${TEST_SCHEDULE_ID}`,
      '',
      '---',
      `Unsubscribe from all page change emails: ${sent[0].unsubscribeUrl}`,
    ].join('\n'));
    expect(sent[0].html).toContain('https://example.com/launch');
  });

  it('puts changed, new and gone pages of a run into one email', async () => {
    const urls = ['/a', '/b', '/c', '/d'].map(page);
    for (const url of urls) await capture(day('08:00'), 'one', { url });
    await crawled(RUN, day('09:00'), day('09:12'), [['/launch', 'new', 200], ['/blog', 'new', 200], ['/old', 'gone', 404]]);
    for (const url of urls) await change(day('09:05'), 'two', { url, crawlId: RUN, scheduleId: TEST_SCHEDULE_ID });
    await tick('09:12');
    expect(sent.map((m) => m.subject)).toEqual(['Competitor pricing: 4 changed, 2 new, 1 gone']);
    const { text } = sent[0];
    expect(text).toContain('4 CHANGED, 2 NEW, 1 GONE\n');
    expect(text).toContain('https://example.com/a\n  1 word added, 1 word removed\n');
    expect(text).toContain('New pages:\n  https://example.com/launch\n  https://example.com/blog\n');
    expect(text).toContain('Gone:\n  https://example.com/old (answers HTTP 404)\n');
  });

  it('waits until the run is compared', async () => {
    await capture(day('08:00'), 'one');
    await crawled(RUN, day('09:00'), day('09:12'), [['/launch', 'new', 200]]);
    await change(day('09:05'), 'two', { crawlId: RUN, scheduleId: TEST_SCHEDULE_ID });
    const { compared } = await env.DB.prepare('SELECT compared FROM crawls').first();
    await env.DB.prepare('UPDATE crawls SET compared = NULL').run();
    await tick('09:12');
    expect(sent).toEqual([]);
    await env.DB.prepare('UPDATE crawls SET compared = ?').bind(compared).run();
    await tick('09:13');
    expect(sent.map((m) => m.subject)).toEqual(['Competitor pricing: 1 changed, 1 new']);
  });

  it('lists a page that answers 404 now once, as gone', async () => {
    await capture(day('08:00'), 'one', { url: page('/old') });
    await crawled(RUN, day('09:00'), day('09:12'), [['/old', 'gone', 404], ['/lost', 'gone']]);
    const id = await change(day('09:05'), 'nope', { url: page('/old'), status: 404, crawlId: RUN, scheduleId: TEST_SCHEDULE_ID });
    await env.DB.prepare('UPDATE crawl_pages SET capture_id = ? WHERE url = ?').bind(id, page('/old')).run();
    await tick('09:12');
    expect(sent.map((m) => m.subject)).toEqual(['Competitor pricing: 2 pages gone']);
    expect(sent[0].text).toContain('Gone:\n  https://example.com/old (answers HTTP 404)\n  https://example.com/lost (no link leads to it any more)\n');
    expect(sent[0].text).not.toContain('Compare');
  });

  it('leaves out the pages that have a setting of their own', async () => {
    await watch('page', page('/old'), { muted: true });
    await crawled(RUN, day('09:00'), day('09:12'), [['/old', 'gone', 404]]);
    await tick('09:12');
    expect(sent).toEqual([]);
    await crawled(RUN_2, day('10:00'), day('10:12'), [['/old', 'gone', 404], ['/launch', 'new', 200]]);
    await tick('10:12');
    expect(sent.map((m) => m.subject)).toEqual(['Competitor pricing: 1 new page']);
  });

  it('lists 20 new pages and counts the rest', async () => {
    await crawled(RUN, day('09:00'), day('09:12'), Array.from({ length: 25 }, (_, i) => [`/n${i}`, 'new', 200]));
    await tick('09:12');
    expect(sent[0].subject).toBe('Competitor pricing: 25 new pages');
    expect(sent[0].text.match(/https:\/\/example\.com\/n/g)).toHaveLength(20);
    expect(sent[0].text).toContain(`And 5 more new pages: ${UI}/crawls/${RUN}`);
  });

  it('keeps a second run within the hour for the next email', async () => {
    await crawled(RUN, day('09:00'), day('09:12'), [['/a', 'new', 200]]);
    await tick('09:12');
    await crawled(RUN_2, day('09:20'), day('09:30'), [['/b', 'new', 200]]);
    await tick('09:30');
    expect(sent).toHaveLength(1);
    await tick('10:12');
    expect(sent).toHaveLength(2);
    expect(sent[1].text).toContain('/b');
    expect(sent[1].text).not.toContain('com/a');
  });

  it('is in the summary of the day, once', async () => {
    await watch('schedule', TEST_SCHEDULE_ID, { email: 'daily' });
    const url = page('/pricing');
    await capture(FIRST, 'one', { url });
    await crawled(RUN, day('06:00'), day('06:10'), [['/launch', 'new', 200], ['/old', 'gone', 404]]);
    await change(day('06:05'), 'two', { url, crawlId: RUN, scheduleId: TEST_SCHEDULE_ID });
    await crawled(RUN_2, day('06:50'), day('07:00'), [['/later', 'new', 200]]);
    await tick('06:30');
    expect(sent).toEqual([]);
    for (const time of ['07:00', '07:01', '09:00']) await tick(time);
    expect(sent.map((m) => m.subject)).toEqual(['Page changes on 26 Dec 2026: 3 pages']);
    expect(sent[0].text).toContain('SCHEDULE: COMPETITOR PRICING\n----------------------------\nhttps://example.com/pricing\n');
    expect(sent[0].text).toContain('New pages:\n  https://example.com/launch\n');
    expect(sent[0].text).toContain('Gone:\n  https://example.com/old (answers HTTP 404)\n');
    expect(sent[0].text).not.toContain('/later');
    await tick(later(day('07:00'), 24 * 60));
    expect(sent.map((m) => m.subject)).toEqual(['Page changes on 26 Dec 2026: 3 pages', 'Page changes on 27 Dec 2026: 1 page']);
  });

  it('two crons at the same time send one email', async () => {
    await crawled(RUN, day('09:00'), day('09:12'), [['/launch', 'new', 200]]);
    await Promise.all([tick('09:12'), tick('09:12'), tick('09:13')]);
    expect(sent).toHaveLength(1);
  });

  it('is dropped when the emails are turned off, deleted or blocked, also for later', async () => {
    const turnOn = () => saveWatch(env.DB, 'default', 'schedule', TEST_SCHEDULE_ID, { email: 'immediate' });
    await crawled(RUN, day('09:00'), day('09:12'), [['/a', 'new', 200]]);
    await saveWatch(env.DB, 'default', 'schedule', TEST_SCHEDULE_ID, { email: 'off' });
    await turnOn();
    await tick('09:12');
    await crawled(RUN_2, day('09:20'), day('09:30'), [['/b', 'new', 200]]);
    await deleteWatch(env.DB, 'default', 'schedule', TEST_SCHEDULE_ID);
    await turnOn();
    await tick('09:30');
    await upsertNotificationPreferences(env.DB, 'default', { notifications: { page_changes: false } });
    await crawled('crl_' + 'd'.repeat(32), day('10:00'), day('10:10'), [['/c', 'new', 200]]);
    await tick('10:10');
    await upsertNotificationPreferences(env.DB, 'default', { notifications: { page_changes: true } });
    await tick('10:11');
    expect(sent).toEqual([]);
  });
});

describe('a site, as it happens', () => {
  it('puts the captures of 10 minutes into one email', async () => {
    await watch('site', 'example.com', { email: 'immediate' });
    const [a, b] = pages(2);
    for (const url of [a, b]) await capture(day('08:00'), 'one', { url });
    await change(day('09:00'), 'two', { url: a });
    await change(day('09:08'), 'two', { url: b });
    await tick('09:10');
    expect(sent.map((m) => m.subject)).toEqual(['2 pages changed: example.com']);
    expect(sent[0].text).toContain('Site: example.com\nCaptured: 26 Dec 2026, 09:00 UTC to 26 Dec 2026, 09:08 UTC');
    expect(sent[0].text).toContain(`You turned on change emails for this site.\nChange or stop them: ${UI}/sites/example.com/settings?section=changes`);
  });
});

describe('once a day', () => {
  it('sends one email at 07:00 UTC with all settings, and only once', async () => {
    await watch('schedule', TEST_SCHEDULE_ID, { email: 'daily' });
    await watch('site', 'example.org', { email: 'daily' });
    const news = 'https://example.org/news';
    const first = await capture(FIRST, 'Team plan $49 per month, billed yearly');
    await capture(FIRST, 'one', { url: news });
    const scheduled = { scheduleId: TEST_SCHEDULE_ID };
    await change('2026-12-25T20:00:00.000Z', 'Team plan $59 per month, billed yearly', scheduled);
    const last = await change(day('02:00'), 'Team plan $59 per month, billed monthly', scheduled);
    await change(day('06:30'), 'two', { url: news });
    // After 07:00: for the next day
    await change(day('07:00'), 'three', { url: news });

    await tick('06:59');
    expect(sent).toEqual([]);
    await tick('07:01');
    expect(sent.map((m) => m.subject)).toEqual(['Page changes on 26 Dec 2026: 2 pages']);
    const { text } = sent[0];
    expect(text).toContain('PAGE CHANGES\n============\n\nFrom 25 Dec 2026, 07:00 UTC to 26 Dec 2026, 07:00 UTC\n');
    expect(text).toContain([
      'SCHEDULE: COMPETITOR PRICING',
      '----------------------------',
      'https://example.com/pricing (changed 2 times)',
      '  2 words added, 2 words removed',
      '  Before: Team plan $49 per month, billed yearly',
      '  Now:    Team plan $59 per month, billed monthly',
      `  Compare: ${UI}/diff/${first}/${last}`,
    ].join('\n'));
    expect(text).toContain('SITE: EXAMPLE.ORG\n-----------------\nhttps://example.org/news\n');
    expect(text).toContain(`You get this summary once a day, on days with changes.\nChange or stop it: ${UI}/notifications`);
    await tick('07:02');
    await tick('2026-12-27T06:59:00.000Z');
    expect(sent).toHaveLength(1);
    await tick('2026-12-27T07:00:00.000Z');
    expect(sent.map((m) => m.subject)).toEqual(['Page changes on 26 Dec 2026: 2 pages', 'Page changes on 27 Dec 2026: 1 page']);
  });

  it('gives each setting its place when there are more than 20 pages', async () => {
    await watch('site', 'example.com', { email: 'daily' });
    await watch('site', 'example.org', { email: 'daily' });
    const urls = [...pages(22), 'https://example.org/news'];
    for (const url of urls) await capture(FIRST, 'one', { url });
    for (const url of urls) await change(day('06:00'), 'two', { url });
    await tick('07:00');
    expect(sent[0].subject).toBe('Page changes on 26 Dec 2026: 23 pages');
    expect(sent[0].text.match(/Compare: /g)).toHaveLength(20);
    expect(sent[0].text).toContain('https://example.org/news');
    expect(sent[0].text).toContain(`And 3 more pages: ${UI}/captures`);
  });

  it('names the pages that could not be compared since the day before, below the changes (phase 0362)', async () => {
    await watch('site', 'example.com', { email: 'daily' });
    const careers = { url: 'https://example.com/careers', quality: 'partial', render: { sizeLimitReached: true } };
    await capture(FIRST, 'one');
    await capture('2026-12-25T06:00:00.000Z', 'x', { url: 'https://example.com/old', status: 403 });
    await capture(day('05:00'), 'x', careers);
    await change(day('06:00'), 'two');
    await tick('07:00');
    expect(sent[0].subject).toBe('Page changes on 26 Dec 2026: 1 page');
    expect(sent[0].text).toContain('\n\nNot compared:\n  https://example.com/careers: larger than 50 MB\n\nYou get this summary once a day');
    expect(sent[0].text).not.toContain('https://example.com/old');
    expect(sent[0].text).not.toContain('checked');
  });

  it('sends nothing on a day without changes', async () => {
    await watch('site', 'example.com', { email: 'daily' });
    await capture(FIRST, 'one');
    expect(await reportChange(testEnv, await capture(day('06:00'), 'one'))).toBeNull();
    await tick('07:00');
    expect(sent).toEqual([]);
  });
});

describe('once a week, on Monday (phase 0362)', () => {
  // 28 December 2026 is a Monday
  const MONDAY = '2026-12-28T07:00:00.000Z';
  const NEXT_MONDAY = '2027-01-04T07:00:00.000Z';
  const weekly = (scope, target) => watch(scope, target, { email: 'weekly' });
  const textOf = (message) => message.text.split('\n---\n')[0].trimEnd();

  async function fail(at, url, error) {
    const id = capId(++captures);
    await createCapture(env.DB, id, url, '1.2.3.4', 'default');
    await failCapture(env.DB, id, error);
    await env.DB.prepare('UPDATE captures SET created_at = ?1, failed_at = ?1 WHERE id = ?2').bind(at, id).run();
  }

  it('sends all changes since the last one at 07:00 UTC, once', async () => {
    await weekly('site', 'example.com');
    const other = 'https://example.com/terms';
    const first = await capture(FIRST, 'Team plan $49');
    await capture(FIRST, 'same', { url: other });
    await change(day('09:00'), 'Team plan $59');
    const last = await change('2026-12-27T09:00:00.000Z', 'Team plan $69');
    await capture('2026-12-27T09:00:00.000Z', 'same', { url: other });

    await tick('2026-12-27T07:00:00.000Z');
    await tick('2026-12-28T06:59:00.000Z');
    expect(sent).toEqual([]);
    await tick(MONDAY);
    expect(sent.map((m) => m.subject)).toEqual(['Page changes in the week to 28 Dec 2026: 1 page']);
    expect(textOf(sent[0])).toBe([
      'PAGE CHANGES',
      '============',
      '',
      'From 25 Dec 2026, 12:00 UTC to 28 Dec 2026, 07:00 UTC',
      '2 pages checked, 1 changed',
      '',
      'SITE: EXAMPLE.COM',
      '-----------------',
      'https://example.com/pricing (changed 2 times)',
      '  1 word added, 1 word removed',
      '  Before: Team plan $49',
      '  Now:    Team plan $69',
      `  Compare: ${UI}/diff/${first}/${last}`,
      '',
      'You get this email every Monday, also when nothing changed.',
      `Change or stop it: ${UI}/notifications`,
    ].join('\n'));
    await tick('2026-12-28T07:01:00.000Z');
    await tick('2026-12-29T07:00:00.000Z');
    expect(sent).toHaveLength(1);
  });

  it('comes also when all is quiet', async () => {
    await weekly('site', 'example.com');
    for (const url of pages(15)) await capture(FIRST, 'one', { url });
    for (const url of pages(15)) expect(await reportChange(testEnv, await capture(day('09:00'), 'one', { url }))).toBeNull();
    await tick(MONDAY);
    expect(sent.map((m) => m.subject)).toEqual(['No page changes in the week to 28 Dec 2026']);
    expect(textOf(sent[0])).toContain('07:00 UTC\n15 pages checked, nothing changed\n\nYou get this email every Monday');
    expect(sent[0].html).toContain('15 pages checked, nothing changed');
  });

  it('says so when the settings left a change out', async () => {
    await watch('page', PAGE, { email: 'weekly', minWords: 5 });
    await capture(FIRST, 'one');
    expect(await reportChange(testEnv, await capture(day('09:00'), 'two'))).toBeNull();
    await tick(MONDAY);
    expect(sent[0].text).toContain('1 page checked, nothing changed that your settings report\n');
  });

  it('does not call a page unchanged that was captured for the first time', async () => {
    await weekly('site', 'example.com');
    for (const url of pages(2)) await capture(day('09:00'), 'one', { url });
    await tick(MONDAY);
    expect(textOf(sent[0])).toContain('07:00 UTC\n2 pages captured for the first time. WRL compares them from the next capture on.\n\nYou');
    expect(sent[0].text).not.toContain('checked');
  });

  it('names the settings without a capture, so that quiet is not mistaken for broken', async () => {
    await weekly('site', 'example.com');
    await weekly('schedule', TEST_SCHEDULE_ID);
    await capture(FIRST, 'one');
    await capture(day('09:00'), 'one');
    await tick(MONDAY);
    expect(sent[0].text).toContain('1 page checked, nothing changed\n\nNothing captured:\n  Schedule: Competitor pricing\n\nYou');
    await tick(NEXT_MONDAY);
    expect(sent[1].subject).toBe('No captures in the week to 4 Jan 2027');
    expect(sent[1].text).toContain('From 28 Dec 2026, 07:00 UTC to 4 Jan 2027, 07:00 UTC\nNo page was captured.\n\nNothing captured:\n  Schedule: Competitor pricing\n  Site: example.com\n\nYou');
  });

  it('names the pages that could not be compared, with the reason', async () => {
    await weekly('site', 'example.com');
    const at = day('09:00');
    const page = (name) => `https://example.com/${name}`;
    await capture(FIRST, 'one');
    await capture(at, 'one');
    await capture(at, 'x', { url: page('careers'), quality: 'partial', render: { sizeLimitReached: true } });
    await capture(at, 'x', { url: page('feed'), quality: 'partial', render: { subresourceLimitReached: true } });
    await capture(at, 'x', { url: page('slow'), quality: 'partial', render: { timedOut: true } });
    await capture(at, 'x', { url: page('tall'), quality: 'partial', render: { screenshotFallback: 'window' } });
    await capture(at, 'x', { url: page('login'), render: { loginWall: 'form' } });
    await capture(at, 'x', { url: page('refused'), status: 403 });
    await capture(at, 'x', { url: page('broken'), status: 500 });
    await fail(at, page('blocked'), 'The site answered HTTP 429 (too many requests).');
    await fail(at, page('agreement'), 'The browser could not take a screenshot of this page. WRL tried 4 times.');
    const unsafe = await capture(at, 'x', { url: page('unsafe') });
    await env.DB.prepare('UPDATE captures SET quarantined = 1 WHERE id = ?').bind(unsafe).run();
    // One capture that can be compared is enough
    await capture(FIRST, 'one', { url: page('once') });
    await capture(at, 'one', { url: page('once') });
    await capture(day('10:00'), 'x', { url: page('once'), status: 503 });
    await tick(MONDAY);
    expect(sent[0].subject).toBe('No page changes in the week to 28 Dec 2026, 10 pages not compared');
    expect(textOf(sent[0])).toContain([
      '2 pages checked, nothing changed',
      '',
      'Not compared:',
      '  https://example.com/agreement: The browser could not take a screenshot of this page. WRL tried 4 times.',
      '  https://example.com/blocked: the site refused WRL (HTTP 429)',
      '  https://example.com/broken: it answers HTTP 500',
      '  https://example.com/careers: larger than 50 MB',
      '  https://example.com/feed: it makes more than 2,000 requests',
      '  https://example.com/login: it shows only a login form',
      '  https://example.com/refused: the site refused WRL (HTTP 403)',
      '  https://example.com/slow: it did not finish loading in time',
      '  https://example.com/tall: the browser could not capture all of it',
      '  https://example.com/unsafe: flagged as unsafe',
      '',
      'You get',
    ].join('\n'));
  });

  it('does not list a page twice that is reported with an error', async () => {
    await weekly('site', 'example.com');
    await capture(FIRST, 'one');
    await change(day('09:00'), 'Not found', { status: 404 });
    await tick(MONDAY);
    expect(sent[0].text).toContain('1 page checked, 1 changed\n');
    expect(sent[0].text).toContain('The page now answers HTTP 404.');
    expect(sent[0].text).not.toContain('Not compared');
    // It is still gone a week later
    await capture('2026-12-30T09:00:00.000Z', 'Not found', { status: 404 });
    await tick(NEXT_MONDAY);
    expect(sent[1].subject).toBe('No page compared in the week to 4 Jan 2027');
    expect(sent[1].text).toContain('Not compared:\n  https://example.com/pricing: it answers HTTP 404\n');
  });

  it('lists 20 pages that could not be compared and counts the rest', async () => {
    await weekly('site', 'example.com');
    for (const url of pages(22)) await capture(day('09:00'), 'x', { url, status: 403 });
    await tick(MONDAY);
    expect(sent[0].text.match(/the site refused WRL/g)).toHaveLength(20);
    expect(sent[0].text).toContain('  And 2 more pages\n');
  });

  it('counts a page by the setting that covers it', async () => {
    await weekly('schedule', TEST_SCHEDULE_ID);
    await watch('site', 'example.com', { email: 'daily' });
    await watch('page', 'https://example.com/muted', { email: 'weekly', muted: true });
    const scheduled = { scheduleId: TEST_SCHEDULE_ID };
    for (const at of [FIRST, day('09:00')]) {
      await capture(at, 'one', scheduled);
      await capture(at, 'one', { url: 'https://example.com/by-hand' });
      await capture(at, 'one', { url: 'https://example.com/muted', ...scheduled });
      await capture(at, 'one', { tenantId: 'other' });
    }
    await tick(MONDAY);
    expect(sent.map((m) => m.to)).toEqual(['owner@example.com']);
    expect(sent[0].text).toContain('1 page checked, nothing changed\n\nYou');
  });

  it('has the new and gone pages of a crawl', async () => {
    await weekly('schedule', TEST_SCHEDULE_ID);
    await run(RUN, day('08:00'), day('08:10'), 2);
    await env.DB.prepare("UPDATE crawls SET scope = 'host', compared = ? WHERE id = ?").bind(JSON.stringify({ previousCrawlId: RUN_2, at: day('08:11') }), RUN).run();
    const url = 'https://example.com/new';
    const id = await capture(day('08:05'), 'one', { url, scheduleId: TEST_SCHEDULE_ID, crawlId: RUN });
    await env.DB.prepare(
      "INSERT INTO crawl_pages (crawl_id, n, url, url_key, host, depth, found_by, state, capture_id, http_status, change) VALUES (?, 1, ?, ?, 'example.com', 0, 'start', 'captured', ?, 200, 'new')",
    ).bind(RUN, url, url, id).run();
    await tick(MONDAY);
    expect(sent[0].subject).toBe('Page changes in the week to 28 Dec 2026: 1 page');
    expect(sent[0].text).toContain('1 page checked, 1 new\n');
    expect(sent[0].text).toContain('New pages:\n  https://example.com/new\n');
    expect(sent[0].text).not.toContain('for the first time');
  });

  it('two crons at the same time send one email', async () => {
    await weekly('site', 'example.com');
    await Promise.all([tick(MONDAY), tick(MONDAY)]);
    expect(sent).toHaveLength(1);
  });

  it('starts with the Monday after the choice, with the changes that were waiting', async () => {
    await watch('site', 'example.com', { email: 'daily' });
    await capture(FIRST, 'one');
    await change(day('09:00'), 'two');
    await saveWatch(env.DB, 'default', 'site', 'example.com', { email: 'weekly' }, new Date(day('10:00')));
    await tick(day('10:01'));
    await tick('2026-12-27T07:00:00.000Z');
    expect(sent).toEqual([]);
    // Another field leaves the week as it is
    await saveWatch(env.DB, 'default', 'site', 'example.com', { minWords: 2 }, new Date('2026-12-28T07:00:30.000Z'));
    await saveWatch(env.DB, 'default', 'site', 'example.com', { email: 'weekly' }, new Date('2026-12-28T07:00:30.000Z'));
    await tick('2026-12-28T07:01:00.000Z');
    expect(sent.map((m) => m.subject)).toEqual(['Page changes in the week to 28 Dec 2026: 1 page']);
    expect(sent[0].text).toContain('1 page checked, 1 changed\n');
  });

  it('goes back to once a day', async () => {
    await weekly('site', 'example.com');
    await capture(FIRST, 'one');
    await change(day('09:00'), 'two');
    await watch('site', 'example.com', { email: 'daily' });
    expect((await settings()).data).toMatchObject([{ email: 'daily' }]);
    await tick('2026-12-27T07:00:00.000Z');
    expect(sent.map((m) => m.subject)).toEqual(['Page changes on 27 Dec 2026: 1 page']);
    await tick(MONDAY);
    expect(sent).toHaveLength(1);
  });

  it('nothing goes to an address that is not verified, also not later', async () => {
    await upsertNotificationPreferences(env.DB, 'default', { emailVerified: false });
    await weekly('site', 'example.com');
    await capture(FIRST, 'one');
    await change(day('09:00'), 'two');
    await tick(MONDAY);
    await verifyAddress();
    await tick('2026-12-28T07:01:00.000Z');
    expect(sent).toEqual([]);
  });

  it('stops when a Worker from before the choice turned the emails off', async () => {
    await weekly('site', 'example.com');
    // That one does not know the column weekly
    await env.DB.prepare("UPDATE change_watches SET email = 'off'").run();
    await tick(MONDAY);
    expect(sent).toEqual([]);
    expect((await settings()).data).toMatchObject([{ email: 'off' }]);
  });

  it('shows the choice in the API', async () => {
    await weekly('site', 'example.com');
    expect((await settings()).data).toMatchObject([{ scope: 'site', email: 'weekly' }]);
    expect((await settings()).data[0]).not.toHaveProperty('weekly');
  });
});

describe('the first Monday after the deploy (phase 0362)', () => {
  // Settings from before have weekly = 0, from the migration
  const quietPages = async () => {
    await capture(FIRST, 'one');
    await capture('2026-12-27T12:00:00.000Z', 'one');
    await capture('2026-12-27T12:00:00.000Z', 'x', { url: 'https://example.com/careers', quality: 'partial', render: { sizeLimitReached: true } });
  };

  it.each(['off', 'daily', 'immediate'])('sends nothing about quiet pages with "%s"', async (email) => {
    await env.DB.prepare(
      "INSERT INTO change_watches (id, tenant_id, scope, target, email, created_at, updated_at) VALUES ('wat_1', 'default', 'site', 'example.com', ?1, ?2, ?2)",
    ).bind(email, FIRST).run();
    await quietPages();
    for (const time of ['07:00', '07:01', '08:00']) await tick(`2026-12-28T${time}:00.000Z`);
    expect(sent).toEqual([]);
    expect((await settings()).data).toMatchObject([{ email }]);
  });
});

describe('what stops the emails', () => {
  const setup = async (fields = { email: 'immediate' }) => {
    await watch('site', 'example.com', fields);
    await capture(day('08:00'), 'one');
    await change(day('09:00'), 'two');
  };

  it('nothing is sent for a setting without emails, also not when they are turned on later', async () => {
    await setup({});
    await tick('09:10');
    await tick('2026-12-27T07:00:00.000Z');
    await watch('site', 'example.com', { email: 'immediate' });
    await tick('2026-12-27T08:00:00.000Z');
    expect(sent).toEqual([]);
  });

  it('one click on Unsubscribe stops all of them and keeps the settings', async () => {
    await setup();
    await tick('09:10');
    const { unsubscribeUrl } = sent[0];
    const token = new URL(unsubscribeUrl).searchParams.get('token');
    const page = await SELF.fetch(`https://example.com/v1/notifications/unsubscribe?token=${token}`);
    expect(await page.text()).toContain('Unsubscribe from Page changes');
    const res = await SELF.fetch(`https://example.com/v1/notifications/unsubscribe?token=${token}`, {
      method: 'POST', body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }),
    });
    expect(await res.text()).toContain('You have been unsubscribed');

    await change(day('11:00'), 'three');
    await tick('11:10');
    await tick('2026-12-27T07:00:00.000Z');
    expect(sent).toHaveLength(1);
    expect(await settings()).toMatchObject({ emailBlocked: 'unsubscribed', data: [{ email: 'immediate', emailBlocked: 'unsubscribed' }] });

    // Turned on again: what happened in between is not sent, and the next change is
    await upsertNotificationPreferences(env.DB, 'default', { notifications: { page_changes: true } });
    await tick('2026-12-27T08:00:00.000Z');
    expect(sent).toHaveLength(1);
    await change('2026-12-27T08:01:00.000Z', 'four');
    await tick('2026-12-27T08:11:00.000Z');
    expect(sent).toHaveLength(2);
  });

  it('nothing goes to an address that is not verified, or to none', async () => {
    await upsertNotificationPreferences(env.DB, 'default', { email: 'new@example.com' });
    await setup();
    await tick('09:10');
    expect(sent).toEqual([]);
    expect((await settings()).emailBlocked).toBe('not_verified');
    // The hour between two emails starts with an email
    await verifyAddress();
    await change(day('09:20'), 'three');
    await tick('09:30');
    expect(sent).toHaveLength(1);

    await upsertNotificationPreferences(env.DB, 'default', { email: null });
    expect((await settings()).emailBlocked).toBe('no_address');
  });

  it('turning a setting off drops the changes that wait for an email', async () => {
    await setup();
    await watch('site', 'example.com', { email: 'off' });
    await watch('site', 'example.com', { email: 'immediate' });
    await tick('09:10');
    expect(sent).toEqual([]);
  });

  it('muting a page drops its changes, whatever setting they came from', async () => {
    await setup({ email: 'daily' });
    const other = 'https://example.com/other';
    await capture(FIRST, 'one', { url: other });
    await change(day('09:00'), 'two', { url: other });
    await watch('page', PAGE, { muted: true });
    await tick('2026-12-27T07:00:00.000Z');
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain(other);
    expect(sent[0].text).not.toContain(PAGE);
  });

  it('a failure in one account does not stop the email of another', async () => {
    await setup();
    await change(day('09:01'), 'three');
    await seedApiKey(env.DB, 'wrl_live_' + 'c'.repeat(32), { tenantId: 'other', scopes: ['capture'] });
    await verifyAddress('other', 'other@example.com');
    await watch('site', 'example.com', { email: 'immediate' }, 'other');
    await capture(day('08:00'), 'one', { tenantId: 'other' });
    await change(day('09:02'), 'two', { tenantId: 'other' });
    await tick('09:12', { BUCKET: { async get() { throw new Error('R2 is down'); } } });
    expect(sent.map((m) => m.to)).toEqual(['other@example.com']);
  });
});

describe('the cron', () => {
  it('is wired into the minute tick', async () => {
    const { default: worker } = await import('../src/index.js');
    const { createScheduledController, createExecutionContext, waitOnExecutionContext } = await import('cloudflare:test');
    await watch('site', 'example.com', { email: 'immediate' });
    await capture(day('08:00'), 'one');
    await change(day('09:00'), 'two');
    const ctx = createExecutionContext();
    const controller = createScheduledController({ scheduledTime: new Date(day('09:15')), cron: '*/1 * * * *' });
    await worker.scheduled(controller, testEnv, ctx);
    await waitOnExecutionContext(ctx);
    expect(sent.filter((m) => m.notificationType === 'page_changes')).toHaveLength(1);
  });
});
