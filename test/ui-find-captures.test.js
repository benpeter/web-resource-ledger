// tva
/**
 * Finding a capture in the dashboard (phase 0317): the search box, the buttons
 * and the dates above the captures, their place in the page's address, "Load
 * more", and the way back to the same rows. And the box on the Sites page. The
 * views run on a small DOM (test/mini-dom.js).
 */

import { describe, it, expect } from 'vitest';
import { AUTH_JS } from '../src/ui/ui-auth.js';
import { QUALIFIED_JS } from '../src/ui/ui-qualified.js';
import { SCHEDULES_JS } from '../src/ui/ui-schedules.js';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { CASES_JS } from '../src/ui/ui-cases.js';
import { MANY_JS } from '../src/ui/ui-many.js';
import { POLL_JS } from '../src/ui/ui-poll.js';
import { SUBMIT_VIEW_JS } from '../src/ui/ui-submit.js';
import { DETAIL_VIEW_JS } from '../src/ui/ui-detail.js';
import { htmlDashboard } from '../src/ui/ui-shell.js';
import { miniDocument } from './mini-dom.js';

const SOURCE = [AUTH_JS, QUALIFIED_JS, SCHEDULES_JS, SITES_JS, CASES_JS, MANY_JS, POLL_JS, SUBMIT_VIEW_JS, DETAIL_VIEW_JS].join('\n');
const SCHEDULE = 'sch_' + 'd'.repeat(32);
const CASE = 'case_' + 'c'.repeat(32);
const id = (n) => 'cap_' + String(n).padStart(32, '0');
const capture = (n, over = {}) => ({ id: id(n), status: 'complete', url: `https://example.com/${n}`, createdAt: '2026-12-24T09:01:00.000Z', completedAt: '2026-12-24T09:02:00.000Z', ...over });

/** An account with `count` captures, the way the API pages through them. */
const account = (count, rows = Array.from({ length: count }, (_, i) => capture(count - i))) => (path) => {
  const q = new URLSearchParams(path.split('?')[1]);
  const offset = Number(q.get('offset') ?? 0);
  const limit = Number(q.get('limit'));
  const data = rows.slice(offset, offset + limit);
  return [200, { data, pagination: { total: rows.length, offset, limit, hasMore: offset + data.length < rows.length } }];
};

/**
 * The views with a browser history. `lists` answers GET /v1/captures: a function
 * of the path, or a list of them for one request after the other.
 */
