// tva
/**
 * Many captures at once in the dashboard (phase 0324): captures from the list, a
 * site or a crawl into a case, and on a case: capture all again, watch the pages,
 * and the list. The views run on a small DOM (test/mini-dom.js).
 */

import { describe, it, expect } from 'vitest';
import { htmlDashboard } from '../src/ui/ui-shell.js';
import { AUTH_JS } from '../src/ui/ui-auth.js';
import { QUALIFIED_JS } from '../src/ui/ui-qualified.js';
import { CHANGES_JS } from '../src/ui/ui-changes.js';
import { SCHEDULES_JS } from '../src/ui/ui-schedules.js';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { CASES_JS } from '../src/ui/ui-cases.js';
import { MANY_JS } from '../src/ui/ui-many.js';
import { POLL_JS } from '../src/ui/ui-poll.js';
import { SETTINGS_JS } from '../src/ui/ui-settings.js';
import { SUBMIT_VIEW_JS } from '../src/ui/ui-submit.js';
import { CRAWLS_JS } from '../src/ui/ui-crawls.js';
import { miniDocument } from './mini-dom.js';

const CASE = 'case_' + 'a'.repeat(32);
const NEW_CASE = 'case_' + 'b'.repeat(32);
const CRAWL = 'crl_' + 'c'.repeat(32);
const cap = (n) => 'cap_' + String(n).padStart(32, '0');
const item = (itemNo, over = {}) => ({
  itemNo, note: '', id: cap(itemNo), status: 'complete', url: `https://example.org/${itemNo}`,
  createdAt: '2026-12-24T09:01:00.000Z', completedAt: '2026-12-24T10:01:00.000Z', warnings: [], ...over,
});
const caseOf = (captures = [], over = {}) => ({
  id: CASE, name: 'Northwind Ltd', description: '', counts: { captures: captures.length, complete: captures.length, pending: 0, failed: 0, quarantined: 0 },
  share: null, schedules: [], crawls: [], export: { bytes: 0, parts: [] }, captures, ...over,
});
const estimate = (captures, over = {}) => ({ captures, atMost: false, minutes: 4, hasPaymentMethod: false, free: { leftThisMonth: 180 }, cost: { amount: 0, qualifiedTimestamps: 0 }, ...over });

const SOURCE = [AUTH_JS, QUALIFIED_JS, CHANGES_JS, SCHEDULES_JS, SITES_JS, SETTINGS_JS, CASES_JS, MANY_JS, POLL_JS, SUBMIT_VIEW_JS, CRAWLS_JS].join('\n');
const EXPOSED = [...MANY_JS.matchAll(/^function ([\w$]+)/gm)].map((m) => m[1])
  .concat('renderCase', 'mountCase', 'renderCaptures', 'mountCaptures', 'renderSchedules', 'mountSchedules', 'renderCrawls', 'scheduleUpdateBody');

/** The views with an API that answers from `answers`, as in ui-cases.test.js. */
function open(answers = {}, hash = '#/captures') {
  const document = miniDocument();
  const sent = [];
  const saved = [];
  const copied = [];
  class FileURL extends URL {
    static createObjectURL(content) { saved.push([undefined, content]); return `blob:${saved.length}`; }
    static revokeObjectURL() {}
  }
  const append = document.body.appendChild.bind(document.body);
  document.body.appendChild = (el) => { if (el.download) saved.at(-1)[0] = el.download; return append(el); };
  const location = { hash };
  const request = (path, options = {}) => {
    const method = options.method ?? 'GET';
    const body = options.body ? JSON.parse(options.body) : undefined;
    sent.push([method, path, ...(body === undefined ? [] : [body])]);
    let answer = answers[`${method} ${path.split('?')[0]}`];
    if (Array.isArray(answer) && Array.isArray(answer[0])) answer = answer.length > 1 ? answer.shift() : answer[0];
    if (!answer) return Promise.reject(new TypeError('Failed to fetch'));
    const [status, data] = answer;
    return Promise.resolve({ ok: status < 400, status, headers: new Headers(), json: () => Promise.resolve(data) });
  };
  // eslint-disable-next-line no-new-func
  const ui = new Function('document', 'location', 'window', 'request', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'URL', 'navigator', `${SOURCE}
    apiFetch = request;
    _authMethod = 'session';
    return { ${EXPOSED.join(', ')} };`)(
    document, location, { addEventListener() {}, scrollTo() {}, history: { state: null, replaceState() {}, pushState() {} } }, request,
    () => 1, () => 0, () => {}, () => {}, FileURL, { clipboard: { writeText: (text) => { copied.push(text); return Promise.resolve(); } } },
  );
  const view = document.getElementById('view');
  return {
    ui, document, view, sent, saved, copied, location, answers,
    text: () => view.textContent,
    byId: (id) => document.getElementById(id),
    button: (label) => view.querySelectorAll('button').find((b) => b.textContent === label),
    posts: () => sent.filter(([method]) => method !== 'GET'),
    settle: async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); },
  };
}

