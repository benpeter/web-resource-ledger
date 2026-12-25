// tva
/**
 * The dashboard by ear and by keyboard (phase 0347): what a live region says,
 * where the focus goes, and what headings, buttons and lines are called. Runs
 * the whole script of the dashboard with a small DOM, a clock of its own and an
 * API that answers from a table.
 */
import { describe, it, expect } from 'vitest';
import { htmlDashboard } from '../src/ui/ui-shell.js';
import { miniDocument } from './mini-dom.js';

const CAP = 'cap_' + 'a'.repeat(32);
const CASE = 'case_' + 'c'.repeat(32);
const URL_A = 'https://example.org/a-page';
const NAME_A = `Capture of ${URL_A}`;
const MADE = '2026-12-25T09:00:00.000Z';
const RECORD = { id: CAP, status: 'complete', url: URL_A, createdAt: MADE, completedAt: MADE, artifacts: {} };
const counts = (n = 0) => ({ captures: n, complete: n, pending: 0, failed: 0, quarantined: 0, fileRecords: 0 });
const caseOf = (over = {}) => ({ id: CASE, name: 'Northwind', description: '', createdAt: MADE, updatedAt: MADE, share: null, counts: counts(), captures: [], records: [], ...over });

const script = (await htmlDashboard().text()).match(/<script>([\s\S]*)<\/script>/)[1].trim();
const BOOT = /bootApp\(\);\s*\}\(\)\);$/;

/** The dashboard at an address. answers: 'METHOD /path' to [status, body], or a list of them, one per request. */
async function open(hash, answers = {}) {
  const document = miniDocument();
  const location = { hash, search: '', pathname: '/ui', replace(to) { this.hash = to; } };
  const sent = [];
  let now = Date.parse(MADE);
  let timers = [];
  const heard = [];
  const texts = new Map();

  // What a screen reader is told: a live region that is in the page already gets another text
  const listen = () => {
    for (const el of document.querySelectorAll('[role="status"],[aria-live]')) {
      const text = el.textContent;
      if (texts.has(el) && texts.get(el) !== text && text) heard.push(text);
      texts.set(el, text);
    }
  };
  const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); listen(); };
  const later = (every) => (fn, ms = 0) => { const timer = { at: now + ms, fn, every: every ? ms : 0 }; timers.push(timer); return timer; };
  const stop = (timer) => { timers = timers.filter((t) => t !== timer); };
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } }

  const request = (path, options = {}) => {
    const method = options.method ?? 'GET';
    const body = options.body ? JSON.parse(options.body) : undefined;
    sent.push([method, path, ...(body === undefined ? [] : [body])]);
    let answer = answers[`${method} ${path.split('?')[0]}`] ?? [404, {}];
    if (Array.isArray(answer[0])) answer = answer.length > 1 ? answer.shift() : answer[0];
    const [status, data] = answer;
    return Promise.resolve({ ok: status < 400, status, headers: new Headers(), json: () => Promise.resolve(data), blob: () => Promise.resolve(data) });
  };
  const Option = function (text, value) { const el = document.createElement('option'); el.textContent = text; el.value = value; return el; };

  expect(script).toMatch(BOOT);
  // eslint-disable-next-line no-new-func
  const ui = new Function('document', 'location', 'window', 'request', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'Date', 'Option',
    `return ${script.replace(BOOT, `
      apiFetch = request;
      _authMethod = 'session';
      _wrlUser = { tenantId: 'me', githubLogin: 'me', createdAt: '${MADE}' };
      return { route: route, buildHtmlDiffSection: buildHtmlDiffSection };
    }());`)}`)(document, location, { addEventListener() {}, removeEventListener() {}, history: { replaceState() {} } }, request, later(false), later(true), stop, stop, Clock, Option);
  ui.route();
  await settle();
  const view = document.getElementById('view');
  const all = (tag) => view.querySelectorAll(tag);
  return {
    ui, document, view, sent, heard, location, settle,
    text: () => view.textContent,
    h1: () => all('h1').map((el) => el.textContent),
    button: (label, n = 0) => all('button').filter((b) => b.textContent === label && b.isVisible)[n],
    link: (label) => all('a').find((a) => a.textContent === label),
    focused: () => document.activeElement,
    async press(button) { button.focus(); button.click(); await settle(); },
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        now = next.at;
        if (next.every) next.at += next.every; else stop(next);
        next.fn();
        await settle();
      }
      now = end;
    },
  };
}