function open(lists, hash = '#/captures', { sites = [] } = {}) {
  const document = miniDocument();
  const sent = [];
  const timers = new Map();
  let lastTimer = 0;
  const entries = [{ hash, state: null }];
  let at = 0;
  const location = { get hash() { return entries[at].hash; } };
  const history = {
    get state() { return entries[at].state; },
    pushState(state, _, to) { entries.splice(++at, Infinity, { hash: to, state }); },
    replaceState(state, _, to) { entries[at] = { hash: to ?? entries[at].hash, state }; },
  };
  const window = { addEventListener() {}, history, scrollY: 0, scrollTo(_, y) { this.scrollY = y; } };
  const queue = Array.isArray(lists) ? [...lists] : null;
  const request = (path, options = {}) => {
    sent.push([options.method ?? 'GET', path]);
    let answer;
    if (path.startsWith('/v1/captures?')) answer = (queue ? (queue.length > 1 ? queue.shift() : queue[0]) : lists)(path);
    else if (path === '/v1/sites') answer = [200, { data: sites }];
    else if (path === '/v1/cases') answer = [200, { data: [] }];
    else if (path === '/v1/captures' && options.method === 'POST') answer = [202, { id: id(9999) }];
    if (!answer) return Promise.reject(new TypeError('Failed to fetch'));
    if (answer instanceof Promise) return answer;
    const [status, data, headers] = answer;
    return Promise.resolve({ ok: status < 400, status, headers: new Headers(headers), json: () => Promise.resolve(data) });
  };
  // eslint-disable-next-line no-new-func
  const ui = new Function('document', 'location', 'window', 'fetch', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', `${SOURCE}
    _authMethod = 'session';
    return { renderCaptures, mountCaptures, submit_keepList, submit_filterFrom, submit_filterQuery, renderSites, mountSites, buildBackLink, updateCaptureItem };`)(
    document, location, window, request,
    (fn, ms) => { timers.set(++lastTimer, { fn, ms }); return lastTimer; }, () => 0, (n) => timers.delete(n), () => {},
  );
  const view = document.getElementById('view');
  const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
  const show = async () => {
    if (location.hash.startsWith('#/captures/')) view.textContent = '';
    else { ui.renderCaptures(); ui.mountCaptures(); }
    await settle();
  };
  const page = {
    ui, document, view, window, history, location, settle, show,
    lists: () => sent.filter(([, path]) => path.startsWith('/v1/captures?')).map(([, path]) => decodeURIComponent(path.replace('/v1/captures?', ''))),
    rows: () => view.querySelectorAll('.capture-item').map((el) => el.dataset.captureId),
    count: () => view.querySelector('.captures-count').textContent,
    note: () => view.querySelector('.captures-note').textContent,
    button: (label) => view.querySelectorAll('button').find((b) => b.textContent === label && !b.hidden && b.style.display !== 'none'),
    link: (label) => view.querySelectorAll('a').find((a) => a.textContent === label),
    byLabel: (label) => document.getElementById(view.querySelectorAll('label').find((l) => l.textContent === label)?.htmlFor),
    async press(label) { page.button(label).click(); await settle(); },
    async type(label, value) { const el = page.byLabel(label); el.value = value; el.dispatch('input'); await page.tick(400); },
    async tick(ms) {
      for (const [n, t] of [...timers]) if (t.ms === ms) { timers.delete(n); t.fn(); }
      await settle();
    },
    // What the browser and the listener in ui-shell.js do for a link and for Back
    async follow(to) { entries.splice(++at, Infinity, { hash: to, state: null }); ui.submit_keepList(); window.scrollY = 0; await show(); },
    async back() { at -= 1; ui.submit_keepList(); window.scrollY = 0; await show(); },
  };
  return page;
}

async function captures(...args) {
  const page = open(...args);
  await page.show();
  return page;
}

describe('the filters above the captures', () => {
  it('are a search box, four buttons and two dates, all with a name', async () => {
    const page = await captures(account(3));
    expect(['All', 'Captured', 'Failed', 'Changed'].map((l) => page.button(l).getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false']);
    expect(page.byLabel('Find by address').type).toBe('search');
    expect([page.byLabel('From').type, page.byLabel('To').type]).toEqual(['date', 'date']);
    expect(page.link('Sites').href).toBe('#/sites');
    expect(page.lists()).toEqual(['limit=100&offset=0']);
  });

  it('are not there for an account without captures', async () => {
    const page = await captures(account(0));
    expect(page.view.querySelector('.captures-controls').hidden).toBe(true);
    expect(page.view.textContent).toContain('Capture a page to get a screenshot');
  });

  it('ask the API for what was chosen, and say how many there are', async () => {
    const page = await captures([account(686), account(71)]);
    expect(page.count()).toBe('Showing 100 of 686 captures');
    await page.press('Failed');
    expect(page.lists().at(-1)).toBe('limit=100&offset=0&status=failed');
    expect(page.count()).toBe('Showing 71 of 71 captures');
    expect(page.rows()).toHaveLength(71);
    expect(page.button('Failed').getAttribute('aria-pressed')).toBe('true');
    expect(page.button('All').getAttribute('aria-pressed')).toBe('false');
    await page.type('Find by address', 'bbc.com/news');
    await page.type('From', '2026-11-01');
    await page.type('To', '2026-11-30');
    expect(page.lists().at(-1)).toBe('limit=100&offset=0&status=failed&url_contains=bbc.com/news&created_after=2026-11-01T00:00:00.000Z&created_before=2026-12-01T00:00:00.000Z');
    await page.press('Changed');
    expect(page.lists().at(-1)).toContain('&changed=true&url_contains=');
    await page.press('Captured');
    expect(page.lists().at(-1)).toContain('&status=complete&url_contains=');
  });

  it('are in the address of the page, and a page opened with that address has them', async () => {
    const page = await captures(account(3));
    await page.press('Failed');
    await page.type('Find by address', 'a b&show=changed#ü');
    await page.type('From', '2026-11-01');
    const { hash } = page.location;
    expect(hash).toBe('#/captures?show=failed&find=a+b%26show%3Dchanged%23%C3%BC&from=2026-11-01');

    const again = await captures(account(3), hash);
    expect(again.button('Failed').getAttribute('aria-pressed')).toBe('true');
    expect(again.byLabel('Find by address').value).toBe('a b&show=changed#ü');
    expect(again.byLabel('From').value).toBe('2026-11-01');
    expect(again.lists()).toEqual([page.lists().at(-1)]);
  });

  it('ignore what an address can not mean', () => {
    const { ui } = open(account(0));
    expect(ui.submit_filterFrom('#/captures?show=all&from=2026-13-45&to=yesterday&find=%20')).toEqual({ show: '', find: '', from: '', to: '' });
    expect(ui.submit_filterFrom('#/captures')).toEqual({ show: '', find: '', from: '', to: '' });
    expect(ui.submit_filterQuery(ui.submit_filterFrom('#/captures?show=toString'))).toBe('');
  });

  it('keep the schedule and the case that the address names', async () => {
    const page = await captures(account(3), `#/captures?schedule=${SCHEDULE}&case=${CASE}`);
    await page.press('Failed');
    expect(page.location.hash).toBe(`#/captures?schedule=${SCHEDULE}&case=${CASE}&show=failed`);
    expect(page.lists().at(-1)).toBe(`limit=100&offset=0&schedule_id=${SCHEDULE}&status=failed`);
  });

  it('make one step in the browser history for a search, not one per letter', async () => {
    const page = await captures(account(3));
    await page.type('Find by address', 'b');
    await page.type('Find by address', 'bbc');
    await page.press('Failed');
    await page.back();
    expect(page.byLabel('Find by address').value).toBe('bbc');
    expect(page.button('Failed').getAttribute('aria-pressed')).toBe('false');
    await page.back();
    expect(page.location.hash).toBe('#/captures');
    expect(page.byLabel('Find by address').value).toBe('');
  });

  it('say so when nothing matches, with a way back to all', async () => {
    const page = await captures(account(0), '#/captures?show=changed');
    expect(page.view.textContent).toContain('No captures match.');
    expect(page.link('Show all captures').href).toBe('#/captures');
    expect(page.view.querySelector('.captures-controls').hidden).toBe(false);
  });

  it('do not ask the API when the first day is after the last', async () => {
    const page = await captures(account(3), '#/captures?from=2026-11-30&to=2026-11-01');
    expect(page.lists()).toEqual([]);
    expect(page.note()).toBe('The first day is after the last day.');
  });

  it('show the rows of the last choice when an earlier answer comes late', async () => {
    let answer;
    const late = new Promise((resolve) => { answer = resolve; });
    const page = await captures([account(5), () => late, account(2)]);
    await page.press('Failed');
    await page.press('Changed');
    const [, data] = account(9)('?limit=100');
    answer({ ok: true, status: 200, headers: new Headers(), json: () => Promise.resolve(data) });
    await page.settle();
    expect(page.rows()).toHaveLength(2);
    expect(page.note()).toBe('');
  });
});

