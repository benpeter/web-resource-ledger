// tva
/**
 * Crawls in the dashboard (phase 0293): the form with its cost, the list, the
 * page of a crawl, and the ways to it from Captures and Sites. The views run on
 * a small DOM (test/mini-dom.js).
 */

import { describe, it, expect } from 'vitest';
import * as auth from '../src/ui/ui-auth.js';
import * as billing from '../src/ui/ui-billing.js';
import * as cases from '../src/ui/ui-cases.js';
import * as detail from '../src/ui/ui-detail.js';
import * as diff from '../src/ui/ui-diff.js';
import * as login from '../src/ui/ui-login.js';
import * as notifications from '../src/ui/ui-notifications.js';
import * as poll from '../src/ui/ui-poll.js';
import * as qualified from '../src/ui/ui-qualified.js';
import * as records from '../src/ui/ui-records.js';
import * as schedules from '../src/ui/ui-schedules.js';
import * as settings from '../src/ui/ui-settings.js';
import * as sites from '../src/ui/ui-sites.js';
import * as submit from '../src/ui/ui-submit.js';
import * as tos from '../src/ui/ui-tos.js';
import * as welcome from '../src/ui/ui-welcome.js';
import { CRAWLS_JS } from '../src/ui/ui-crawls.js';
import { htmlDashboard } from '../src/ui/ui-shell.js';
import { PAGE_REASONS } from '../src/crawl-reasons.js';
import { miniDocument } from './mini-dom.js';

const ID = 'crl_' + 'a'.repeat(32);
const CAP = 'cap_' + '1'.repeat(32);
const NOW = Date.parse('2026-12-28T09:22:10.000Z');

const SOURCE = [auth.AUTH_JS, qualified.QUALIFIED_JS, schedules.SCHEDULES_JS, sites.SITES_JS, cases.CASES_JS, poll.POLL_JS, submit.SUBMIT_VIEW_JS, CRAWLS_JS].join('\n');
const EXPOSED = [...CRAWLS_JS.matchAll(/^function ([\w$]+)/gm)].map((m) => m[1]).concat('renderCaptures', 'sites_addSiteForm');

/** The views with a document and an API that answers from `answers`, as in ui-cases.test.js. */
function open(answers = {}, { method = 'session' } = {}) {
  const document = miniDocument();
  const sent = [];
  const saved = [];
  const timers = new Map();
  class FileURL extends URL {
    static createObjectURL(content) { saved.push([undefined, content]); return `blob:${saved.length}`; }
    static revokeObjectURL() {}
  }
  const append = document.body.appendChild.bind(document.body);
  document.body.appendChild = (el) => { if (el.download) saved.at(-1)[0] = el.download; return append(el); };
  const location = { hash: '#/crawls', replace(to) { this.hash = to; } };
  const request = (path, options = {}) => {
    const verb = options.method ?? 'GET';
    const body = options.body ? JSON.parse(options.body) : undefined;
    sent.push([verb, path, ...(body === undefined ? [] : [body])]);
    let answer = answers[`${verb} ${path}`] ?? answers[`${verb} ${path.split('?')[0]}`];
    if (Array.isArray(answer) && Array.isArray(answer[0])) answer = answer.length > 1 ? answer.shift() : answer[0];
    if (typeof answer === 'function') answer = answer(path, body);
    if (!answer) return Promise.reject(new TypeError('Failed to fetch'));
    const [status, data] = answer;
    return Promise.resolve({ ok: status < 400, status, headers: new Headers(), json: () => Promise.resolve(data) });
  };
  let lastTimer = 0;
  // eslint-disable-next-line no-new-func
  const ui = new Function('document', 'location', 'window', 'request', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'URL', 'Date', `${SOURCE}
    apiFetch = request;
    _authMethod = '${method}';
    return { ${EXPOSED.join(', ')} };`)(
    document, location, { addEventListener() {} }, request,
    (fn, ms) => { timers.set(++lastTimer, { fn, ms }); return lastTimer; }, () => 0, (id) => timers.delete(id), () => {}, FileURL,
    class extends Date { constructor(...args) { super(...(args.length ? args : [NOW])); } static now() { return NOW; } },
  );
  const view = document.getElementById('view');
  const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
  return {
    ui, document, view, sent, saved, location, settle,
    text: () => view.textContent,
    button: (label) => view.querySelectorAll('button').find((b) => b.textContent === label && !b.hidden),
    link: (label) => view.querySelectorAll('a').find((a) => a.textContent === label && !a.hidden),
    byLabel: (label) => document.getElementById(view.querySelectorAll('label').find((l) => l.textContent === label)?.htmlFor),
    waiting: (ms) => [...timers.values()].filter((t) => t.ms === ms).length,
    async tick(ms) {
      for (const [id, t] of [...timers]) if (t.ms === ms) { timers.delete(id); t.fn(); }
      await settle();
    },
    async type(el, value) { el.value = value; el.dispatch('input'); await settle(); },
  };
}

const ui = open().ui;