async function openCase(record, more = {}) {
  const page = open({ [`GET /v1/cases/${CASE}`]: [200, record], ...more }, `#/cases/${CASE}`);
  page.ui.renderCase(CASE);
  page.ui.mountCase(CASE);
  await page.settle();
  return page;
}

async function openList(rows, more = {}) {
  const page = open({
    'GET /v1/captures': [200, { data: rows, pagination: { total: rows.length, hasMore: false } }],
    'GET /v1/cases': [200, { data: [{ id: CASE, name: 'Northwind Ltd' }] }], ...more,
  });
  page.ui.renderCaptures();
  page.ui.mountCaptures();
  await page.settle();
  page.boxes = () => page.view.querySelectorAll('.capture-tick__box');
  page.tick = async (n) => { const box = page.boxes()[n]; box.checked = !box.checked; box.dispatch('change'); await page.settle(); };
  return page;
}
const added = (n, over = {}) => [200, { added: n, alreadyInCase: 0, notFound: [], counts: {}, ...over }];

describe('the source', () => {
  it('has no innerHTML, and no name another view has too', async () => {
    expect(MANY_JS).not.toContain('innerHTML');
    const script = (await htmlDashboard().text()).match(/<script>([\s\S]*)<\/script>/)[1];
    // eslint-disable-next-line no-new-func
    expect(() => new Function(script)).not.toThrow();
    const names = [...script.matchAll(/^(?:function|var) ([\w$]+)/gm)].map((m) => m[1]);
    for (const [, name] of MANY_JS.matchAll(/^(?:function|var) ([\w$]+)/gm)) expect(names.filter((n) => n === name)).toEqual([name]);
  });
});

describe('the tick boxes of the captures list', () => {
  const rows = [1, 2, 3].map((n) => item(n));

  it('put the ticked captures into a case', async () => {
    const page = await openList(rows, { [`POST /v1/cases/${CASE}/captures`]: added(2) });
    expect(page.boxes().map((b) => b.getAttribute('aria-label'))[0]).toBe('Tick https://example.org/1 to add it to a case');
    await page.tick(0);
    await page.tick(2);
    expect(page.text()).toContain('2 ticked');
    page.button('Add 2 captures').click();
    await page.settle();
    expect(page.posts()).toEqual([['POST', `/v1/cases/${CASE}/captures`, { captureIds: [cap(1), cap(3)] }]]);
    expect(page.text()).toContain('2 captures added. Open the case');
    expect(page.boxes().map((b) => b.checked)).toEqual([false, false, false]);
  });

  it('can all be ticked at once, and cleared', async () => {
    const page = await openList(rows);
    page.button('Tick all 3 shown').click();
    expect(page.boxes().every((b) => b.checked)).toBe(true);
    expect(page.text()).toContain('3 ticked');
    page.button('Clear').click();
    expect(page.boxes().some((b) => b.checked)).toBe(false);
  });

  it('keep the ticks from another filter when all shown are ticked', async () => {
    const page = await openList(rows, { [`POST /v1/cases/${CASE}/captures`]: added(3) });
    await page.tick(2);
    page.answers['GET /v1/captures'] = [200, { data: rows.slice(0, 2), pagination: { total: 2, hasMore: false } }];
    page.button('Captured').click();
    await page.settle();
    page.button('Tick all 2 shown').click();
    expect(page.text()).toContain('3 ticked');
  });

  it('make a new case first when the user wants one, and only one after an error', async () => {
    const page = await openList(rows, {
      'POST /v1/cases': [201, { id: NEW_CASE }],
      'GET /v1/cases': [[200, { data: [] }], [200, { data: [] }], [200, { data: [{ id: NEW_CASE, name: 'Tender' }] }]],
      [`POST /v1/cases/${NEW_CASE}/captures`]: [[409, { detail: 'Too many.' }], added(1)],
    });
    await page.tick(1);
    page.button('Add 1 capture').click();
    await page.settle();
    expect(page.text()).toContain('Enter a name for the new case.');
    expect(page.posts()).toEqual([]);
    page.byId('many-list-name').value = 'Tender';
    page.button('Add 1 capture').click();
    await page.settle();
    expect(page.text()).toContain('Too many.');
    page.button('Add 1 capture').click();
    await page.settle();
    expect(page.posts().map(([, path]) => path)).toEqual(['/v1/cases', `/v1/cases/${NEW_CASE}/captures`, `/v1/cases/${NEW_CASE}/captures`]);
    expect(page.text()).toContain('1 capture added.');
  });

  it('are refused above 500 before anything is sent', async () => {
    const page = open();
    expect(() => page.ui.many_ids(Array.from({ length: 501 }, (_, n) => cap(n)), 'You ticked')).toThrow('You ticked 501 captures, and a case holds 500. Tick up to 500 under Captures.');
  });
});