const running = (end) => ({
  [`GET /v1/captures/${CAP}`]: [[404, {}], [200, RECORD]],
  [`GET /v1/captures/${CAP}/status`]: [[200, { id: CAP, status: 'pending', url: URL_A, createdAt: MADE }], [200, { id: CAP, status: 'pending' }], [200, { id: CAP, ...end }]],
  'GET /v1/cases': [200, { data: [] }],
});

describe('the page of a capture', () => {
  it('says once that the capture runs and once that it is complete, and counts the seconds without a word', async () => {
    const page = await open(`#/captures/${CAP}`, running({ status: 'complete' }));
    await page.advance(4000);
    expect(page.text()).toContain('Capturing... 4s');
    expect(page.heard).toEqual(['Capturing.']);
    await page.advance(4000);
    expect(page.text()).toContain('Status: Complete');
    expect(page.heard).toEqual(['Capturing.', 'Capture complete.']);
  });

  it('says that a capture failed', async () => {
    const page = await open(`#/captures/${CAP}`, running({ status: 'failed', error: 'Navigation failed' }));
    await page.advance(8000);
    expect(page.text()).toContain('Status: Failed');
    expect(page.heard).toEqual(['Capturing.', 'Capture failed.']);
  });

  it('is called like the captured page while it runs, when it is complete and when it failed', async () => {
    for (const [end, status] of [['complete', 'Complete'], ['failed', 'Failed']]) {
      const page = await open(`#/captures/${CAP}`, running({ status: end }));
      for (const shown of ['Pending', status]) {
        expect(page.text()).toContain(`Status: ${shown}`);
        expect(page.h1()).toEqual([NAME_A]);
        expect(page.document.title).toBe(`${NAME_A} - Web Resource Ledger`);
        expect(page.focused().tagName).toBe('H1');
        await page.advance(8000);
      }
    }
  });
});

describe('the page of a capture with a title', () => {
  it('is called like that title, in quotation marks because these are words of the page', async () => {
    const page = await open(`#/captures/${CAP}`, { [`GET /v1/captures/${CAP}`]: [200, { ...RECORD, render: { title: 'Prices & <b>offers</b>' } }] });
    expect(page.h1()).toEqual(['Capture of \u201cPrices & <b>offers</b>\u201d']);
    expect(page.document.title).toBe('Capture of \u201cPrices & <b>offers</b>\u201d - Web Resource Ledger');
    expect(page.link(URL_A).href).toBe(URL_A);
  });
});

describe('the HTML comparison', () => {
  it('has words for the lines that were added and removed', async () => {
    const { ui } = await open('#/cases');
    const line = (type, content) => ({ type, content, baseLineNo: 1, targetLineNo: 1 });
    const section = ui.buildHtmlDiffSection([{ lines: [line('context', '<p>'), line('remove', 'old'), line('add', 'new')] }], false);
    const spoken = (row) => row.children.filter((el) => el.getAttribute('aria-hidden') !== 'true').map((el) => el.textContent).join('');
    expect(section.querySelectorAll('.diff-line').map(spoken)).toEqual(['<p>', 'removed: old', 'added: new']);
  });
});

describe('API keys', () => {
  const key = (name) => ({ name, keyHash: `hash-${name}`, createdAt: MADE, scopes: ['read'] });
  const show = (answer) => open('#/settings', {
    'GET /v1/account/keys': [200, { data: [key('primary'), key('ci')], limit: 5 }],
    'DELETE /v1/account/keys/hash-primary': answer,
  });

  it('are named on the buttons that revoke them', async () => {
    const page = await show([204, null]);
    expect(page.view.querySelectorAll('.settings-revoke-btn').map((b) => b.getAttribute('aria-label'))).toEqual(['Revoke primary', 'Revoke ci']);
  });

  it('leave the focus on their heading when one is revoked, and on the button when that failed', async () => {
    const page = await show([204, null]);
    await page.press(page.button('Revoke'));
    await page.press(page.button('Confirm'));
    expect(page.text()).not.toContain('primary');
    expect(page.focused().textContent).toBe('API Keys');

    const failing = await show([500, {}]);
    await failing.press(failing.button('Revoke'));
    await failing.press(failing.button('Confirm'));
    expect(failing.focused()).toBe(failing.button('Confirm'));
  });
});