const estimate = (over = {}) => ({
  captures: 100, atMost: true, minutes: 10, sitemapPages: 96, robots: [{ host: 'example.com', status: 200, startAllowed: true, crawlDelay: null }],
  free: { perMonth: 200, leftThisMonth: 200 }, hasPaymentMethod: false, ...over,
  cost: { currency: 'EUR', amount: 0, qualifiedTimestamps: 0, ...over.cost },
});
const crawl = (over = {}) => ({
  id: ID, name: null, scheduleId: null, startUrls: ['https://old.example.edu/'], scope: 'host', pathPrefix: null, maxDepth: null, maxPages: 300,
  sitemap: true, robots: 'respect', qualifiedTimestamp: null, status: 'running', endReason: null, waitingUntil: null,
  leftOutReasons: {}, linksOutsideScope: 0, notListed: 0,
  hosts: [{ host: 'old.example.edu', robots: { status: 200, startAllowed: true, crawlDelay: null }, sitemapUrls: 96, sitemapError: null, refused: null, startsPerMinute: 10 }],
  createdAt: '2026-12-28T09:14:02.000Z', finishedAt: null, estimatedEndAt: '2026-12-28T09:34:10.000Z',
  dashboardUrl: 'https://api.webresourceledger.com/ui#/crawls/x', manifestUrl: null, verifyUrl: null, ...over,
  counts: { found: 257, queued: 120, capturing: 8, captured: 84, failed: 2, leftOut: 43, ...over.counts },
});
const done = (over = {}) => crawl({
  status: 'complete', endReason: 'all_pages_done', finishedAt: '2026-12-28T09:26:00.000Z', estimatedEndAt: null,
  verifyUrl: `https://api.webresourceledger.com/v1/verify/${ID}`, ...over,
  counts: { found: 151, queued: 0, capturing: 0, captured: 104, failed: 2, leftOut: 45, ...over.counts },
});
const item = (n, path, over = {}) => ({
  n, url: `https://old.example.edu${path}`, state: 'captured', reason: null, error: null, depth: 1, foundOn: 'https://old.example.edu/', foundBy: 'link',
  captureId: CAP, httpStatus: 200, finalUrl: null, duplicateOf: null, capturedAt: '2026-12-28T09:16:40.000Z', bundleHash: 'sha256:ab',
  verifyUrl: `https://api.webresourceledger.com/v1/verify/${CAP}`, ...over,
});

describe('the source', () => {
  it('has no innerHTML, and no name another view has too', () => {
    expect(CRAWLS_JS).not.toContain('innerHTML');
    const names = (source) => [...source.matchAll(/^(?:function|var) ([\w$]+)/gm)].map((m) => m[1]);
    const others = new Set([auth, billing, cases, detail, diff, login, notifications, poll, qualified, records, schedules, settings, sites, submit, tos, welcome]
      .flatMap((module) => Object.values(module)).filter((v) => typeof v === 'string').flatMap(names));
    expect(names(CRAWLS_JS).filter((name) => others.has(name))).toEqual([]);
  });

  it('is in the page, with its routes and its place in the navigation', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('function renderCrawls(');
    expect(html).toContain("path === '/crawls'");
    const nav = [...auth.AUTH_JS.matchAll(/_makeLink\('#\/[a-z]+', '([^']+)', 'nav-link'\)/g)].map((m) => m[1]);
    expect(nav.slice(0, 4)).toEqual(['Captures', 'Crawls', 'Cases', 'Sites']);
  });
});

describe('the cost of a crawl before it starts', () => {
  const lines = (over) => ui.crawls_costText(estimate(over));

  it('fits into the free captures', () => {
    expect(lines()).toBe('At most 100 captures, about 10 a minute, so about 10 minutes. You have 200 free captures left this month.');
    expect(ui.crawls_startLabel(estimate())).toBe('Start crawl');
  });

  it('costs something, with a payment method', () => {
    const paid = { captures: 500, minutes: 50, hasPaymentMethod: true, cost: { amount: 15 } };
    expect(lines(paid)).toBe('At most 500 captures, about 10 a minute, so about 50 minutes. 200 are free this month, the others cost at most \u20ac15.00.');
    expect(ui.crawls_startLabel(estimate(paid))).toBe('Start crawl, at most \u20ac15.00');
    expect(lines({ ...paid, free: { perMonth: 200, leftThisMonth: 0 }, cost: { amount: 25 } })).toContain('minutes. They cost at most \u20ac25.00.');
  });

  it('has not enough free captures and no payment method', () => {
    const over = { captures: 500, minutes: 50, cost: { amount: 15 } };
    expect(lines(over)).toBe("At most 500 captures. You have 200 free captures left this month. WRL captures 200 pages and then waits up to 7 days for a payment method or for next month's free captures. With a payment method the other 300 cost at most \u20ac15.00.");
    expect(ui.crawls_startLabel(estimate(over))).toBe('Start crawl');
  });

  it('has no free captures left', () => {
    expect(lines({ free: { perMonth: 200, leftThisMonth: 0 }, cost: { amount: 5 } })).toBe('The free captures of this month are used up. Add a payment method to start a crawl.');
    expect(ui.crawls_canStart(estimate({ free: { perMonth: 200, leftThisMonth: 0 } }))).toBe(false);
    expect(ui.crawls_canStart(estimate({ free: { perMonth: 200, leftThisMonth: 0 }, hasPaymentMethod: true }))).toBe(true);
  });

  it('adds qualified timestamps', () => {
    expect(lines({ captures: 500, minutes: 50, hasPaymentMethod: true, cost: { amount: 60, qualifiedTimestamps: 45 } }))
      .toBe('At most 500 captures, about 10 a minute, so about 50 minutes. 200 are free this month, the others cost at most \u20ac15.00. Qualified timestamps: 50 a month are free, the others cost \u20ac0.10 each, at most \u20ac45.00 for this crawl.');
    expect(lines({ captures: 100, hasPaymentMethod: true, cost: { amount: 5, qualifiedTimestamps: 5 } })).toContain('You have 200 free captures left this month. Qualified timestamps:');
  });

  it('is exact for a list', () => {
    expect(lines({ captures: 68, atMost: false, minutes: 7 })).toBe('68 pages, about 10 a minute, so about 7 minutes. You have 200 free captures left this month.');
    expect(lines({ captures: 300, atMost: false, minutes: 30, hasPaymentMethod: true, cost: { amount: 5 } })).toContain('200 are free this month, the others cost \u20ac5.00.');
    expect(ui.crawls_startLabel(estimate({ captures: 300, atMost: false, hasPaymentMethod: true, cost: { amount: 5 } }))).toBe('Start crawl, \u20ac5.00');
    expect(lines({ captures: 1, atMost: false, minutes: 1 })).toBe('1 page, about 10 a minute, so about 1 minute. You have 200 free captures left this month.');
  });

  it('names longer times in hours and days, and a slow pace not at all', () => {
    expect(lines({ captures: 1000, minutes: 100, hasPaymentMethod: true, cost: { amount: 40 } })).toContain('about 10 a minute, so about 100 minutes.');
    expect(lines({ captures: 10000, minutes: 1000, hasPaymentMethod: true, cost: { amount: 490 } })).toContain('so about 17 hours.');
    expect(lines({ captures: 100, minutes: 6000 })).toContain('At most 100 captures in about 4 days.');
  });
});