describe('Add all captures to a case', () => {
  const press = async (page, control) => {
    page.view.appendChild(control.button);
    page.view.appendChild(control.panel);
    control.button.click();
    await page.settle();
    return () => { page.button('Add them').click(); return page.settle(); };
  };
  const cases = { 'GET /v1/cases': [200, { data: [{ id: CASE, name: 'Northwind Ltd' }] }] };

  it('of a site sends its host, with a day when there is one', async () => {
    const page = open({ ...cases, [`POST /v1/cases/${CASE}/captures`]: added(12, { alreadyInCase: 1 }) });
    const add = await press(page, page.ui.many_siteButton('example.org'));
    await add();
    expect(page.text()).toContain('12 captures added. 1 capture was in the case already.');
    page.byId('many-site-since').value = '2026-12-01';
    await add();
    expect(page.posts().map(([, , body]) => body)).toEqual([{ host: 'example.org' }, { host: 'example.org', createdAfter: '2026-12-01T00:00:00.000Z' }]);
  });

  it('of a crawl sends the captures of its pages', async () => {
    const page = open({ ...cases, [`POST /v1/cases/${CASE}/captures`]: added(2) });
    const pages = [{ captureId: cap(1), state: 'captured' }, { captureId: null, state: 'left_out' }, { captureId: cap(2), state: 'failed' }];
    const add = await press(page, page.ui.many_crawlButton(() => Promise.resolve(pages)));
    await add();
    expect(page.posts()).toEqual([['POST', `/v1/cases/${CASE}/captures`, { captureIds: [cap(1), cap(2)] }]]);
  });
});

describe('Capture all again', () => {
  const twice = [item(1), item(2), item(3, { url: 'https://example.org/1' })];

  it('names the cost, then captures each address once into the same case', async () => {
    const page = await openCase(caseOf(twice), {
      'POST /v1/crawls/estimate': [200, estimate(2)], 'POST /v1/crawls': [202, { id: CRAWL }],
    });
    page.button('Capture all again').click();
    expect(page.button('Capture 2 pages').getAttribute('aria-disabled')).toBe('true');
    page.button('Capture 2 pages').click(); // too early
    await page.settle();
    expect(page.text()).toContain('You have 180 free captures left this month.');
    page.button('Capture 2 pages').click();
    await page.settle();
    const body = { scope: 'list', urls: ['https://example.org/1', 'https://example.org/2'], caseId: CASE };
    expect(page.posts()).toEqual([['POST', '/v1/crawls/estimate', body], ['POST', '/v1/crawls', { name: 'Northwind Ltd', ...body }]]);
    expect(page.byId('case-panel').hidden).toBe(true);
  });

  it('has the price on the button', async () => {
    const page = await openCase(caseOf(twice), {
      'POST /v1/crawls/estimate': [200, estimate(2, { hasPaymentMethod: true, free: { leftThisMonth: 0 }, cost: { amount: 0.1, qualifiedTimestamps: 0 } })],
    });
    page.button('Capture all again').click();
    await page.settle();
    expect(page.button('Capture 2 pages, \u20ac0.10')).toBeTruthy();
  });

  it('says so when the new captures do not fit', async () => {
    const page = await openCase(caseOf(twice, { counts: { captures: 499, complete: 499, pending: 0, failed: 0, quarantined: 0 } }));
    page.button('Capture all again').click();
    expect(page.text()).toContain('This case has 2 pages and room for 1 more capture (500 at most).');
    expect(page.posts()).toEqual([]);
  });

  it('marks the later captures of an address, with a way to the first', async () => {
    const page = await openCase(caseOf(twice));
    const row = page.view.querySelectorAll('.cases-item')[0]; // the newest is on top
    expect(row.textContent).toContain('2nd capture of item 1');
    expect(page.text().match(/capture of item/g)).toHaveLength(1);
    page.button('item 1').click();
    expect(page.document.activeElement.href).toBe(`#/captures/${cap(1)}`);
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111, 112].map(page.ui.many_ordinal))
      .toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th', '112th']);
  });
});