describe('schedules', () => {
  const schedule = (n) => ({ id: `sch_${n}`, url: `https://example.org/${n}`, urlCount: 1, name: `Schedule ${n}`, cron: '0 0 * * *', nextRunAt: MADE, createdAt: MADE });
  const show = (more) => open('#/schedules', { 'GET /v1/schedules': [200, { data: [schedule(1), schedule(2)] }], ...more });

  it('leave the focus on their list when one is deleted, and on the button when that failed', async () => {
    const page = await show({ 'DELETE /v1/schedules/sch_1': [204, null] });
    await page.press(page.button('Delete'));
    await page.press(page.button('Delete'));
    expect(page.view.querySelectorAll('.schedule-delete-btn')).toHaveLength(1);
    expect(page.focused().getAttribute('aria-label')).toBe('Schedules list');

    const failing = await show({ 'DELETE /v1/schedules/sch_1': [500, {}] });
    await failing.press(failing.button('Delete'));
    const confirm = failing.button('Delete');
    await failing.press(confirm);
    expect(failing.focused()).toBe(confirm);
  });

  it('keep the focus on the button that creates one, whether that worked or not', async () => {
    const estimate = { captures: 30, capturesPerRun: 1, runs: 30, nextRuns: [MADE], cost: { amount: 0 }, free: { leftThisMonth: 200, perMonth: 200 }, hasPaymentMethod: false };
    for (const answer of [[201, schedule(3)], [400, { detail: 'No' }]]) {
      const page = await show({ 'POST /v1/schedules': answer, 'POST /v1/schedules/estimate': [200, estimate] });
      page.document.getElementById('schedule-name').value = 'Schedule 3';
      const form = page.view.querySelector('form');
      form._urlInput.value = 'https://example.org/3';
      const create = page.document.getElementById('schedule-create-btn');
      create.focus();
      form.dispatch('submit');
      await page.settle();
      expect(page.sent.map(([method, path]) => `${method} ${path}`)).toContain('POST /v1/schedules');
      expect(create.disabled).toBe(false);
      expect(page.focused()).toBe(create);
    }
  });
});

describe('the focus in a case', () => {
  const captured = { itemNo: 1, id: CAP, url: URL_A, status: 'complete', note: '', warnings: [], addedAt: MADE, createdAt: MADE, completedAt: MADE };

  it('stays on "Make report", whether there is one or not', async () => {
    for (const answer of [[409, { detail: 'No' }], [500, null]]) {
      const page = await open(`#/cases/${CASE}`, {
        [`GET /v1/cases/${CASE}`]: [200, caseOf({ counts: counts(1), captures: [captured] })], [`POST /v1/cases/${CASE}/report`]: answer,
      });
      await page.press(page.button('Make report'));
      const make = page.button('Make report', 1);
      await page.press(make);
      expect(make.disabled).toBe(false);
      expect(page.focused()).toBe(make);
    }
  });

  it('goes to the case a capture was added to when there is no other case, and stays on the button when that failed', async () => {
    const answers = (answer) => ({
      [`GET /v1/captures/${CAP}`]: [200, RECORD],
      'GET /v1/cases': [[200, { data: [] }], [200, { data: [caseOf()] }]],
      [`POST /v1/cases/${CASE}/captures`]: answer,
      [`GET /v1/cases/${CASE}`]: [200, caseOf({ captures: [captured] })],
    });
    const page = await open(`#/captures/${CAP}`, answers([200, { added: 1, alreadyInCase: 0, notFound: [], counts: counts(1) }]));
    await page.press(page.button('Add'));
    expect(page.text()).toContain('Added to \u201cNorthwind\u201d as item 1.');
    expect(page.focused()).toBe(page.link('Northwind'));

    const failing = await open(`#/captures/${CAP}`, answers([500, null]));
    await failing.press(failing.button('Add'));
    expect(failing.text()).toContain('The capture was not added. Try again.');
    expect(failing.focused()).toBe(failing.button('Add'));
  });
});