describe('what robots.txt says before the start', () => {
  const notes = (robots, over = {}) => ui.crawls_robotsNotes(estimate({ robots: [{ host: 'example.com', status: 200, startAllowed: true, crawlDelay: null, ...robots }], ...over }));

  it.each([
    ['allows it', {}, []],
    ['does not allow the start', { startAllowed: false }, ['robots.txt of example.com does not allow WRL to follow links here. A crawl captures only the pages you list.']],
    ['asks for a delay', { crawlDelay: 30 }, ['robots.txt of example.com asks for 30 seconds between pages. This crawl takes about 50 minutes.']],
    ['cannot be read', { status: 503, startAllowed: null }, ['WRL could not read robots.txt of example.com. If that is still so when the crawl starts, only the pages you list are captured.']],
  ])('%s', (_case, robots, expected) => {
    expect(notes(robots, { minutes: 50 })).toEqual(expected);
  });
});

describe('the state of a crawl', () => {
  it.each([
    ['running', null, 'Running', 'badge--skip'],
    ['waiting', null, 'Waiting', 'badge--skip'],
    ['complete', 'all_pages_done', 'Done', 'badge--pass'],
    ['complete', 'page_limit', 'Page limit reached', 'badge--pass'],
    ['cancelled', 'cancelled', 'Cancelled', 'badge--skip'],
    ['stopped', 'site_refused', 'Stopped', 'badge--fail'],
  ])('%s, %s', (status, endReason, text, cls) => {
    expect(ui.crawls_status({ status, endReason })).toEqual({ text, cls });
  });

  it('in one line of the list', () => {
    expect(ui.crawls_rowText(crawl())).toBe('84 of up to 300 pages');
    expect(ui.crawls_rowText(crawl({ scope: 'list', maxPages: 68 }))).toBe('84 of 68 pages');
    expect(ui.crawls_rowText(done())).toBe('104 captured');
    expect(ui.crawls_rowText(crawl({ status: 'waiting', counts: { capturing: 0, captured: 200, failed: 0, queued: 112 } }))).toBe('200 captured, at least 100 left');
    expect(ui.crawls_rowText(crawl({ status: 'waiting', maxPages: 1000, counts: { capturing: 0, captured: 200, failed: 0, queued: 112 } }))).toBe('200 captured, at least 112 left');
  });

  const text = (record, account) => ui.crawls_statusText(record, NOW, account);

  it('while it runs', () => {
    expect(text(crawl())).toBe('Running since 28 Dec 2026, 09:14 UTC. About 12 minutes left.');
    expect(text(crawl({ estimatedEndAt: null }))).toBe('Running since 28 Dec 2026, 09:14 UTC.');
    expect(text(crawl({ estimatedEndAt: '2026-12-28T09:22:20.000Z' }))).toBe('Running since 28 Dec 2026, 09:14 UTC. About 1 minute left.');
  });

  it('when it is done', () => {
    expect(text(done())).toBe('Done. 104 pages captured from 09:14 to 09:26 UTC on 28 Dec 2026.');
    expect(text(done({ finishedAt: '2026-12-29T00:03:00.000Z' }))).toBe('Done. 104 pages captured from 28 Dec 2026, 09:14 UTC to 29 Dec 2026, 00:03 UTC.');
    expect(text(done({ counts: { captured: 1 } }))).toContain('1 page captured');
  });

  const refused = [{ host: 'old.example.edu', robots: { status: 200, startAllowed: true }, refused: { httpStatus: 403 } }];
  it.each([
    ['page_limit', { status: 'complete', endReason: 'page_limit', counts: { captured: 300 }, leftOutReasons: { page_limit: 120 } },
      'Page limit reached. 300 pages captured. WRL found 120 more pages.'],
    ['site_refused', { status: 'stopped', endReason: 'site_refused', hosts: refused, counts: { captured: 41 }, leftOutReasons: { site_refused: 9 } },
      'Stopped. old.example.edu refused 5 pages in a row, the last one with HTTP 403. 41 pages are captured.'],
    ['quota', { status: 'stopped', endReason: 'quota', counts: { captured: 200 }, leftOutReasons: { quota: 112 } },
      'Stopped after waiting 7 days for free captures. 200 pages are captured, at least 112 are not.'],
    ['account', { status: 'stopped', endReason: 'account' }, "Stopped. This account can't capture at the moment."],
    ['time_limit', { status: 'stopped', endReason: 'time_limit', counts: { captured: 8400 }, leftOutReasons: { time_limit: 1600 } },
      'Stopped after 7 days. 8,400 pages are captured, 1,600 are not.'],
    ['cancelled', { status: 'cancelled', endReason: 'cancelled', counts: { captured: 92 }, leftOutReasons: { cancelled: 5 } }, 'Cancelled. 92 pages are captured.'],
  ])('when it ended with %s', (_reason, over, expected) => {
    expect(text(done(over))).toBe(expected);
  });

  it('while captures of a cancelled crawl still run', () => {
    expect(text(crawl({ status: 'cancelled', endReason: 'cancelled', counts: { queued: 0, capturing: 8, captured: 84 } })))
      .toBe('Cancelled. 84 pages are captured, 8 are still being captured.');
  });

  it('while it waits', () => {
    const waiting = crawl({ status: 'waiting', maxPages: 1000, waitingUntil: '2027-01-19T10:00:00.000Z', estimatedEndAt: null, counts: { capturing: 0, captured: 200, failed: 0, queued: 112 } });
    expect(text(waiting)).toBe('Waiting. The free captures of this month are used up. 200 pages are captured, at least 112 are left. The crawl goes on when you add a payment method or when a new month starts on 1 Jan 2027.');
    expect(ui.crawls_statusText({ ...waiting, waitingUntil: '2026-12-30T10:00:00.000Z' }, NOW))
      .toContain('The crawl goes on when you add a payment method, or ends on 30 Dec 2026.');
    expect(text(waiting, { hasPaymentMethod: true })).toBe('Waiting. The captures of this account for this month are used up. 200 pages are captured, at least 112 are left. The crawl goes on when a new month starts on 1 Jan 2027.');
  });

  it('says what it covers and what it did not follow', () => {
    expect(ui.crawls_aboutText(crawl({ linksOutsideScope: 402 }))).toBe('Starts at https://old.example.edu/. This website only, at most 300 pages. 402 links lead to other websites and are not followed.');
    expect(ui.crawls_aboutText(crawl({ scope: 'subdomains', linksOutsideScope: 1, pathPrefix: '/blog/', maxDepth: 2 })))
      .toBe('Starts at https://old.example.edu/. This website and its subdomains, at most 300 pages. Only pages below /blog/, at most 2 links from the start. 1 link leads to other websites and is not followed.');
    expect(ui.crawls_aboutText(crawl({ scope: 'list', maxPages: 68 }))).toBe('A list of 68 pages.');
    expect(ui.crawls_aboutText(crawl({ startUrls: ['https://a.example/', 'https://b.example/', 'https://c.example/'] }))).toContain('Starts at https://a.example/ and 2 more addresses. These websites only,');
  });

  it('says what got in the way', () => {
    const notes = (hosts, over = {}) => ui.crawls_notes(crawl({ hosts: hosts.map((h) => ({ ...crawl().hosts[0], ...h })), ...over }));
    expect(notes([{}])).toEqual([]);
    expect(notes([{ robots: { status: 200, startAllowed: false } }])).toEqual(['robots.txt of old.example.edu does not allow WRL to follow links there. Only the pages you named were captured.']);
    expect(notes([{ robots: { status: null, startAllowed: false } }])).toEqual(['WRL could not read robots.txt of old.example.edu, so it followed no links there. Only the pages you named were captured.']);
    expect(notes([{ sitemapError: 'x' }])).toEqual(['WRL could not read a sitemap of old.example.edu, so it only followed links there.']);
    expect(notes([{}, { host: 'b.example', refused: { httpStatus: null } }])).toEqual(['b.example refused 5 pages in a row, the last one without an answer. WRL left its other pages out.']);
    expect(notes([{}], { notListed: 1234 })).toEqual(['1,234 more addresses were found and are not in the list.']);
  });
});

