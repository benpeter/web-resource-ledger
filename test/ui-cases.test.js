// tva
/**
 * Cases in the dashboard (phase 0300): the list, New case, the page of a case,
 * the choice of a case in the capture forms, the row on a capture's page and
 * the prompt. The views run on a small DOM (test/mini-dom.js).
 */

import { describe, it, expect } from 'vitest';
import * as auth from '../src/ui/ui-auth.js';
import * as billing from '../src/ui/ui-billing.js';
import * as detail from '../src/ui/ui-detail.js';
import * as diff from '../src/ui/ui-diff.js';
import * as login from '../src/ui/ui-login.js';
import * as notifications from '../src/ui/ui-notifications.js';
import * as poll from '../src/ui/ui-poll.js';
import * as qualified from '../src/ui/ui-qualified.js';
import * as schedules from '../src/ui/ui-schedules.js';
import * as settings from '../src/ui/ui-settings.js';
import * as sites from '../src/ui/ui-sites.js';
import * as submit from '../src/ui/ui-submit.js';
import * as tos from '../src/ui/ui-tos.js';
import * as welcome from '../src/ui/ui-welcome.js';
import { CASES_JS } from '../src/ui/ui-cases.js';
import { MANY_JS } from '../src/ui/ui-many.js';
import { htmlDashboard } from '../src/ui/ui-shell.js';
import { miniDocument } from './mini-dom.js';

const CASE = 'case_' + 'a'.repeat(32);
const OTHER_CASE = 'case_' + 'b'.repeat(32);
const cap = (n) => 'cap_' + String(n).padStart(32, '0');
const counts = (c = {}) => ({ captures: 0, complete: 0, pending: 0, failed: 0, quarantined: 0, ...c });
const caseOf = (over = {}) => ({
  id: CASE, name: 'Northwind Ltd', description: '', createdAt: '2026-12-23T09:00:00.000Z', updatedAt: '2026-12-24T09:00:00.000Z', counts: counts(), ...over,
});
const item = (itemNo, over = {}) => ({
  itemNo, note: '', addedAt: '2026-12-24T09:01:00.000Z', id: cap(itemNo), status: 'complete', url: `https://example.org/${itemNo}`,
  createdAt: '2026-12-24T09:01:00.000Z', completedAt: '2026-12-24T10:01:00.000Z', ...over,
});

const SOURCE = [auth.AUTH_JS, qualified.QUALIFIED_JS, schedules.SCHEDULES_JS, sites.SITES_JS, poll.POLL_JS, settings.SETTINGS_JS, CASES_JS, MANY_JS, submit.SUBMIT_VIEW_JS, detail.DETAIL_VIEW_JS].join('\n');

const EXPOSED = [
  'renderCases', 'mountCases', 'renderNewCase', 'mountNewCase', 'renderCase', 'mountCase', 'renderCaptures', 'mountCaptures',
  'cases_countLine', 'cases_rowLine', 'cases_noteLeft', 'cases_captureCases', 'submit_captureBody', 'bulk_batchBody', 'submit_maybeShowScheduleNudge',
  'buildCaptureItem', 'buildMetadataSection',
];

/**
 * The views with a document and an API that answers from `answers`: a map of
 * 'METHOD /path' (without the query) to [status, body, headers], a function of
 * the request, or a list of them for one request after the other.
 */
function open(answers, hash = '#/cases', authMethod = 'session') {
  const document = miniDocument();
  const sent = [];
  const timers = [];
  const saved = []; // files the view saved, as [name, content]
  const copied = [];
  class FileURL extends URL {
    static createObjectURL(content) { saved.push([undefined, content]); return `blob:${saved.length}`; }
    static revokeObjectURL() {}
  }
  const append = document.body.appendChild.bind(document.body);
  document.body.appendChild = (el) => { if (el.download) saved.at(-1)[0] = el.download; return append(el); };
  const location = { hash, replace(to) { this.hash = to; } };
  const request = (path, options = {}) => {
    const method = options.method ?? 'GET';
    const body = options.body ? JSON.parse(options.body) : undefined;
    sent.push([method, path, ...(body === undefined ? [] : [body])]);
    let answer = answers[`${method} ${path.split('?')[0]}`];
    if (Array.isArray(answer) && Array.isArray(answer[0])) answer = answer.length > 1 ? answer.shift() : answer[0];
    if (typeof answer === 'function') answer = answer(path, body);
    if (!answer) return Promise.reject(new TypeError('Failed to fetch'));
    const [status, data, headers] = answer;
    return Promise.resolve({ ok: status < 400, status, headers: new Headers(headers), json: () => Promise.resolve(data), blob: () => Promise.resolve(data) });
  };
  // eslint-disable-next-line no-new-func
  const ui = new Function('document', 'location', 'window', 'request', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'URL', 'navigator', `${SOURCE}
    apiFetch = request;
    _authMethod = '${authMethod}';
    return { ${EXPOSED.join(', ')} };`)(
    document, location, { addEventListener() {}, history: { replaceState() {} } }, request,
    (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, () => 0, () => {}, () => {}, FileURL, { clipboard: { writeText: (text) => { copied.push(text); return Promise.resolve(); } } },
  );
  const view = document.getElementById('view');
  return {
    ui, document, view, sent, saved, copied, location, timers,
    text: () => view.textContent,
    button: (label) => view.querySelectorAll('button').find((b) => b.textContent === label),
    link: (label) => view.querySelectorAll('a').find((a) => a.textContent === label),
    byLabel: (label) => document.getElementById(view.querySelectorAll('label').find((l) => l.textContent === label)?.htmlFor),
    /** Lets answered requests reach the view. */
    settle: async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); },
    /** Runs the timers of that length that are waiting. */
    tick(ms) { for (const t of timers.splice(0)) (t.ms === ms ? t.fn() : timers.push(t)); },
  };
}

async function openCase(record, items, more = {}) {
  const page = open({ [`GET /v1/cases/${CASE}`]: [200, { ...record, captures: items }], ...more }, `#/cases/${CASE}`);
  page.ui.renderCase(CASE);
  page.ui.mountCase(CASE);
  await page.settle();
  return page;
}