describe('Load more', () => {
  it('brings 100 rows, and no row twice when a new capture has moved them', async () => {
    const rows = Array.from({ length: 250 }, (_, i) => capture(250 - i));
    const page = await captures([account(0, rows), account(0, [capture(251), ...rows]), account(0, [capture(251), ...rows])]);
    await page.press('Load more');
    expect(page.lists().at(-1)).toBe('limit=100&offset=100');
    expect(page.rows()).toHaveLength(199);
    expect(new Set(page.rows()).size).toBe(199);
    await page.press('Load more');
    expect(page.rows()).toHaveLength(250);
    expect(page.button('Load more')).toBeUndefined();
  });

  it('comes back after an error, with the message next to it', async () => {
    const page = await captures([account(250), () => [500, { detail: 'Could not list captures' }], account(250)]);
    await page.press('Load more');
    expect(page.note()).toBe('Could not load the captures. Check your connection and try again.');
    expect(page.rows()).toHaveLength(100);
    await page.press('Load more');
    expect(page.rows()).toHaveLength(200);
    expect(page.note()).toBe('');
  });

  it('comes back when there is no connection', async () => {
    const page = await captures([account(250), () => null, account(250)]);
    await page.press('Load more');
    expect(page.button('Load more')).toBeDefined();
    expect(page.note()).toContain('Check your connection');
  });

  it('waits when the API asks for it, says so and goes on by itself', async () => {
    const page = await captures([account(250), () => [429, {}, { 'Retry-After': '3' }], account(250)]);
    await page.press('Load more');
    expect(page.note()).toBe('That was a lot of requests in one minute. This goes on by itself in less than a minute.');
    expect(page.button('Waiting 3 s...')).toBeDefined();
    expect(page.view.querySelector('#global-error')).toBeNull();
    await page.tick(1000);
    expect(page.button('Waiting 2 s...')).toBeDefined();
    await page.tick(1000);
    await page.tick(1000);
    expect(page.rows()).toHaveLength(200);
    expect(page.note()).toBe('');
    expect(page.button('Load more')).toBeDefined();
  });

  it('does not wait for an hour', async () => {
    const page = await captures([account(250), () => [429, {}, { 'Retry-After': '3600' }]]);
    await page.press('Load more');
    expect(page.note()).toBe('Too many requests. Try again later.');
    expect(page.button('Load more')).toBeDefined();
  });

  it('is there to try again when the first rows did not load', async () => {
    const page = await captures([() => [500, {}], account(3)]);
    expect(page.note()).toContain('Could not load the captures.');
    await page.press('Try again');
    expect(page.rows()).toHaveLength(3);
    expect(page.button('Try again')).toBeUndefined();
  });

  it('stops waiting when another filter is chosen', async () => {
    const page = await captures([account(250), () => [429, {}, { 'Retry-After': '1' }], account(7)]);
    await page.press('Load more');
    await page.press('Failed');
    await page.tick(1000);
    expect(page.rows()).toHaveLength(7);
    expect(page.lists()).toHaveLength(3);
  });
});