describe('a page of a crawl', () => {
  it('has a text for each reason', () => {
    for (const reason of PAGE_REASONS) expect(ui.crawls_reasonText({ reason, duplicateOf: 'https://x.example/a' }), reason).toMatch(/^[A-Zr]/);
    expect(ui.crawls_reasonText({ reason: 'robots' })).toBe('robots.txt does not allow it');
    expect(ui.crawls_reasonText({ reason: 'duplicate', duplicateOf: 'https://old.example.edu/old?x=1' })).toBe('Same page as /old?x=1');
  });

  it.each([
    [{}, 'Captured'],
    [{ httpStatus: 404 }, 'HTTP 404'],
    [{ finalUrl: 'https://other.example/x' }, 'Captured, redirected to other.example'],
    [{ finalUrl: 'https://old.example.edu/x/' }, 'Captured'],
    [{ state: 'capturing' }, 'Being captured'],
    [{ state: 'queued' }, 'Waiting'],
    [{ state: 'failed', error: 'Page did not finish loading within 20 seconds' }, 'Failed: Page did not finish loading within 20 seconds'],
    [{ state: 'failed', reason: 'no_result' }, 'Failed: No result after 90 minutes'],
    [{ state: 'left_out', reason: 'robots' }, 'Left out: robots.txt does not allow it'],
  ])('%j', (over, expected) => {
    expect(ui.crawls_pageText(item(1, '/x', over))).toBe(expected);
  });

  it('as a line of the CSV', () => {
    expect(ui.crawls_csv([item(2, '/a"b,c'), item(3, '/x', { state: 'left_out', reason: 'robots', captureId: null, httpStatus: null, capturedAt: null, bundleHash: null, verifyUrl: null, foundOn: null })])).toBe([
      'url,state,reason,depth,found_on,capture_id,captured_at,http_status,bundle_hash,verify_url',
      `"https://old.example.edu/a""b,c",captured,,1,https://old.example.edu/,${CAP},2026-12-28T09:16:40.000Z,200,sha256:ab,https://api.webresourceledger.com/v1/verify/${CAP}`,
      'https://old.example.edu/x,left_out,robots,1,,,,,,',
      '',
    ].join('\r\n'));
  });
});

