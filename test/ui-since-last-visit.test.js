// tva
/**
 * Coming back after a break (phase 0318): the line above the captures that says
 * what is new since the last visit, and "Compare with another capture", which
 * lists every capture of the page.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { id, capture, open, captures } from './captures-page.js';

const KEY = 'wrl-last-visit:nadia';
const NOW = '2026-12-25T10:00:00.000Z';
const BEFORE = '2026-12-01T14:05:00.000Z';

/** Answers GET /v1/captures with these totals, by what is asked for. */
const totals = (all, failed, changed) => (path) => {
  const total = path.includes('status=failed') ? failed : path.includes('changed=true') ? changed : all;
  const data = total ? [capture(1)] : [];
  return [200, { data, pagination: { total, offset: 0, limit: 100, hasMore: false } }];
};
const visited = (visit) => new Map([[KEY, JSON.stringify(visit)]]);
const since = (page) => page.view.querySelector('.captures-since');
const counts = (page) => page.lists().filter((q) => q.startsWith('limit=1&'));

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) }); });
afterEach(() => { vi.useRealTimers(); });

describe('the line about the time since the last visit', () => {
  it('counts what is new, failed and changed, each a link to exactly these captures', async () => {
    const page = await captures(totals(528, 71, 12), '#/captures', { tenant: 'nadia', stored: visited({ seen: BEFORE }) });
    expect(since(page).textContent).toMatch(/^Since .*14:05 UTC: 528 new captures, 71 failed, 12 changed\.$/);
    expect(counts(page)).toEqual(['', '&status=failed', '&changed=true'].map((show) => `limit=1${show}&created_after=${BEFORE}`));
    expect(since(page).querySelectorAll('a').map((a) => a.href)).toEqual(['', 'show=failed&', 'show=changed&'].map((show) => `#/captures?${show}from=${encodeURIComponent(BEFORE)}`));
  });

  it('leaves out what did not happen, and is not there without new captures', async () => {
    const one = await captures(totals(1, 0, 0), '#/captures', { tenant: 'nadia', stored: visited({ seen: BEFORE }) });
    expect(since(one).textContent).toMatch(/: 1 new capture\.$/);
    const none = await captures(totals(0, 0, 0), '#/captures', { tenant: 'nadia', stored: visited({ seen: BEFORE }) });
    expect(since(none).hidden).toBe(true);
    expect(counts(none)).toHaveLength(1);
  });

  it('comes only after a break of four hours, and stays during the visit', async () => {
    const stored = new Map();
    const at = async (time) => {
      vi.setSystemTime(new Date(time));
      return since(await captures(totals(3, 0, 0), '#/captures', { tenant: 'nadia', stored }));
    };
    expect((await at('2026-12-25T10:00:00Z')).hidden).toBe(true); // the first visit
    expect((await at('2026-12-25T13:59:00Z')).hidden).toBe(true);
    expect((await at('2026-12-25T18:00:00Z')).textContent).toContain('13:59 UTC');
    expect((await at('2026-12-25T18:05:00Z')).textContent).toContain('13:59 UTC'); // a reload
    expect((await at('2026-12-26T09:00:00Z')).textContent).toContain('18:05 UTC');
  });

  it('shows the captures in place when a number is pressed, from that time on', async () => {
    const page = await captures(totals(528, 71, 12), '#/captures', { tenant: 'nadia', stored: visited({ seen: BEFORE }) });
    page.link('71 failed').click();
    await page.settle();
    expect(page.location.hash).toBe(`#/captures?show=failed&from=${encodeURIComponent(BEFORE)}`);
    expect(page.lists().at(-1)).toBe(`limit=100&offset=0&status=failed&created_after=${BEFORE}`);
    expect(page.button('Failed').getAttribute('aria-pressed')).toBe('true');
    expect(page.byLabel('From').value).toBe('2026-12-01');
    expect(page.count()).toMatch(/^Showing 1 of 71 captures since .*14:05 UTC$/);
    // Another button keeps the time, another day replaces it
    await page.press('Changed');
    expect(page.lists().at(-1)).toContain(`created_after=${BEFORE}`);
    await page.type('From', '2026-12-02');
    expect(page.lists().at(-1)).toContain('created_after=2026-12-02T00:00:00.000Z');
  });

  it('takes a last day that is the day of the visit', async () => {
    const page = await captures(totals(5, 0, 0), `#/captures?from=${encodeURIComponent(BEFORE)}&to=2026-12-01`);
    expect(page.lists()).toEqual([`limit=100&offset=0&created_after=${BEFORE}&created_before=2026-12-02T00:00:00.000Z`]);
  });

  it('opens elsewhere with a key held down', async () => {
    const page = await captures(totals(528, 71, 12), '#/captures', { tenant: 'nadia', stored: visited({ seen: BEFORE }) });
    const preventDefault = vi.fn();
    page.link('71 failed').dispatch('click', { metaKey: true, preventDefault });
    await page.settle();
    expect(page.location.hash).toBe('#/captures');
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it('is there again after Back without asking again', async () => {
    const page = await captures(totals(528, 71, 12), '#/captures', { tenant: 'nadia', stored: visited({ seen: BEFORE }) });
    await page.follow('#/captures/' + id(1));
    await page.back();
    expect(since(page).textContent).toContain('528 new captures');
    expect(counts(page)).toHaveLength(3);
  });

  it('has new numbers when the captures are opened again', async () => {
    let total = 5;
    const page = await captures((path) => totals(total, 0, 0)(path), '#/captures', { tenant: 'nadia', stored: visited({ seen: BEFORE }) });
    total = 8;
    await page.follow('#/captures');
    expect(since(page).textContent).toMatch(/: 8 new captures\.$/);
  });

  it('belongs to one account and needs the storage of the browser', async () => {
    const other = await captures(totals(3, 0, 0), '#/captures', { tenant: 'someone', stored: visited({ seen: BEFORE }) });
    expect(since(other).hidden).toBe(true);
    const blocked = await captures(totals(3, 0, 0), '#/captures', { tenant: 'nadia' });
    expect(since(blocked).hidden).toBe(true);
    expect(blocked.rows()).toHaveLength(1);
  });

  it('is not above the captures of one schedule', async () => {
    const page = await captures(totals(3, 0, 0), '#/captures?schedule=sch_' + 'd'.repeat(32), { tenant: 'nadia', stored: visited({ seen: BEFORE }) });
    expect(since(page).hidden).toBe(true);
  });

  it('leaves the list alone when the numbers do not come', async () => {
    const page = await captures((path) => (path.includes('limit=1&') ? [429, {}, { 'Retry-After': '30' }] : totals(3, 0, 0)(path)), '#/captures', { tenant: 'nadia', stored: visited({ seen: BEFORE }) });
    expect(since(page).hidden).toBe(true);
    expect(page.rows()).toHaveLength(1);
  });
});

const PAGE = 'https://example.com/a_b?q=100%25';
const day = (n) => new Date(Date.parse('2026-11-01T00:00:00Z') + n * 3600000).toISOString();

/** The history of a page with `count` captures, newest first, two in each version. */
const history = (count, over = {}) => {
  const all = Array.from({ length: count }, (_, i) => ({ id: id(count - i), createdAt: day(count - i), completedAt: day(count - i), scheduleId: null }));
  const versions = [];
  for (let i = 0; i < all.length; i += 2) versions.push({ number: 0, captures: all.slice(i, i + 2) });
  return [200, { url: PAGE, captures: count, versions, attempts: [], truncated: false, ...over }];
};

async function picker(answers, current = 40) {
  const asked = [];
  const queue = [...answers];
  const page = open(() => [500, {}], '#/captures/' + id(current), { history: (path) => { asked.push(path); return queue.length > 1 ? queue.shift() : queue[0]; } });
  page.view.appendChild(page.ui.buildCompareSection(id(current), { url: PAGE, createdAt: day(current), completedAt: day(current) }));
  await page.press('Compare with another capture\u2026');
  return Object.assign(page, {
    asked,
    status: () => page.view.querySelector('.compare-picker-status').textContent,
    items: () => page.view.querySelectorAll('.compare-picker-item'),
  });
}

describe('Compare with another capture', () => {
  it('reaches every capture of the page, also with % and _ in its address', async () => {
    const page = await picker([history(312)]);
    expect(page.asked).toEqual([`/v1/sites/example.com/history?url=${encodeURIComponent(PAGE)}`]);
    expect(page.items()).toHaveLength(100);
    expect(page.status()).toBe('Showing 100 of 312 captures of this page');
    await page.press('Load more');
    await page.press('Load more');
    await page.press('Load more');
    expect(page.items()).toHaveLength(312);
    expect(page.status()).toBe('Showing 312 of 312 captures of this page');
    expect(page.button('Load more')).toBeUndefined();
    expect(page.asked).toHaveLength(1);
  });

  it('puts the older capture first and does not link the one on the page', async () => {
    const page = await picker([history(55)]);
    const items = page.items();
    expect(items[0].href).toBe(`#/diff/${id(40)}/${id(55)}`);
    expect(items[54].href).toBe(`#/diff/${id(1)}/${id(40)}`);
    expect(items[15].tagName).toBe('SPAN');
    expect(items[15].textContent).toContain('(current)');
  });

  it('puts the focus on the first new row', async () => {
    const page = await picker([history(150)]);
    await page.press('Load more');
    expect(page.document.activeElement).toBe(page.items()[100]);
  });

  it('leaves out a capture that is held back', async () => {
    const [status, body] = history(3);
    body.versions[0].captures[0].quarantined = true;
    const page = await picker([[status, body]], 1);
    expect(page.status()).toBe('Showing 2 of 2 captures of this page');
  });

  it('says so when there is no other capture, or when older ones are not listed', async () => {
    expect((await picker([history(1)], 1)).status()).toBe('This is the only capture of this page.');
    expect((await picker([history(5, { truncated: true })])).status()).toBe('Showing 5 of the newest 5 captures of this page');
  });

  it('can be tried again after an error', async () => {
    const page = await picker([[500, {}], history(3)], 1);
    expect(page.status()).toBe('Could not load the captures. Check your connection and try again.');
    await page.press('Try again');
    expect(page.items()).toHaveLength(3);
  });
});