describe('the source', () => {
  it('has no innerHTML, and no name another view has too', () => {
    expect(CASES_JS).not.toContain('innerHTML');
    const names = (source) => [...source.matchAll(/^(?:function|var) ([\w$]+)/gm)].map((m) => m[1]);
    const others = new Set([auth, billing, detail, diff, login, notifications, poll, qualified, schedules, settings, sites, submit, tos, welcome]
      .flatMap((module) => Object.values(module)).filter((v) => typeof v === 'string').flatMap(names));
    expect(others.size).toBeGreaterThan(100);
    const mine = names(CASES_JS);
    expect(new Set(mine).size).toBe(mine.length);
    expect(mine.filter((name) => others.has(name))).toEqual([]);
  });

  it('is in the dashboard, whose script still parses, with a link in the navigation', async () => {
    const script = (await htmlDashboard().text()).match(/<script>([\s\S]*)<\/script>/)[1];
    expect(script).toContain('function renderCases(');
    // eslint-disable-next-line no-new-func
    expect(() => new Function(script)).not.toThrow();
    const order = ['#/captures', '#/cases', '#/sites'].map((href) => auth.AUTH_JS.indexOf(`_makeLink('${href}'`));
    expect(order.every((at) => at > 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

describe('the counts', () => {
  const { ui } = open({});

  it('of a case page name every state that occurs', () => {
    expect(ui.cases_countLine(counts())).toBe('No captures yet.');
    expect(ui.cases_countLine(counts({ captures: 1, complete: 1 }))).toBe('1 capture: 1 complete.');
    expect(ui.cases_countLine(counts({ captures: 34, complete: 31, failed: 3 }))).toBe('34 captures: 31 complete, 3 failed.');
    expect(ui.cases_countLine(counts({ captures: 5, complete: 1, pending: 2, failed: 1, quarantined: 1 })))
      .toBe('5 captures: 1 complete, 2 still running, 1 failed, 1 withheld.');
    const items = [item(1, { warnings: [{}, {}] }), item(2, { warnings: [] }), item(3, { status: 'failed' }), item(4, { warnings: [{}] })];
    expect(ui.cases_countLine(counts({ captures: 4, complete: 3, failed: 1 }), items)).toBe('4 captures: 3 complete, 1 failed. 2 captures have a warning.');
    expect(ui.cases_countLine(counts({ captures: 2, complete: 2 }), items.slice(0, 2))).toBe('2 captures: 2 complete. 1 capture has a warning.');
  });

  it('of the list name the failed ones', () => {
    expect(ui.cases_rowLine(counts())).toBe('No captures yet.');
    expect(ui.cases_rowLine(counts({ captures: 1, complete: 1 }))).toBe('1 capture.');
    expect(ui.cases_rowLine(counts({ captures: 34, complete: 31, failed: 3 }))).toBe('34 captures, 3 failed.');
  });
});

describe('#/cases', () => {
  const show = async (answer) => {
    const page = open({ 'GET /v1/cases': answer });
    page.ui.renderCases();
    page.ui.mountCases();
    await page.settle();
    return page;
  };

  it('lists the cases, a name with markup as text', async () => {
    const page = await show([200, { data: [caseOf({ name: '<img src=x>', counts: counts({ captures: 2, complete: 2 }) })] }]);
    expect(page.document.title).toBe('Cases - Web Resource Ledger');
    expect(page.link('<img src=x>').href).toBe(`#/cases/${CASE}`);
    expect(page.view.querySelector('img')).toBe(null);
    expect(page.text()).toContain('2 captures. Changed ');
    expect(page.link('New case').href).toBe('#/cases/new');
  });

  it('explains cases to an account without any', async () => {
    const page = await show([200, { data: [] }]);
    expect(page.text()).toContain('You have no cases yet');
    expect(page.text()).toContain('You can add captures you already made.');
  });

  it('offers another try when the list does not load', async () => {
    const page = await show([[500, {}], [200, { data: [caseOf()] }]]);
    expect(page.text()).toContain('Could not load your cases. Check your connection.');
    page.button('Try again').click();
    await page.settle();
    expect(page.link('Northwind Ltd')).toBeTruthy();
    expect(page.text()).not.toContain('Could not load');
  });
});

describe('#/cases/new', () => {
  const show = async (total, more = {}) => {
    const page = open({ 'GET /v1/captures': [200, { data: [], pagination: { total } }], ...more }, '#/cases/new');
    page.ui.renderNewCase();
    page.ui.mountNewCase();
    await page.settle();
    page.save = async () => { page.view.querySelector('form').dispatch('submit'); await page.settle(); };
    return page;
  };

  it('offers the captures of the last 24 hours and adds those it counted', async () => {
    const before = Date.now() - 24 * 3600 * 1000;
    const page = await show(34, {
      'POST /v1/cases': [201, caseOf()],
      [`POST /v1/cases/${CASE}/captures`]: [200, { added: 34, alreadyInCase: 0, notFound: [], counts: counts({ captures: 34 }) }],
    });
    const box = page.byLabel('Add my 34 captures from the last 24 hours');
    expect(box.checked).toBe(false);
    const since = new URLSearchParams(page.sent[0][1].split('?')[1]).get('created_after');
    expect(Math.abs(Date.parse(since) - before)).toBeLessThan(5000);
    page.byLabel('Name').value = '  Northwind Ltd ';
    page.byLabel('Description (optional)').value = 'Website and job ads';
    box.checked = true;
    await page.save();
    expect(page.sent.slice(1)).toEqual([
      ['POST', '/v1/cases', { name: 'Northwind Ltd', description: 'Website and job ads' }],
      ['POST', `/v1/cases/${CASE}/captures`, { createdAfter: since }],
    ]);
    expect(page.location.hash).toBe(`#/cases/${CASE}`);
  });

  it('has no checkbox without recent captures, and a disabled one for more than a case can hold', async () => {
    expect((await show(0)).view.querySelectorAll('input')).toHaveLength(1);
    expect((await show(1)).byLabel('Add my capture from the last 24 hours')).toBeTruthy();
    const page = await show(612);
    expect(page.text()).toContain('You made 612 captures in the last 24 hours. A case can hold 500.');
    expect(page.view.querySelectorAll('input')[1].disabled).toBe(true);
  });

  it('checks the name before it sends anything', async () => {
    const page = await show(0);
    await page.save();
    expect(page.text()).toContain('Enter a name.');
    expect(page.document.activeElement).toBe(page.byLabel('Name'));
    page.byLabel('Name').value = 'x'.repeat(121);
    await page.save();
    expect(page.text()).toContain('The name can have up to 120 characters.');
    expect(page.sent.filter(([method]) => method === 'POST')).toEqual([]);
  });

  it('says that the account has as many cases as it can', async () => {
    const page = await show(0, { 'POST /v1/cases': [409, { limitType: 'cases', detail: 'x' }] });
    page.byLabel('Name').value = 'x';
    await page.save();
    expect(page.text()).toContain('You have 200 cases, the most an account can keep. Delete one first.');
    expect(page.button('Create case').disabled).toBe(false);
  });

  it('does not make a second case when only the adding failed', async () => {
    const page = await show(2, {
      'POST /v1/cases': [201, caseOf()],
      [`POST /v1/cases/${CASE}/captures`]: [[500, {}], [200, { added: 2, alreadyInCase: 0, notFound: [] }]],
    });
    page.byLabel('Name').value = 'x';
    page.byLabel('Add my 2 captures from the last 24 hours').checked = true;
    await page.save();
    expect(page.text()).toContain('The case was created, but the captures could not be added. Try again.');
    await page.save();
    expect(page.sent.filter(([, path]) => path === '/v1/cases')).toHaveLength(1);
    expect(page.location.hash).toBe(`#/cases/${CASE}`);
  });
});

describe('#/cases/{caseId}', () => {
  it('lists the captures, newest number first, each in its state', async () => {
    const page = await openCase(caseOf({ description: 'Line one\nLine two', counts: counts({ captures: 4, complete: 1, pending: 1, failed: 1, quarantined: 1 }) }), [
      item(1, { note: 'Their <b>old</b> logo' }),
      item(2, { status: 'failed', completedAt: undefined, failedAt: '2026-12-24T09:02:00.000Z', error: 'The site refused the connection.', retryable: true }),
      item(3, { status: 'quarantined', completedAt: undefined, quarantinedAt: '2026-12-24T09:02:00.000Z' }),
      item(7, { status: 'pending', completedAt: undefined }),
    ]);
    expect(page.view.querySelector('h1').textContent).toBe('Northwind Ltd');
    expect(page.text()).toContain('Line one\nLine two');
    expect(page.text()).toContain('4 captures: 1 complete, 1 still running, 1 failed, 1 withheld.');
    const rows = page.view.querySelectorAll('li');
    expect(rows.map((row) => row.querySelector('.cases-no').textContent)).toEqual(['7', '3', '2', '1']);
    expect(rows[3].querySelector('a').href).toBe(`#/captures/${cap(1)}`);
    expect(rows[3].textContent).toContain('Their <b>old</b> logo');
    expect(rows[2].textContent).toContain('Failed: The site refused the connection.');
    expect(rows[1].textContent).toMatch(/A security check flagged this page\. Its files are closed and will be deleted after .*2027\./);
    expect(rows[0].textContent).toContain('Capturing...');
    expect(page.link('Capture into this case').href).toBe(`#/captures?case=${CASE}`);
  });

  it('finds in the case, and has all captures again when the box is empty', async () => {
    const record = caseOf({ counts: counts({ captures: 3, complete: 3 }) });
    const all = [item(1), item(2, { note: 'about the fee' }), item(3)];
    const page = await openCase(null, [], {
      [`GET /v1/cases/${CASE}`]: (path) => [200, { ...record, captures: path.includes('?') ? [{ ...all[0], snippet: { before: 'The ', match: 'fee', after: ' is <i>9</i>.' } }, all[1]] : all }],
    });
    const shown = () => page.view.querySelectorAll('li').filter((li) => !li.hidden).map((li) => li.querySelector('.cases-no').textContent);
    const find = async (words) => { page.byLabel('Find in this case').value = words; page.byLabel('Find in this case').dispatch('input'); page.tick(400); await page.settle(); };
    await find(' fee&x ');
    expect(page.sent.at(-1)).toEqual(['GET', `/v1/cases/${CASE}?q=fee%26x`]);
    expect(shown()).toEqual(['2', '1']);
    expect(page.view.querySelectorAll('.capture-snippet').map((el) => el.textContent)).toEqual(['The fee is <i>9</i>.']);
    expect(page.text()).toContain('2 of 3 captures match.');
    await find('');
    expect(shown()).toEqual(['3', '2', '1']);
    expect(page.view.querySelectorAll('.capture-snippet')).toHaveLength(0);
    expect(page.text()).not.toContain('match.');
  });

  it('says so for a case the account does not have', async () => {
    const page = await openCase(null, [], { [`GET /v1/cases/${CASE}`]: [404, { detail: 'Case not found' }] });
    expect(page.text()).toContain('Case not found.');
    expect(page.link('Back to cases').href).toBe('#/cases');
  });

  it('explains how captures get into an empty case', async () => {
    const page = await openCase(caseOf(), []);
    expect(page.text()).toContain('This case has no captures yet');
    expect(page.view.querySelectorAll('a').filter((a) => a.textContent === 'Capture into this case' && !a.hidden)).toHaveLength(1);
  });

  it('says what is wrong with a capture, what the page is called and where it was captured from', async () => {
    const url = 'https://ru.example/%D0%9B%D0%B5%D0%B4';
    const page = await openCase(caseOf({ counts: counts({ captures: 2, complete: 2 }) }), [item(1), item(2, {
      url, title: 'Pardon <b>our</b> interruption', capturedFrom: 'DFW, US (Cloudflare data center)',
      warnings: [{ code: 'http_error', label: 'HTTP 403', text: 'The site answered with HTTP 403.' }, { code: 'login', label: 'Login asked for', text: 'The page is a login form.' }],
    })]);
    const [second, first] = page.view.querySelectorAll('li');
    expect(page.text()).toContain('2 captures: 2 complete. 1 capture has a warning.');
    expect(second.querySelectorAll('.badge').map((b) => b.textContent)).toEqual(['Complete', 'HTTP 403', 'Login asked for']);
    expect(second.textContent).toContain('The site answered with HTTP 403. The page is a login form.');
    expect(second.textContent).toContain('Pardon <b>our</b> interruption');
    expect(second.textContent).toContain('from DFW, US (Cloudflare data center)');
    const link = second.querySelector('.sites-host');
    expect([link.textContent, link.title, link.href]).toEqual(['https://ru.example/Лед', url, `#/captures/${cap(2)}`]);
    expect(first.querySelectorAll('.badge').map((b) => b.textContent)).toEqual(['Complete']);
  });

  it('keeps an open note editor while captures finish, and stops asking then', async () => {
    const running = item(2, { status: 'pending', completedAt: undefined });
    const record = (c) => caseOf({ counts: counts({ captures: 2, ...c }) });
    const page = await openCase(null, [], {
      [`GET /v1/cases/${CASE}`]: [
        [200, { ...record({ complete: 1, pending: 1 }), captures: [item(1), running] }],
        [200, { ...record({ complete: 1, pending: 1 }), captures: [item(1), running] }],
        [200, { ...record({ complete: 2 }), captures: [item(1), item(2)] }],
      ],
    });
    page.view.querySelectorAll('li')[0].querySelectorAll('button').find((b) => b.textContent === 'Add note').click();
    const editor = page.byLabel('Note on item 2');
    editor.value = 'half a sen';
    expect(page.document.activeElement).toBe(editor);
    page.tick(5000);
    await page.settle();
    page.tick(5000);
    await page.settle();
    expect(page.byLabel('Note on item 2')).toBe(editor);
    expect(editor.value).toBe('half a sen');
    expect(page.view.querySelectorAll('li')[0].textContent).toContain('Complete');
    expect(page.text()).toContain('2 captures: 2 complete.');
    const asked = page.sent.length;
    page.tick(5000);
    await page.settle();
    expect(page.sent).toHaveLength(asked);
  });

  it('stops asking when the page is left', async () => {
    const page = await openCase(caseOf({ counts: counts({ captures: 1, pending: 1 }) }), [item(1, { status: 'pending' })]);
    page.view.textContent = '';
    page.tick(5000);
    await page.settle();
    expect(page.sent).toHaveLength(1);
  });

  it('saves a note, and says when it was not saved', async () => {
    const path = `PATCH /v1/cases/${CASE}/captures/${cap(1)}`;
    const page = await openCase(caseOf({ counts: counts({ captures: 1, complete: 1 }) }), [item(1)], {
      [path]: [[500, {}], [200, item(1, { note: 'Our photo' })]],
    });
    page.button('Add note').click();
    page.byLabel('Note on item 1').value = 'Our photo';
    page.button('Save note').click();
    await page.settle();
    expect(page.text()).toContain('The note was not saved. Try again.');
    page.button('Save note').click();
    await page.settle();
    expect(page.sent.at(-1)).toEqual(['PATCH', `/v1/cases/${CASE}/captures/${cap(1)}`, { note: 'Our photo' }]);
    expect(page.view.querySelector('li').textContent).toContain('Your noteOur photo');
    expect(page.document.activeElement).toBe(page.button('Edit note'));
  });

  it('counts the characters that are left near the end of a note', () => {
    const { ui } = open({});
    expect(ui.cases_noteLeft('x'.repeat(1799))).toBe('');
    expect(ui.cases_noteLeft('x'.repeat(1850))).toBe('150 characters left');
    expect(ui.cases_noteLeft('x'.repeat(1999))).toBe('1 character left');
    expect(ui.cases_noteLeft('\u{1F600}'.repeat(2003))).toBe('3 characters too many');
  });

  it('takes a capture out after a question', async () => {
    const page = await openCase(caseOf({ counts: counts({ captures: 2, complete: 2 }) }), [item(1), item(2)], {
      [`DELETE /v1/cases/${CASE}/captures/${cap(2)}`]: [204, null],
    });
    page.view.querySelectorAll('li')[0].querySelectorAll('button').find((b) => b.textContent === 'Remove').click();
    expect(page.text()).toContain('Remove this capture from the case? It stays in your account.');
    expect(page.document.activeElement).toBe(page.button('Keep it'));
    page.view.querySelector('.cases-remove-confirm').click();
    await page.settle();
    expect(page.sent.filter(([method]) => method === 'DELETE')).toHaveLength(1);
    expect(page.view.querySelectorAll('li').map((row) => row.querySelector('.cases-no').textContent)).toEqual(['1']);
    expect(page.text()).toContain('1 capture: 1 complete.');
  });

  it('captures a failed page again into the same case', async () => {
    const failed = item(1, { status: 'failed', completedAt: undefined, error: 'Page did not finish loading within 20 seconds', retryable: true });
    const page = await openCase(null, [], {
      [`GET /v1/cases/${CASE}`]: [
        [200, { ...caseOf({ counts: counts({ captures: 1, failed: 1 }) }), captures: [failed] }],
        [200, { ...caseOf({ counts: counts({ captures: 2, failed: 1, pending: 1 }) }), captures: [failed, item(2, { status: 'pending' })] }],
      ],
      'POST /v1/captures': [202, { id: cap(2), caseId: CASE }],
    });
    page.button('Capture again').click();
    await page.settle();
    expect(page.sent[1]).toEqual(['POST', '/v1/captures', { url: 'https://example.org/1', caseId: CASE }]);
    expect(page.view.querySelectorAll('li').map((row) => row.querySelector('.cases-no').textContent)).toEqual(['2', '1']);
  });

  it('opens one panel at a time and changes the name and description', async () => {
    const page = await openCase(caseOf({ counts: counts({ captures: 34, complete: 34 }) }), [item(1)], {
      [`PATCH /v1/cases/${CASE}`]: [200, caseOf({ name: 'Northwind', description: 'New' })],
    });
    page.button('Delete').click();
    expect(page.text()).toContain('Delete this case? Your notes are deleted. The 34 captures stay in your account.');
    page.button('Edit').click();
    expect(page.text()).not.toContain('Delete this case?');
    expect(page.button('Edit').getAttribute('aria-expanded')).toBe('true');
    expect(page.button('Delete').getAttribute('aria-expanded')).toBe('false');
    expect(page.document.activeElement).toBe(page.byLabel('Name'));
    page.byLabel('Name').value = 'Northwind';
    page.byLabel('Description (optional)').value = 'New';
    page.view.querySelector('form').dispatch('submit');
    await page.settle();
    expect(page.sent.at(-1)).toEqual(['PATCH', `/v1/cases/${CASE}`, { name: 'Northwind', description: 'New' }]);
    expect(page.view.querySelector('h1').textContent).toBe('Northwind');
    expect(page.document.activeElement).toBe(page.button('Edit'));
  });

  describe('Make report', () => {
    const REPORT = `POST /v1/cases/${CASE}/report`;
    const NAME = 'wrl-case-report-northwind-ltd-20261224T141238Z.zip';
    const zip = [200, 'the ZIP', { 'Content-Disposition': `attachment; filename="${NAME}"` }];

    it('is the first panel, and saves the ZIP under the name the API gave it', async () => {
      const page = await openCase(caseOf({ counts: counts({ captures: 1, complete: 1 }) }), [item(1)], { [REPORT]: zip });
      expect(page.view.querySelectorAll('button').filter((b) => b.getAttribute('aria-controls') === 'case-panel').map((b) => b.textContent))
        .toEqual(['Make report', 'Make exhibits', 'Download bundles', 'Download list', 'Capture all again', 'Share', 'Edit', 'Delete']);
      page.button('Make report').click();
      const panel = page.document.getElementById('case-panel');
      expect(panel.textContent).toContain('The report lists every capture in this case with its time, hash and link. You get a ZIP with a PDF, data files and WRL\'s signature. WRL keeps no copy.');
      const notes = page.byLabel('Include my description and notes');
      expect(notes.checked).toBe(false);
      expect(page.document.activeElement).toBe(notes);
      const make = panel.querySelector('.btn--primary');
      expect(make.textContent).toBe('Make report');
      make.click();
      expect([make.textContent, make.disabled]).toEqual(['Making the report...', true]);
      await page.settle();
      expect(page.sent.at(-1)).toEqual(['POST', `/v1/cases/${CASE}/report`, { notes: false }]);
      expect(page.saved).toEqual([[NAME, 'the ZIP']]);
      expect(panel.textContent).toContain(`Saved as ${NAME}. Keep the ZIP: the PDF cannot be checked without it.`);
      expect([make.textContent, make.disabled]).toEqual(['Make report', false]);

      notes.checked = true;
      make.click();
      await page.settle();
      expect(page.sent.at(-1)[2]).toEqual({ notes: true });
    });

    it('says why there is no report', async () => {
      const page = await openCase(caseOf({ counts: counts({ captures: 1, complete: 1 }) }), [item(1)], {
        [REPORT]: [[503, { detail: 'The timestamp service did not answer, so no report was made. Try again in a minute.' }], [500, null]],
      });
      page.button('Make report').click();
      const panel = page.document.getElementById('case-panel');
      const make = panel.querySelector('.btn--primary');
      make.click();
      await page.settle();
      expect(panel.textContent).toContain('The timestamp service did not answer, so no report was made. Try again in a minute.');
      make.click();
      await page.settle();
      expect(panel.textContent).toContain('The report could not be made. Try again.');
      expect(panel.textContent).not.toContain('timestamp service');
      expect(page.saved).toEqual([]);
    });

    it('waits for a finished capture, and follows while captures run', async () => {
      const at = (complete, pending) => ({ ...caseOf({ counts: counts({ captures: 3, complete, pending }) }), captures: [item(1), item(2), item(3)] });
      const page = open({ [`GET /v1/cases/${CASE}`]: [[200, at(0, 3)], [200, at(1, 2)], [200, at(2, 1)], [200, at(3, 0)]] }, `#/cases/${CASE}`);
      page.ui.renderCase(CASE);
      page.ui.mountCase(CASE);
      await page.settle();
      page.button('Make report').click();
      const panel = page.document.getElementById('case-panel');
      const make = panel.querySelector('.btn--primary');
      expect(panel.textContent).toContain('This case has no finished captures, so there is nothing to report yet.');
      expect(make.hidden).toBe(true);
      const next = async () => { page.tick(5000); await page.settle(); };
      await next();
      expect(make.hidden).toBe(false);
      expect(panel.textContent).toContain('2 captures are still running. The report will list them as not captured.');
      expect(panel.textContent).not.toContain('nothing to report yet');
      await next();
      expect(panel.textContent).toContain('1 capture is still running. The report will list it as not captured.');
      await next();
      expect(panel.textContent).not.toContain('still running');
    });
  });

  describe('Download bundles', () => {
    const part = (from, to, captures, bytes) => ({ from, to, captures, bytes, url: `https://worker.test/v1/cases/${CASE}/export?from=${from}&to=${to}` });
    const answer = (parts, over = {}) => ({ ...caseOf({ counts: counts({ captures: 2, complete: 2, ...over }) }), captures: [item(1), item(2)], export: { bytes: parts.reduce((sum, p) => sum + p.bytes - 500, 0), parts } });
    function start(answers, authMethod) {
      const page = open({ [`GET /v1/cases/${CASE}`]: answers }, `#/cases/${CASE}`, authMethod);
      page.ui.renderCase(CASE);
      page.ui.mountCase(CASE);
      return page.settle().then(() => {
        page.button('Download bundles').click();
        page.panel = page.document.getElementById('case-panel');
        page.links = () => page.panel.querySelectorAll('a');
        return page;
      });
    }

    it('is one plain link when the case fits into one file', async () => {
      const page = await start([200, answer([part(1, 34, 31, 53_120_500)])]);
      expect(page.panel.textContent).toContain('The signed bundles (WACZ) of this case, 53.1 MB.');
      expect(page.links().map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('download')]))
        .toEqual([['Items 1 to 34 (53.1 MB)', `https://worker.test/v1/cases/${CASE}/export?from=1&to=34`, '']]);
      expect(page.panel.textContent).toContain('If a download stops, start that file again.');
      expect(page.panel.textContent).not.toContain('curl');
      expect(page.document.activeElement).toBe(page.links()[0]);
    });

    it('has a link per file when the case is larger, and keeps them while nothing changes', async () => {
      const large = answer([part(1, 94, 94, 497_000_000), part(95, 95, 1, 63_000_000)], { complete: 1, pending: 1 });
      const larger = answer([part(1, 94, 94, 497_000_000), part(95, 96, 2, 73_000_000)]);
      const page = await start([[200, large], [200, large], [200, larger]]);
      expect(page.panel.textContent).toContain('The signed bundles (WACZ) of this case, 560.0 MB in 2 files.');
      const before = page.links();
      expect(before.map((a) => a.textContent)).toEqual(['Items 1 to 94 (497 MB)', 'Item 95 (63 MB)']);
      page.tick(5000);
      await page.settle();
      expect(page.links()[0]).toBe(before[0]);
      page.tick(5000);
      await page.settle();
      expect(page.links()[1].textContent).toBe('Items 95 to 96 (73 MB)');
    });

    it('gives the command to people who are signed in with an API key', async () => {
      const page = await start([200, answer([part(1, 2, 2, 5e8), part(3, 4, 2, 4e6)])], 'apikey');
      expect(page.links()).toEqual([]);
      expect(page.panel.textContent).toContain('A browser download needs a sign-in with GitHub or email. With your API key, use:');
      expect(page.panel.querySelectorAll('code').map((c) => c.textContent)).toEqual([1, 3].map((from) =>
        `curl -OJ -H "Authorization: Bearer YOUR_API_KEY" "https://worker.test/v1/cases/${CASE}/export?from=${from}&to=${from + 1}"`));
    });

    it('says why there is nothing to download', async () => {
      const page = await start([200, answer([], { complete: 0, failed: 2 })]);
      expect(page.panel.textContent).toBe('Download bundlesThis case has no finished captures, so there is nothing to download yet.');
    });
  });

  describe('Share', () => {
    const SHARE = `/v1/cases/${CASE}/share`;
    const url = 'https://verify.webresourceledger.com/v1/shared-cases/wrlc_' + 'a'.repeat(43);
    const link = (notes = false) => ({ url, notes, sharedAt: '2026-12-24T10:20:00.000Z' });
    const show = async (share, more) => {
      const page = await openCase(caseOf({ share }), [], more);
      page.button('Share').click();
      return page;
    };

    it('makes a link, without the notes unless they are ticked', async () => {
      const page = await show(null, { [`PUT ${SHARE}`]: [[500, null], [200, link()]] });
      expect(page.text()).toContain('Sharing is off. A link opens a read-only page with the case name and its captures. No account is needed to open it.');
      const notes = page.byLabel('Show my description and notes');
      expect(notes.checked).toBe(false);
      expect(page.document.activeElement).toBe(notes);
      page.button('Create link').click();
      expect(page.button('Creating link...').disabled).toBe(true);
      await page.settle();
      expect(page.text()).toContain('The link was not created. Try again.');
      page.button('Create link').click();
      await page.settle();
      expect(page.sent.at(-1)).toEqual(['PUT', SHARE, { notes: false }]);
      expect(page.byLabel('Link to this case').value).toBe(url);
      expect(page.document.activeElement).toBe(page.byLabel('Link to this case'));
      expect(page.text()).toContain('Anyone with this link can open the page. It always shows the case as it is now, so captures you add later appear too. Search engines are told not to list it.');
      expect(page.text()).not.toContain('Sharing is off');
      page.button('Copy link').click();
      await page.settle();
      expect(page.copied).toEqual([url]);
      expect(page.button('Copied')).toBeDefined();
    });

    it('changes whether the notes show, and keeps the choice when that fails', async () => {
      const page = await show(link(), { [`PUT ${SHARE}`]: [[200, link(true)], [500, null]] });
      const notes = page.byLabel('Show my description and notes');
      notes.checked = true;
      notes.dispatch('change');
      await page.settle();
      expect(page.sent.at(-1)).toEqual(['PUT', SHARE, { notes: true }]);
      expect(page.text()).toContain('The page now shows your description and notes.');
      notes.checked = false;
      notes.dispatch('change');
      await page.settle();
      expect(notes.checked).toBe(true);
      expect(page.text()).toContain('The change was not saved. Try again.');
    });

    it('turns the link off after a question that says what stays open', async () => {
      const page = await show(link(true), { [`DELETE ${SHARE}`]: [204, null] });
      expect(page.byLabel('Show my description and notes').checked).toBe(true);
      page.button('Turn off link').click();
      expect(page.text()).toContain('Turn off this link? The page closes at once. Each capture keeps its own link, so someone who saved one can still open that capture.');
      expect(page.document.activeElement).toBe(page.button('Keep it'));
      page.button('Keep it').click();
      expect(page.document.activeElement).toBe(page.button('Turn off link'));
      page.button('Turn off link').click();
      page.button('Turn off').click();
      await page.settle();
      expect(page.sent.at(-1)).toEqual(['DELETE', SHARE]);
      expect(page.text()).toContain('The link is off. A new link will have a new address.');
      expect(page.byLabel('Show my description and notes').checked).toBe(false);
      expect(page.button('Create link')).toBeDefined();

      // Closed and opened again, it is still off, and Delete doesn't speak of a link
      page.button('Delete').click();
      expect(page.text()).toContain('Delete this case? Your notes are deleted.');
      page.button('Share').click();
      expect(page.text()).toContain('Sharing is off.');
    });

    it('is named in the question before the case is deleted', async () => {
      const page = await show(link());
      page.button('Delete').click();
      expect(page.text()).toContain('Delete this case? Your notes and the share link are deleted.');
    });
  });

  it('deletes the case after a question', async () => {
    const page = await openCase(caseOf(), [], { [`DELETE /v1/cases/${CASE}`]: [204, null] });
    page.button('Delete').click();
    expect(page.text()).toContain('Delete this case? Your notes are deleted.');
    expect(page.text()).not.toContain('stay in your account');
    page.button('Delete case').click();
    await page.settle();
    expect(page.location.hash).toBe('#/cases');
  });
});

describe('capturing into a case', () => {
  const show = async (cases, hash = '#/captures', more = {}) => {
    const page = open({
      'GET /v1/cases': [200, { data: cases }],
      'GET /v1/captures': [200, { data: [], pagination: { total: 0 } }],
      'GET /v1/schedules': [200, { data: [] }],
      'GET /v1/account/settings': [200, { qualifiedTimestamps: false }],
      'POST /v1/captures': [202, { id: cap(1) }],
      ...more,
    }, hash);
    page.ui.renderCaptures();
    const controls = () => page.view.querySelectorAll('input, select, button, textarea').length;
    page.controlsBefore = controls();
    page.ui.mountCaptures();
    await page.settle();
    page.controls = controls;
    page.capture = async (url) => {
      page.document.getElementById('capture-url-input').value = url;
      page.document.getElementById('capture-form').dispatch('submit');
      await page.settle();
      return page.sent.filter(([method]) => method === 'POST').at(-1);
    };
    return page;
  };
  const other = caseOf({ id: OTHER_CASE, name: 'Shop X' });

  it('sends caseId only when a case was chosen', async () => {
    const { ui } = open({});
    expect(ui.submit_captureBody('https://example.com/', null, null)).toEqual({ url: 'https://example.com/' });
    expect(ui.submit_captureBody('https://example.com/', true, CASE)).toEqual({ url: 'https://example.com/', qualifiedTimestamp: true, caseId: CASE });
    expect(ui.bulk_batchBody(['https://example.com/'], null, null)).toEqual({ urls: [{ url: 'https://example.com/' }] });
    expect(ui.bulk_batchBody(['https://example.com/'], null, CASE)).toEqual({ urls: [{ url: 'https://example.com/' }], caseId: CASE });

    const page = await show([caseOf(), other]);
    const select = page.document.getElementById('capture-case');
    expect(select.children.map((o) => o.textContent)).toEqual(['No case', 'Northwind Ltd', 'Shop X']);
    expect(await page.capture('example.com')).toEqual(['POST', '/v1/captures', { url: 'https://example.com/' }]);
    select.value = OTHER_CASE;
    expect(await page.capture('example.com')).toEqual(['POST', '/v1/captures', { url: 'https://example.com/', caseId: OTHER_CASE }]);
    expect(page.document.getElementById('bulk-case')).toBeTruthy();
  });

  it('leaves the form as it is for an account without cases', async () => {
    const page = await show([]);
    expect(page.document.getElementById('capture-case')).toBe(null);
    expect(page.document.getElementById('bulk-case')).toBe(null);
    expect(page.document.getElementById('capture-case')).toBe(null);
    expect(page.controls()).toBe(page.controlsBefore + page.view.querySelectorAll('.capture-empty button').length);
  });

  it('has the case of the address chosen in both forms, even before the names are there', async () => {
    const page = await show([caseOf(), other], `#/captures?case=${OTHER_CASE}`);
    expect(page.document.getElementById('capture-case').value).toBe(OTHER_CASE);
    expect(page.document.getElementById('bulk-case').value).toBe(OTHER_CASE);
    expect(page.text()).toContain('New captures go into the case \u201cShop X\u201d.');
    expect(page.link('Open the case').href).toBe(`#/cases/${OTHER_CASE}`);
    expect(page.link('Stop').href).toBe('#/captures');

    const offline = await show([], `#/captures?case=${CASE}`, { 'GET /v1/cases': [500, {}] });
    expect(await offline.capture('example.com')).toEqual(['POST', '/v1/captures', { url: 'https://example.com/', caseId: CASE }]);
  });

  it('says so when the account does not have the case of the address', async () => {
    const page = await show([other], `#/captures?case=${CASE}`);
    expect(page.text()).toContain('Case not found. New captures go into no case.');
    expect(page.document.getElementById('capture-case').value).toBe('');
  });

  describe('a list', () => {
    const batch = (path, body) => [207, { items: body.urls.map(({ url }, i) => ({ status: 202, id: cap(i + 1), url })) }, { 'X-RateLimit-Limit': '10', 'X-RateLimit-Remaining': '5' }];
    const paste = (page, text) => {
      const box = page.document.getElementById('bulk-urls');
      box.value = text;
      box.dispatch('input');
    };
    const posted = (page) => page.sent.filter(([, path]) => path === '/v1/captures/batch').flatMap(([, , body]) => body.urls.map((u) => u.url));

    it('puts the other cells of a row into the note of its capture', async () => {
      const saved = `PATCH /v1/cases/${CASE}/captures/`;
      const page = await show([caseOf()], `#/captures?case=${CASE}`, {
        'POST /v1/captures/batch': batch, [saved + cap(1)]: [200, {}], [saved + cap(3)]: [400, { detail: "Field 'note' can have up to 2000 characters" }],
      });
      paste(page, 'https://example.com/a\tAbout page\ten\nhttps://example.com/b\nhttps://example.com/c\tlong');
      expect(page.text()).toContain('The other cells of a row go into the note of its capture');
      page.button('Capture all').click();
      for (let i = 0; i < 5; i++) await page.settle();
      expect(posted(page)).toEqual(['https://example.com/a', 'https://example.com/b', 'https://example.com/c']);
      expect(page.sent.filter(([method]) => method === 'PATCH')).toEqual([
        ['PATCH', `/v1/cases/${CASE}/captures/${cap(1)}`, { note: 'About page\nen' }],
        ['PATCH', `/v1/cases/${CASE}/captures/${cap(3)}`, { note: 'long' }],
      ]);
      expect(page.text()).toContain('Done: 3 of 3 submitted.');
      expect(page.text()).toContain("https://example.com/c: The capture runs, but its note was not saved. Field 'note' can have up to 2000 characters");
    });

    it('writes no notes without a case and says so before it starts', async () => {
      const page = await show([], '#/captures', { 'POST /v1/captures/batch': batch });
      paste(page, 'https://example.com/a\tAbout page');
      expect(page.text()).toContain('Only the addresses are used. To keep the other cells as notes, capture the list into a case.');
      page.button('Capture all').click();
      await page.settle();
      expect(posted(page)).toEqual(['https://example.com/a']);
      expect(page.sent.some(([method]) => method === 'PATCH')).toBe(false);
    });

    it('asks before it captures an address with a space in it', async () => {
      const page = await show([], '#/captures', { 'POST /v1/captures/batch': batch });
      const list = 'https://example.com/a\nhttps://example.com/about/ About page';
      paste(page, list);
      page.button('Capture all').click();
      await page.settle();
      expect(posted(page)).toEqual([]);
      expect(page.text()).toContain('This address has a space in it: https://example.com/about/ About page. Is the space part of the address?');
      page.button('No, leave it out').click();
      await page.settle();
      expect(posted(page)).toEqual(['https://example.com/a']);
      expect(page.text()).toContain('Left out, has a space in it: https://example.com/about/ About page');

      const other = await show([], '#/captures', { 'POST /v1/captures/batch': batch });
      paste(other, list);
      other.button('Capture all').click();
      other.button('Yes, capture it').click();
      await other.settle();
      expect(posted(other)).toEqual(['https://example.com/a', 'https://example.com/about/%20About%20page']);
    });

    it('says before it starts which lines a site will refuse, and offers the address that works', async () => {
      const page = await show([], '#/captures', { 'POST /v1/captures/batch': batch });
      paste(page, 'https://x.com/a\nhttps://example.com/\nhttps://x.com/b\nhttps://www.instagram.com/c/\nhttps://t.me/durov/1\tpost');
      const check = page.document.getElementById('bulk-check').textContent;
      expect(check).toContain("X refuses WRL's browser, so this capture will probably fail.");
      expect(check.match(/X refuses/g)).toHaveLength(1);
      expect(check).toContain('https://x.com/a');
      expect(check).toContain('https://x.com/b');
      expect(check).toContain('Instagram shows WRL its login page');
      expect(check).not.toContain('https://example.com/');
      page.button('Use the other address').click();
      expect(page.document.getElementById('bulk-urls').value).toContain('https://t.me/durov/1?embed=1&mode=tme\tpost');
      expect(page.document.getElementById('bulk-check').textContent).not.toContain('Telegram');
    });

    it('takes the address out of a row pasted into the field for one address', async () => {
      const page = await show([]);
      expect(await page.capture('https://example.com/a\tAbout page\ten')).toEqual(['POST', '/v1/captures', { url: 'https://example.com/a' }]);
      const spaced = await show([]);
      expect(await spaced.capture('https://example.com/about/ About page')).toBeUndefined();
      expect(spaced.text()).toContain('There is a space in this address. Take it out, or write %20 if it belongs there.');
    });

    it('offers the address that shows a Telegram post for the one that was typed', async () => {
      const page = await show([]);
      const input = page.document.getElementById('capture-url-input');
      input.value = 'https://t.me/s/durov/1';
      input.dispatch('input');
      page.button('Use this address').click();
      expect(input.value).toBe('https://t.me/durov/1?embed=1&mode=tme');
      expect(page.document.getElementById('capture-site-note').textContent).toBe('');
    });
  });

  it('names the case that is full', async () => {
    const page = await show([caseOf()], `#/captures?case=${CASE}`, { 'POST /v1/captures': [409, { limitType: 'case_captures', detail: 'A case can hold 500 captures.' }] });
    await page.capture('example.com');
    expect(page.text()).toContain('The case \u201cNorthwind Ltd\u201d is full (500 items). Choose another case or none.');
  });

  describe('the prompt', () => {
    const recent = (n) => ({
      'GET /v1/captures': [200, {
        data: Array.from({ length: n }, (_, i) => ({ id: cap(i), url: 'https://example.com/', status: 'complete', createdAt: new Date(Date.now() - 3600e3).toISOString() })),
        pagination: { total: n },
      }],
    });
    const PROMPT = 'Working on one subject? A case keeps these captures together';

    it('comes with 5 captures in 24 hours and no case, once', async () => {
      const page = await show([], '#/captures', recent(5));
      expect(page.text()).toContain(PROMPT);
      expect(page.link('New case').href).toBe('#/cases/new');
      page.button('Not now').click();
      expect(page.text()).not.toContain(PROMPT);
      page.ui.renderCaptures();
      page.ui.mountCaptures();
      await page.settle();
      expect(page.text()).not.toContain(PROMPT);
    });

    it('does not come with 4, with a case, for old captures or above one schedule', async () => {
      expect((await show([], '#/captures', recent(4))).text()).not.toContain(PROMPT);
      expect((await show([caseOf()], '#/captures', recent(5))).text()).not.toContain(PROMPT);
      expect((await show([], `#/captures?schedule=sch_${'a'.repeat(32)}`, recent(5))).text()).not.toContain(PROMPT);
      const old = { 'GET /v1/captures': [200, { data: recent(5)['GET /v1/captures'][1].data.map((c) => ({ ...c, createdAt: '2026-01-01T00:00:00Z' })), pagination: { total: 5 } }] };
      expect((await show([], '#/captures', old)).text()).not.toContain(PROMPT);
    });

    it('does not come next to the one for schedules', async () => {
      const page = await show([], '#/captures', recent(5));
      page.ui.submit_maybeShowScheduleNudge(cap(1));
      await page.settle();
      expect(page.view.querySelectorAll('.schedule-nudge')).toHaveLength(1);
    });
  });
});

describe('the row on a capture\'s page', () => {
  const show = async (all, holding, more = {}) => {
    const page = open({
      'GET /v1/cases': (path) => [200, { data: path.includes('capture_id=') ? holding : all }],
      ...more,
    }, `#/captures/${cap(1)}`);
    page.view.appendChild(page.ui.cases_captureCases(cap(1)));
    await page.settle();
    return page;
  };
  const other = caseOf({ id: OTHER_CASE, name: 'Shop X' });

  it('names the cases and adds the capture to another one', async () => {
    const page = await show([caseOf(), other], [caseOf()], {
      [`POST /v1/cases/${OTHER_CASE}/captures`]: [200, { added: 1, alreadyInCase: 0, notFound: [], counts: counts({ captures: 12 }) }],
      [`GET /v1/cases/${OTHER_CASE}`]: [200, { ...other, captures: [item(9), item(12, { id: cap(1) })] }],
    });
    expect(page.link('Northwind Ltd').href).toBe(`#/cases/${CASE}`);
    const select = page.byLabel('Add to a case');
    expect(select.children.map((o) => o.textContent)).toEqual(['Shop X']);
    page.button('Add').click();
    await page.settle();
    expect(page.sent).toContainEqual(['POST', `/v1/cases/${OTHER_CASE}/captures`, { captureIds: [cap(1)] }]);
    expect(page.text()).toContain('Added to \u201cShop X\u201d as item 12.');
    expect(page.link('Shop X')).toBeTruthy();
  });

  it('offers a new case to an account without any', async () => {
    const page = await show([], []);
    expect(page.text()).toContain('None');
    expect(page.link('New case').href).toBe(`#/cases/new?capture=${cap(1)}`);
  });

  it('says so when the capture is not in the account', async () => {
    const page = await show([caseOf()], [], {
      [`POST /v1/cases/${CASE}/captures`]: [200, { added: 0, alreadyInCase: 0, notFound: [cap(1)], counts: counts() }],
    });
    page.button('Add').click();
    await page.settle();
    expect(page.text()).toContain('This capture is not in your account, so it can\u2019t go into a case.');
  });

  it('is in the details of a capture', () => {
    expect(detail.DETAIL_VIEW_JS).toContain("addDataRow(grid, 'Cases', cases_captureCases(data.id))");
  });
});

describe('the warnings of a capture outside a case', () => {
  const warnings = [{ code: 'http_error', label: 'HTTP 403', text: 'The site answered with HTTP 403.' }, { code: 'covered', label: 'Page covered', text: 'A popup covered it.' }];
  const badges = (el) => el.querySelectorAll('.badge').map((b) => b.textContent);

  it('stand next to Complete in the captures list, and only there', () => {
    const { ui } = open({});
    const capture = { id: cap(1), url: 'https://ru.example/%D0%9B%D0%B5%D0%B4', createdAt: '2026-12-24T10:00:00.000Z' };
    const row = ui.buildCaptureItem({ ...capture, status: 'complete', warnings });
    expect(badges(row)).toEqual(['Complete', 'HTTP 403', 'Page covered']);
    expect(row.querySelector('.capture-url').textContent).toBe('https://ru.example/Лед');
    expect(row.querySelector('.capture-url').title).toBe(capture.url);
    expect(badges(ui.buildCaptureItem({ ...capture, status: 'complete' }))).toEqual(['Complete']);
    expect(badges(ui.buildCaptureItem({ ...capture, status: 'failed' }))).toEqual(['Failed']);
  });

  it('are written out on the page of the capture, with the title', () => {
    const { ui } = open({});
    const url = 'https://ru.example/%D0%9B%D0%B5%D0%B4';
    const shown = ui.buildMetadataSection({
      id: cap(1), status: 'complete', url, warnings, renderQuality: 'full', render: { httpStatus: 403, title: 'Pardon <b>our</b> interruption' },
    });
    expect(shown.textContent).toContain('HTTP 403 The site answered with HTTP 403.');
    expect(shown.textContent).toContain('Page covered A popup covered it.');
    expect(shown.textContent).toContain('Pardon <b>our</b> interruption');
    const link = shown.querySelector('.detail-url-link');
    expect([link.textContent, link.href]).toEqual(['https://ru.example/Лед', url]);
  });
});