describe('#/crawls', () => {
  const EMPTY = { 'GET /v1/crawls': [200, { data: [], next: null }], 'GET /v1/account/notifications': [200, { email: 'a@example.com', emailVerified: true, notifications: { crawl_finished: true } }] };
  async function list(answers = {}, { prefill, method } = {}) {
    const page = open({ ...EMPTY, ...answers }, { method });
    page.ui.renderCrawls(prefill);
    page.ui.mountCrawls();
    await page.settle();
    return page;
  }

  it('is a form when there is no crawl yet', async () => {
    const page = await list();
    expect(page.view.querySelector('details').open).toBe(true);
    expect(page.text()).toContain('No crawls yet. A crawl starts at one page, follows its links and captures each page it finds.');
    expect(page.text()).toContain('You can close this page while the crawl runs. WRL emails you when it is done, if it takes longer than 5 minutes.');
  });

  it('promises no email that would not come', async () => {
    for (const prefs of [{ email: null, emailVerified: false }, { email: 'a@example.com', emailVerified: false }, { email: 'a@example.com', emailVerified: true, notifications: { crawl_finished: false } }]) {
      const page = await list({ 'GET /v1/account/notifications': [200, prefs] });
      expect(page.text()).toContain('You can close this page while the crawl runs. It appears in the list below.');
      expect(page.text()).not.toContain('WRL emails you');
    }
  });

  it('lists crawls with their state', async () => {
    const page = await list({ 'GET /v1/crawls': [200, { data: [crawl({ name: 'Harbour story' }), done({ id: 'crl_' + 'b'.repeat(32) })], next: null }] });
    expect(page.view.querySelector('details').open).toBeFalsy();
    const rows = page.view.querySelectorAll('li').map((li) => li.textContent);
    expect(rows).toEqual(['Harbour storyRunning84 of up to 300 pages28 Dec 2026, 09:14', 'old.example.eduDone104 captured28 Dec 2026, 09:14']);
    expect(page.link('Harbour story').href).toBe(`#/crawls/${ID}`);
  });

  it('loads more crawls, and refreshes while one runs', async () => {
    const page = await list({ 'GET /v1/crawls': (path) => [200, path.includes('before=') ? { data: [done({ id: 'crl_' + 'c'.repeat(32), name: 'Older' })], next: null } : { data: [crawl()], next: '2026-12-28T09:14:02.000Z,x' }] });
    page.button('Load more').click();
    await page.settle();
    expect(page.sent.at(-1)[1]).toBe('/v1/crawls?limit=50&before=2026-12-28T09%3A14%3A02.000Z%2Cx');
    expect(page.view.querySelectorAll('li')).toHaveLength(2);
    expect(page.button('Load more')).toBeUndefined();
    expect(page.waiting(15000)).toBe(1);
    const idle = await list({ 'GET /v1/crawls': [200, { data: [done()], next: null }] });
    expect(idle.waiting(15000)).toBe(0);
  });

  it('asks for the cost 600 ms after the last change, then starts', async () => {
    const page = await list({
      'POST /v1/crawls/estimate': [200, estimate({ sitemapPages: 312 })],
      'POST /v1/crawls': [202, { id: ID }],
    });
    const address = page.byLabel('Start at (one address per line)');
    await page.type(address, 'example.com/');
    expect(page.text()).toContain('Reading robots.txt and the sitemap...');
    expect(page.sent.filter(([, path]) => path.endsWith('/estimate'))).toEqual([]);
    await page.tick(600);
    expect(page.sent.at(-1)).toEqual(['POST', '/v1/crawls/estimate', { url: 'https://example.com/', scope: 'host', maxPages: 100, sitemap: true }]);
    expect(page.text()).toContain('The sitemap lists 312 pages.');
    expect(page.text()).toContain('At most 100 captures, about 10 a minute, so about 10 minutes.');
    page.button('Use 312 as the page limit').click();
    expect(page.byLabel('Page limit').value).toBe('312');
    await page.tick(600);
    expect(page.sent.at(-1)[2].maxPages).toBe(312);
    expect(page.button('Use 312 as the page limit')).toBeUndefined();

    await page.type(page.byLabel('Name'), 'Before shutdown');
    page.view.querySelector('form').dispatch('submit');
    await page.settle();
    expect(page.sent.at(-1)).toEqual(['POST', '/v1/crawls', { url: 'https://example.com/', scope: 'host', name: 'Before shutdown', maxPages: 312, sitemap: true }]);
    expect(page.location.hash).toBe(`#/crawls/${ID}`);
  });

  it('starts nothing before its cost was on the screen', async () => {
    const page = await list({
      'POST /v1/crawls/estimate': [200, estimate({ captures: 500, minutes: 50, hasPaymentMethod: true, cost: { amount: 15 } })],
      'POST /v1/crawls': [202, { id: ID }],
    });
    await page.type(page.byLabel('Start at (one address per line)'), 'https://example.com/');
    page.view.querySelector('form').dispatch('submit');
    await page.settle();
    expect(page.sent.filter(([verb, path]) => verb === 'POST' && path === '/v1/crawls')).toEqual([]);
    expect(page.button('Start crawl, at most \u20ac15.00')).toBeDefined();
    page.view.querySelector('form').dispatch('submit');
    await page.settle();
    expect(page.location.hash).toBe(`#/crawls/${ID}`);
  });

  it('sends the options, and none of them for a list', async () => {
    const page = await list({ 'POST /v1/crawls/estimate': [200, estimate()] });
    await page.type(page.byLabel('Start at (one address per line)'), ' https://example.com/ \n\nexample.org ');
    await page.type(page.byLabel('Only pages below this path'), 'blog/');
    await page.type(page.byLabel('Links to follow from the start page, at most'), '3');
    const sitemap = page.byLabel('Also capture the pages in the sitemap');
    sitemap.checked = false;
    sitemap.dispatch('change');
    const ignore = page.byLabel('Ignore robots.txt (only for sites whose ownership you verified)');
    ignore.checked = true;
    ignore.dispatch('change');
    await page.tick(600);
    expect(page.sent.at(-1)[2]).toEqual({ urls: ['https://example.com/', 'https://example.org'], scope: 'host', maxPages: 100, pathPrefix: '/blog/', maxDepth: 3, sitemap: false, robots: 'ignore' });

    const only = page.byLabel('Only the pages I list');
    page.byLabel('This website: pages on the same host').checked = false;
    only.checked = true;
    only.dispatch('change');
    await page.tick(600);
    expect(page.sent.at(-1)[2]).toEqual({ urls: ['https://example.com/', 'https://example.org'], scope: 'list' });
    expect(page.byLabel('Page limit').parentNode.hidden).toBe(true);
  });

  it('shows what is wrong in the words of the form', async () => {
    const page = await list({ 'POST /v1/crawls/estimate': [[400, { detail: "Field 'maxPages' must be a whole number from 1 to 10000" }], [400, { detail: 'urls[1]: URL must use http or https' }]] });
    await page.type(page.byLabel('Start at (one address per line)'), 'https://example.com/');
    await page.tick(600);
    expect(page.text()).toContain('Page limit must be a whole number from 1 to 10000');
    await page.type(page.byLabel('Start at (one address per line)'), 'https://example.com/\nftp://example.org');
    await page.tick(600);
    expect(page.text()).toContain('Address 2: URL must use http or https');
  });

  it('starts nothing without free captures, and links to Billing', async () => {
    const page = await list({ 'POST /v1/crawls/estimate': [200, estimate({ free: { perMonth: 200, leftThisMonth: 0 }, cost: { amount: 5 } })] });
    await page.type(page.byLabel('Start at (one address per line)'), 'https://example.com/');
    await page.tick(600);
    expect(page.button('Start crawl').disabled).toBe(true);
    expect(page.link('Add a payment method').href).toBe('#/billing');
  });

  it('opens with an address or with the settings of another crawl', async () => {
    const page = await list({ 'POST /v1/crawls/estimate': [200, estimate()] }, { prefill: { urls: ['https://example.com/a', 'https://example.com/b'], scope: 'list', name: 'x' } });
    expect(page.view.querySelector('details').open).toBe(true);
    expect(page.byLabel('Start at (one address per line)').value).toBe('https://example.com/a\nhttps://example.com/b');
    expect(page.byLabel('Only the pages I list').checked).toBe(true);
    await page.tick(600);
    expect(page.sent.at(-1)[2]).toEqual({ urls: ['https://example.com/a', 'https://example.com/b'], scope: 'list' });
  });

  it('with a key that can only read there is no form', async () => {
    const readOnly = await list({ 'POST /v1/crawls/estimate': [403, { detail: "API key does not grant 'capture' scope" }] }, { method: 'apikey' });
    expect(readOnly.text()).toContain('This key can read crawls but not start them.');
    expect(readOnly.view.querySelector('details')).toBeNull();
    expect(readOnly.sent.some(([, path]) => path.includes('notifications'))).toBe(false);
    const full = await list({ 'POST /v1/crawls/estimate': [400, { detail: "Field 'url' or 'urls' is required" }] }, { method: 'apikey' });
    expect(full.view.querySelector('details')).not.toBeNull();
    expect(full.text()).toContain('It appears in the list below.');
  });
});