describe('Watch these pages', () => {
  it('opens the schedule form with the pages and the case, and sends both', async () => {
    const page = await openCase(caseOf([item(1), item(2)], { name: 'M\u00fcller & S\u00f6hne' }), {
      'GET /v1/schedules': [200, { data: [], limit: null }], 'GET /v1/cases': [200, { data: [{ id: CASE, name: 'M\u00fcller & S\u00f6hne' }] }],
      'POST /v1/schedules/estimate': [200, { captures: 60, nextRuns: [], cost: { amount: 0 }, free: {}, notes: [] }], 'POST /v1/schedules': [201, { id: 'sch_1', cron: '0 0 * * *', url: 'https://example.org/1', caseId: CASE }],
    });
    page.button('Watch these pages').click();
    expect(page.location.hash).toBe('#/schedules');
    page.ui.renderSchedules();
    page.ui.mountSchedules();
    await page.settle();
    expect(page.byId('schedule-url').value).toBe('https://example.org/1\nhttps://example.org/2');
    expect(page.byId('schedule-name').value).toBe('Muller Sohne');
    expect(page.byId('schedule-case').value).toBe(CASE);
  });

  it('is said on the case, also when it is paused or the case is full', async () => {
    const schedules = [{ id: 'sch_1', name: 'Watch', cron: '0 0 * * *', paused: false }];
    const crawls = [{ id: CRAWL, name: 'Northwind Ltd', pagesLeft: 1 }];
    expect((await openCase(caseOf([item(1)], { schedules, crawls }))).text()).toContain('1 page is still to be captured into this case. See the crawl' +
      'The schedule \u201cWatch\u201d adds a page to this case when its text has changed. Open schedules');
    expect((await openCase(caseOf([item(1)], { schedules: [{ ...schedules[0], paused: true }] }))).text()).toContain('for this case is paused.');
    const counts = { captures: 500, complete: 500, pending: 0, failed: 0, quarantined: 0 };
    expect((await openCase(caseOf([item(1)], { schedules, counts }))).text()).toContain('adds nothing more: this case is full (500 captures).');
  });

  it('can be changed on the schedule', () => {
    const { ui } = open();
    const values = { url: 'https://example.org/1' };
    const schedule = { url: 'https://example.org/1', caseId: CASE };
    expect(ui.scheduleUpdateBody(schedule, { ...values, caseId: CASE })).toEqual({});
    expect(ui.scheduleUpdateBody(schedule, { ...values, caseId: null })).toEqual({ caseId: null });
    expect(ui.scheduleUpdateBody({ url: values.url }, { ...values, caseId: null })).toEqual({});
  });
});

describe('Download list', () => {
  const items = [
    item(1, {
      title: '=HYPERLINK("x")', finalUrl: 'https://example.org/one', httpStatus: 403, warnings: [{ label: 'HTTP 403' }, { label: 'Page covered' }],
      capturedFrom: 'DFW, US (Cloudflare data center)', verifyUrl: 'https://api.example/v1/verify/1', note: 'First line\nsecond, line',
    }),
    item(2, { status: 'failed', error: 'Timed out', completedAt: undefined, title: '\u041b\u0435\u0434\u043e\u043a\u043e\u043b' }),
  ];

  it('is a CSV with a row per capture, that Excel reads and runs nothing of', async () => {
    const page = await openCase(caseOf(items));
    page.button('Download list').click();
    page.button('Download CSV').click();
    expect(page.saved[0][0]).toBe('wrl-case-Northwind-Ltd.csv');
    expect(page.ui.many_csv(items, false)).toBe([
      '\ufeffitem,title,url,final_url,http_status,warnings,captured_at,captured_from,verify_url',
      '1,"\'=HYPERLINK(""x"")",https://example.org/1,https://example.org/one,403,HTTP 403; Page covered,2026-12-24T10:01:00.000Z,"DFW, US (Cloudflare data center)",https://api.example/v1/verify/1',
      '2,\u041b\u0435\u0434\u043e\u043a\u043e\u043b,https://example.org/2,,,Failed: Timed out,,,',
      '',
    ].join('\r\n'));
  });

  it('has the notes only when the user wants them, and copies as cells', async () => {
    const page = await openCase(caseOf(items));
    page.button('Download list').click();
    page.button('Copy list').click();
    await page.settle();
    expect(page.copied[0]).not.toContain('First line');
    page.byId('case-list-notes').checked = true;
    page.button('Copy list').click();
    await page.settle();
    const rows = page.copied[1].split('\n').map((row) => row.split('\t'));
    expect(rows.map((row) => row.length)).toEqual([10, 10, 10]);
    expect(rows[1].at(-1)).toBe('First line second, line');
    expect(page.text()).toContain('Copied. Paste it into a spreadsheet.');
  });
});