describe('"Capture all"', () => {
  it('gives the focus to "Stop" while it runs, and gets it back', async () => {
    const page = await open('#/captures', { 'POST /v1/captures/batch': [207, { items: [{ status: 202, id: CAP, url: URL_A }] }] });
    page.document.getElementById('bulk-urls').value = URL_A;
    const start = page.button('Capture all');
    start.focus();
    start.click();
    expect(page.focused()).toBe(page.button('Stop'));
    await page.settle();
    expect(page.text()).toContain('Done: 1 of 1 submitted.');
    expect(page.focused()).toBe(start);
  });
});

describe('a new case from the page of a capture', () => {
  const RECENT = 'Add my capture from the last 24 hours';
  const show = (more = {}) => open(`#/cases/new?capture=${CAP}`, {
    [`GET /v1/captures/${CAP}`]: [200, RECORD],
    'GET /v1/captures': [200, { data: [RECORD], pagination: { total: 1 } }],
    'POST /v1/cases': [201, caseOf()],
    [`POST /v1/cases/${CASE}/captures`]: [200, { added: 1, alreadyInCase: 0, notFound: [], counts: counts(1) }],
    ...more,
  });
  const save = async (page) => {
    page.document.getElementById('case-name').value = 'Northwind';
    page.view.querySelector('form').dispatch('submit');
    await page.settle();
  };

  it('is offered there with the capture', async () => {
    const page = await open(`#/captures/${CAP}`, { [`GET /v1/captures/${CAP}`]: [200, RECORD], 'GET /v1/cases': [200, { data: [] }] });
    expect(page.link('New case').href).toBe(`#/cases/new?capture=${CAP}`);
  });

  it('says that the capture goes into it, and takes it along', async () => {
    const page = await show();
    await page.advance(100);
    const says = `The capture of ${URL_A} goes into this case.`;
    expect(page.text()).toContain(says);
    expect(page.heard).toEqual([says]);
    // The only capture of the day is the one that goes in anyway
    expect(page.text()).not.toContain(RECENT);
    await save(page);
    expect(page.sent.filter(([method]) => method === 'POST')).toEqual([
      ['POST', '/v1/cases', { name: 'Northwind', description: '' }],
      ['POST', `/v1/cases/${CASE}/captures`, { captureIds: [CAP] }],
    ]);
    expect(page.location.hash).toBe(`#/cases/${CASE}`);
  });

  it('takes the captures of the last 24 hours too', async () => {
    const page = await show({ 'GET /v1/captures': [200, { data: [RECORD], pagination: { total: 3 } }] });
    page.document.getElementById('case-recent').checked = true;
    await save(page);
    expect(page.sent.filter(([, path]) => path.endsWith('/captures') && path.includes('/cases/')).map(([, , body]) => Object.keys(body))).toEqual([['captureIds'], ['createdAfter']]);
    expect(page.location.hash).toBe(`#/cases/${CASE}`);
  });

  it('says so when the capture did not get in, and does not make a second case on another try', async () => {
    const done = [200, { added: 1, alreadyInCase: 0, notFound: [], counts: counts(1) }];
    const page = await show({ [`POST /v1/cases/${CASE}/captures`]: [[500, null], done] });
    await save(page);
    expect(page.text()).toContain('The case was created, but the captures could not be added. Try again.');
    expect(page.location.hash).toBe(`#/cases/new?capture=${CAP}`);
    await save(page);
    expect(page.sent.filter(([method, path]) => method === 'POST' && path === '/v1/cases')).toHaveLength(1);
    expect(page.location.hash).toBe(`#/cases/${CASE}`);

    const foreign = await show({ [`POST /v1/cases/${CASE}/captures`]: [200, { added: 0, alreadyInCase: 0, notFound: [CAP], counts: counts() }] });
    await save(foreign);
    expect(foreign.text()).toContain('This capture is not in your account, so it can\u2019t go into a case.');
  });
});