describe('#/crawls/{id}', () => {
  const PAGES = `GET /v1/crawls/${ID}/pages`;
  async function show(record, answers = {}, options) {
    const page = open({ [`GET /v1/crawls/${ID}`]: [200, record], [PAGES]: [200, { data: [item(1, '/'), item(2, '/map', { state: 'failed', error: 'x' })], next: null }], ...answers }, options);
    page.ui.renderCrawl();
    page.ui.mountCrawl(ID);
    await page.settle();
    return page;
  }

  it('shows the progress and the pages, and refreshes every 15 seconds until the end', async () => {
    const page = await show(crawl({ name: 'old.example.edu before shutdown', leftOutReasons: { robots: 43 } }), { [`GET /v1/crawls/${ID}`]: [[200, crawl({ name: 'old.example.edu before shutdown' })], [200, done()]] });
    expect(page.view.querySelector('h1').textContent).toBe('old.example.edu before shutdown');
    expect(page.text()).toContain('86 of at least 214 pages');
    expect(page.view.querySelector('progress').value).toBe('86');
    expect(page.view.querySelector('progress').max).toBe(214);
    for (const part of ['84 captured', '2 failed', '8 being captured', '120 waiting', '43 left out']) expect(page.text()).toContain(part);
    expect(page.view.querySelectorAll('li').map((li) => li.textContent)).toEqual(['/CapturedView capture', '/mapFailed: xView capture']);
    expect(page.link('View capture').href).toBe(`#/captures/${CAP}`);
    expect(page.button('Failed (2)')).toBeDefined();
    expect(page.button('Download pages (CSV)')).toBeUndefined();

    await page.tick(15000);
    expect(page.text()).toContain('Done. 104 pages captured');
    expect(page.view.querySelector('progress').parentNode.hidden).toBe(true);
    expect(page.button('Cancel crawl')).toBeUndefined();
    expect(page.waiting(15000)).toBe(0);
    expect(page.link('old.example.edu').href).toBe('#/sites/old.example.edu');
  });

  it('counts a list and a full page limit exactly', async () => {
    const list = await show(crawl({ scope: 'list', maxPages: 214 }));
    expect(list.text()).toContain('86 of 214 pages');
    const full = await show(crawl({ maxPages: 150 }));
    expect(full.text()).toContain('86 of 150 pages');
  });

  it('cancels after a question', async () => {
    const page = await show(crawl(), { [`POST /v1/crawls/${ID}/cancel`]: [200, crawl({ status: 'cancelled', endReason: 'cancelled', counts: { queued: 0 } })] });
    page.button('Cancel crawl').click();
    expect(page.text()).toContain('Stop this crawl? 8 pages are being captured and will finish. 120 pages will not be captured. The captures made so far stay.');
    page.button('Keep going').click();
    expect(page.text()).not.toContain('Stop this crawl?');
    page.button('Cancel crawl').click();
    page.button('Stop the crawl').click();
    await page.settle();
    expect(page.sent.some(([verb, path]) => verb === 'POST' && path.endsWith('/cancel'))).toBe(true);
    expect(page.text()).toContain('Cancelled. 84 pages are captured, 8 are still being captured.');
    expect(page.waiting(15000)).toBe(1);
  });

  it('filters by state, finds pages, and shows more of them', async () => {
    const many = Array.from({ length: 200 }, (_, i) => item(i + 1, `/p${i}`));
    const page = await show(done(), {
      [PAGES]: (path) => {
        const query = new URLSearchParams(path.split('?')[1]);
        if (query.get('state') === 'left_out') return [200, { data: [item(3, '/admin/', { state: 'left_out', reason: 'robots', captureId: null })], next: null }];
        if (query.get('after')) return [200, { data: [item(201, '/last')], next: null }];
        return [200, { data: query.get('limit') === '5000' ? [...many, item(201, '/last')] : many, next: query.get('limit') === '5000' ? null : 200 }];
      },
    });
    page.button('Show more').click();
    await page.settle();
    expect(page.view.querySelectorAll('li')).toHaveLength(201);
    page.button('Left out (45)').click();
    await page.settle();
    expect(page.view.querySelectorAll('li').map((li) => li.textContent)).toEqual(['/admin/Left out: robots.txt does not allow it']);
    page.button('All').click();
    await page.type(page.byLabel('Find a page'), 'OLD.example.edu/LAST');
    await page.tick(300);
    expect(page.view.querySelectorAll('li').map((li) => li.textContent)).toEqual(['/lastCapturedView capture']);
    await page.type(page.byLabel('Find a page'), 'nothing');
    await page.tick(300);
    expect(page.text()).toContain('No page matches.');
  });

  it('offers the pages over the limit as a list', async () => {
    const page = await show(done({ endReason: 'page_limit', name: 'Shutdown', leftOutReasons: { page_limit: 2 } }), {
      [`${PAGES}?limit=5000&state=left_out&reason=page_limit`]: [200, { data: [item(8, '/x'), item(9, '/y')], next: null }],
    });
    page.button('Capture the other 2 pages').click();
    await page.settle();
    expect(page.location.hash).toBe('#/crawls');
    page.ui.renderCrawls();
    expect(page.byLabel('Start at (one address per line)').value).toBe('https://old.example.edu/x\nhttps://old.example.edu/y');
    expect(page.byLabel('Only the pages I list').checked).toBe(true);
    expect(page.byLabel('Name').value).toBe('Shutdown');
  });

  it('opens the form with the settings of a crawl for another one', async () => {
    const page = await show(done({ scope: 'subdomains', maxDepth: 3, sitemap: false, robots: 'ignore', pathPrefix: '/blog/' }));
    page.button('Crawl again').click();
    await page.settle();
    page.ui.renderCrawls();
    expect(page.byLabel('This website and its subdomains').checked).toBe(true);
    expect(page.byLabel('Page limit').value).toBe('300');
    expect(page.byLabel('Only pages below this path').value).toBe('/blog/');
    expect(page.byLabel('Links to follow from the start page, at most').value).toBe('3');
    expect(page.byLabel('Also capture the pages in the sitemap').checked).toBe(false);
    expect(page.byLabel('Ignore robots.txt (only for sites whose ownership you verified)').checked).toBe(true);
  });

  it('links the signed list when it is there, and waits for it after the end', async () => {
    const unsigned = done({ finishedAt: new Date(NOW).toISOString(), verifyUrl: null });
    const page = await show(unsigned, { [`GET /v1/crawls/${ID}`]: [[200, unsigned], [200, done()]] });
    expect(page.link('Signed list')).toBeUndefined();
    expect(page.text()).toContain('WRL is making the signed list of this crawl.');
    await page.tick(15000);
    expect(page.link('Signed list').href).toBe(`/v1/verify/${ID}`);
    expect(page.text()).not.toContain('WRL is making');
    expect(page.waiting(15000)).toBe(0);
  });

  it('does not wait for a list that never comes', async () => {
    for (const over of [{ finishedAt: new Date(NOW - 16 * 60_000).toISOString() }, { finishedAt: new Date(NOW).toISOString(), scope: 'list', scheduleId: 'sch_x' }]) {
      const record = done({ ...over, verifyUrl: null });
      const page = await show(record);
      expect(page.text()).not.toContain('signed list');
      expect(page.link('Signed list')).toBeUndefined();
      expect(page.waiting(15000)).toBe(0);
    }
  });

  it('saves all pages as CSV', async () => {
    const page = await show(done(), { [`${PAGES}?limit=5000`]: [200, { data: [item(1, '/')], next: 1 }], [`${PAGES}?limit=5000&after=1`]: [200, { data: [item(2, '/a')], next: null }] });
    page.button('Download pages (CSV)').click();
    await page.settle();
    expect(page.saved[0][0]).toBe('wrl-crawl-old-example-edu.csv');
    expect((await page.saved[0][1].text()).split('\r\n')).toHaveLength(4);
  });

  it('names the host of each page when the crawl has more than one', async () => {
    const page = await show(crawl({ scope: 'subdomains' }), { [PAGES]: [200, { data: [item(1, '/'), item(2, '/a', { url: 'https://www.old.example.edu/a' })], next: null }] });
    expect(page.view.querySelectorAll('li').map((li) => li.textContent)).toEqual(['old.example.edu/CapturedView capture', 'www.old.example.edu/aCapturedView capture']);
  });

  it('waits for captures: Billing for a signed-in user', async () => {
    const waiting = crawl({ status: 'waiting', waitingUntil: '2027-01-03T10:00:00.000Z' });
    const page = await show(waiting, { 'GET /v1/account/usage': [200, { hasPaymentMethod: false }] });
    expect(page.link('Add a payment method').href).toBe('#/billing');
    expect(page.button('Cancel crawl')).toBeDefined();
    const paying = await show(waiting, { 'GET /v1/account/usage': [200, { hasPaymentMethod: true }] });
    expect(paying.text()).toContain('The captures of this account for this month are used up.');
    expect(paying.link('Add a payment method')).toBeUndefined();
  });

  it('says so when there is no such crawl or no connection', async () => {
    expect((await show(null, { [`GET /v1/crawls/${ID}`]: [404, {}] })).text()).toContain('Crawl not found.');
    expect((await show(null, { [`GET /v1/crawls/${ID}`]: undefined })).button('Try again')).toBeDefined();
  });
});