describe('Back to the list', () => {
  it('has the same rows, the same place, and the focus on the capture that was open', async () => {
    const page = await captures(account(250));
    await page.press('Load more');
    page.window.scrollY = 4321;
    await page.follow(`#/captures/${id(120)}`);
    await page.back();
    expect(page.rows()).toHaveLength(200);
    expect(page.lists()).toHaveLength(2);
    expect(page.window.scrollY).toBe(4321);
    expect(page.document.activeElement.dataset.captureId).toBe(id(120));
    await page.press('Load more');
    expect(page.lists().at(-1)).toBe('limit=100&offset=200');
  });

  it('has the warnings of a capture that finished meanwhile (phase 0322)', async () => {
    const page = await captures(account(1, [capture(1, { status: 'pending', completedAt: undefined })]));
    page.ui.updateCaptureItem(id(1), { status: 'complete', httpStatus: 403, warnings: [{ code: 'http_error', label: 'HTTP 403', text: 'x' }] });
    const badges = () => page.view.querySelectorAll('.badge').map((b) => b.textContent);
    expect(badges()).toEqual(['Complete', 'HTTP 403']);
    await page.follow(`#/captures/${id(1)}`);
    await page.back();
    expect(badges()).toEqual(['Complete', 'HTTP 403']);
  });

  it('loads the captures anew when the page is opened by a link', async () => {
    const page = await captures(account(250));
    await page.press('Load more');
    await page.follow(`#/captures/${id(120)}`);
    await page.follow('#/captures');
    expect(page.rows()).toHaveLength(100);
    expect(page.lists()).toHaveLength(3);
  });

  it('works for the link on the page of a capture too', async () => {
    const page = await captures(account(250), '#/captures?show=failed');
    await page.press('Load more');
    page.window.scrollY = 99;
    await page.follow(`#/captures/${id(120)}`);
    const link = page.ui.buildBackLink();
    expect(link.href).toBe('#/captures?show=failed');
    link.click();
    await page.follow(link.href);
    expect(page.rows()).toHaveLength(200);
    expect(page.window.scrollY).toBe(99);
  });

  it('does not take the rows of another filter for these', async () => {
    const page = await captures(account(250));
    // After a reload the browser still has the state of the entry, but the rows are gone
    page.history.replaceState({ list: 1 }, '', '#/captures?show=failed');
    await page.show();
    expect(page.lists().at(-1)).toBe('limit=100&offset=0&status=failed');
  });

  it('is prepared by the router before it shows the next page', async () => {
    const script = await htmlDashboard().text();
    expect(script).toMatch(/submit_keepList\(\);\s+route\(\);/);
  });
});

describe('the Sites page', () => {
  const site = (i, over = {}) => ({ host: `site${i}.example`, pages: 1, captures: 2, capturedPages: 1, attention: 0, lastCaptureAt: '2026-12-01T00:00:00.000Z', ...over });
  const openSites = async (sites) => {
    const page = open(account(0), '#/sites', { sites });
    page.ui.renderSites();
    page.ui.mountSites();
    await page.settle();
    return { ...page, hosts: () => page.view.querySelectorAll('.sites-host').map((a) => a.textContent) };
  };

  it('starts with what it is for everybody', async () => {
    const page = await openSites([site(1)]);
    const intro = page.view.querySelector('.sites-intro').textContent;
    expect(intro).toMatch(/^All websites you captured, page by page\./);
    expect(page.byLabel('Find a website')).toBeNull();
  });

  it('has a box to find a website once there are more than ten', async () => {
    const sites = Array.from({ length: 11 }, (_, i) => site(i)).concat(site(50, { host: 'www.bbc.com', pages: 9 }), site(51, { host: 'mine.example', keptCurrent: { dailyCheck: true } }));
    const page = await openSites(sites);
    const box = page.byLabel('Find a website');
    const find = async (text) => { box.value = text; box.dispatch('input'); await page.settle(); return page.hosts(); };
    expect(await find('BBC')).toEqual(['www.bbc.com']);
    expect(await find('https://www.bbc.com/news')).toEqual(['www.bbc.com']);
    expect(await find('mine')).toEqual(['mine.example']);
    expect(await find('nowhere')).toEqual([]);
    expect(page.view.textContent).toContain('No website matches.');
    expect(await find('')).toHaveLength(13);
  });
});