describe('the ways to a crawl from other views', () => {
  it('the list form of Captures links to it, and hands a long list over', async () => {
    const page = open({ 'GET /v1/captures': [200, { data: [], pagination: { total: 0 } }] });
    page.ui.renderCaptures();
    expect(page.text()).toContain("For a whole website, or if you don't want to keep this page open, start a crawl.");
    expect(page.link('start a crawl').href).toBe('#/crawls');
    const field = page.document.getElementById('bulk-urls');
    await page.type(field, Array.from({ length: 20 }, (_, i) => `https://example.com/${i}`).join('\n'));
    expect(page.button('Run this list as a crawl')).toBeUndefined();
    await page.type(field, Array.from({ length: 300 }, (_, i) => `https://example.com/${i}`).join('\n'));
    page.button('Run this list as a crawl').click();
    expect(page.location.hash).toBe('#/crawls');
    page.ui.renderCrawls();
    expect(page.byLabel('Only the pages I list').checked).toBe(true);
    expect(page.byLabel('Start at (one address per line)').value.split('\n')).toHaveLength(300);
  });

  it('Add a site offers one when it can read no sitemap', async () => {
    const page = open({ 'POST /v1/sites/example.com/sitemap': [422, { detail: 'The server answered HTTP 404' }], 'GET /v1/account/usage': [200, {}], 'GET /v1/sites/example.com': [404, {}] });
    const form = page.ui.sites_addSiteForm('example.com');
    page.view.appendChild(form);
    expect(page.text()).toContain('No sitemap? Start a crawl instead: it follows links.');
    form.querySelector('form').dispatch('submit');
    await page.settle();
    page.button('Crawl this website instead').click();
    expect(page.location.hash).toBe('#/crawls?url=https%3A%2F%2Fexample.com%2F');
  });
});
