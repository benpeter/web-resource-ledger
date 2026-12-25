// tva
/**
 * The account's own files in a case, in the dashboard (phase 0333): the rows on
 * the page of a case, the choice of a case in the form of Your files, and the
 * cases of a record in its row.
 */
import { describe, it, expect } from 'vitest';
import { AUTH_JS } from '../src/ui/ui-auth.js';
import { QUALIFIED_JS } from '../src/ui/ui-qualified.js';
import { SCHEDULES_JS } from '../src/ui/ui-schedules.js';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { POLL_JS } from '../src/ui/ui-poll.js';
import { SETTINGS_JS } from '../src/ui/ui-settings.js';
import { CASES_JS } from '../src/ui/ui-cases.js';
import { MANY_JS } from '../src/ui/ui-many.js';
import { SUBMIT_VIEW_JS } from '../src/ui/ui-submit.js';
import { DETAIL_VIEW_JS } from '../src/ui/ui-detail.js';
import { RECORDS_JS } from '../src/ui/ui-records.js';
import { miniDocument } from './mini-dom.js';

const CASE = 'case_' + 'a'.repeat(32);
const OTHER = 'case_' + 'b'.repeat(32);
const cap = (n) => 'cap_' + String(n).padStart(32, '0');
const rec = (n) => 'rec_' + String(n).padStart(32, '0');
const NOTICE = 'File supplied by the owner of the case. WRL has not seen its content.';
const MADE = '2026-12-24T09:01:00.000Z';
const SOURCE = [AUTH_JS, QUALIFIED_JS, SCHEDULES_JS, SITES_JS, POLL_JS, SETTINGS_JS, CASES_JS, MANY_JS, SUBMIT_VIEW_JS, DETAIL_VIEW_JS, RECORDS_JS].join('\n');
const EXPOSED = ['renderCase', 'mountCase', 'renderRecords', 'mountRecords', 'renderCaptures', 'mountCaptures', 'cases_countLine', 'cases_rowLine', 'cases_deleteText', 'records_create'];

const counts = (c = {}) => ({ captures: 0, complete: 0, pending: 0, failed: 0, quarantined: 0, fileRecords: 0, ...c });
const capture = (itemNo, over = {}) => ({ itemNo, note: '', addedAt: MADE, id: cap(itemNo), status: 'complete', url: `https://example.org/${itemNo}`, createdAt: MADE, completedAt: MADE, ...over });
const ownFile = (itemNo, over = {}) => ({
  itemNo, note: '', addedAt: MADE, id: rec(itemNo), suppliedBy: 'case owner', tool: 'webpage', pageUrl: 'https://x.com/NASA', seenAt: '2026-12-24T08:00:00.000Z', createdAt: MADE,
  files: [{ path: 'original/file-1.png', sha256: 'a'.repeat(64), bytes: 70 }], ...over,
});
const caseOf = (over = {}) => ({
  id: CASE, name: 'NASA on X', description: '', createdAt: MADE, updatedAt: MADE, counts: counts(), share: null, export: { bytes: 0, parts: [] }, captures: [], fileRecords: [], ...over,
});
const record = (n, over = {}) => ({
  id: rec(n), createdAt: MADE, tool: 'webpage', pageUrl: 'https://x.com/NASA', seenAt: null, note: null, cases: [],
  files: [{ path: 'original/file-1.png', sha256: 'a'.repeat(64), bytes: 70 }], ...over,
});

function open(answers, hash) {
  const document = miniDocument();
  const sent = [];
  const timers = [];
  const location = { hash };
  const request = (path, options = {}) => {
    const method = options.method ?? 'GET';
    sent.push([method, path, ...(options.body ? [JSON.parse(options.body)] : [])]);
    let answer = answers[`${method} ${path.split('?')[0]}`];
    if (Array.isArray(answer?.[0])) answer = answer.length > 1 ? answer.shift() : answer[0];
    const [status, data] = answer ?? [404, {}];
    return Promise.resolve({ ok: status < 400, status, headers: new Headers(), json: () => Promise.resolve(data) });
  };
  const Option = function (text, value) {
    const el = document.createElement('option');
    el.textContent = text;
    el.value = value;
    return el;
  };
  // eslint-disable-next-line no-new-func
  const ui = new Function('document', 'location', 'window', 'request', 'setTimeout', 'setInterval', 'clearInterval', 'Option', `${SOURCE}
    apiFetch = request;
    _authMethod = 'session';
    _wrlUser = { tenantId: 'me' };
    return { ${EXPOSED.join(', ')} };`)(
    document, location, { addEventListener() {}, removeEventListener() {} }, request, (run) => timers.push(run), () => 0, () => {}, Option);
  const view = document.getElementById('view');
  return {
    ui, document, view, sent, location, timers,
    text: () => view.textContent,
    button: (label) => view.querySelectorAll('button').find((b) => b.textContent === label),
    link: (label) => view.querySelectorAll('a').find((a) => a.textContent === label),
    settle: async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); },
  };
}

async function openCase(shown, more = {}) {
  const page = open({ [`GET /v1/cases/${CASE}`]: [200, shown], ...more }, `#/cases/${CASE}`);
  page.ui.renderCase(CASE);
  page.ui.mountCase(CASE);
  await page.settle();
  return page;
}

async function openRecords(records, cases, hash = '#/records', more = {}) {
  const page = open({ 'GET /v1/records': [200, { data: records, next: null }], 'GET /v1/cases': [200, { data: cases }], ...more }, hash);
  page.ui.renderRecords();
  page.ui.mountRecords();
  await page.settle();
  return page;
}

describe('Find in this case', () => {
  it('shows the own files that match beside the captures', async () => {
    const all = caseOf({ counts: counts({ captures: 1, complete: 1, fileRecords: 2 }), captures: [capture(1)], fileRecords: [ownFile(2, { note: 'The logo' }), ownFile(3)] });
    const page = await openCase(all, {
      [`GET /v1/cases/${CASE}`]: [[200, all], [200, { ...all, captures: [], fileRecords: [ownFile(2, { note: 'The logo' })] }]],
    });
    const input = page.view.querySelectorAll('input').find((el) => el.id === 'case-find');
    input.value = 'logo';
    page.timers.length = 0;
    input.dispatch('input');
    page.timers.forEach((run) => run());
    await page.settle();
    expect(page.sent.at(-1)).toEqual(['GET', `/v1/cases/${CASE}?q=logo`]);
    expect(page.view.querySelectorAll('li').filter((li) => !li.hidden).map((li) => li.querySelector('.cases-no').textContent)).toEqual(['2']);
    expect(page.text()).toContain('1 of 3 items matches.');
  });
});

describe('the counts', () => {
  const { ui } = open({}, '');
  it('name the files of the account apart from the captures', () => {
    expect(ui.cases_countLine(counts({ captures: 2, complete: 2, fileRecords: 1 }))).toBe('2 captures: 2 complete. 1 record of your own files.');
    expect(ui.cases_countLine(counts({ fileRecords: 3 }))).toBe('No captures yet. 3 records of your own files.');
    expect(ui.cases_countLine(counts({ captures: 2, complete: 2 }))).toBe('2 captures: 2 complete.');
    expect(ui.cases_rowLine(counts({ captures: 1, fileRecords: 2 }))).toBe('1 capture. 2 records of your own files.');
    expect(ui.cases_deleteText(0, null, 2)).toBe('Delete this case? Your notes are deleted. The 2 file records stay in your account.');
    expect(ui.cases_deleteText(1, null, 1)).toBe('Delete this case? Your notes are deleted. The capture stays in your account. The file record stays in your account.');
  });
});

describe('the page of a case', () => {
  it('shows an own file at its place, with its own label and no word of a capture', async () => {
    const page = await openCase(caseOf({
      counts: counts({ captures: 2, complete: 2, fileRecords: 1 }), captures: [capture(1), capture(3)], fileRecords: [ownFile(2, { note: 'Shows the reply.' })],
    }));
    const rows = page.view.querySelectorAll('li');
    expect(rows.map((row) => row.querySelector('.cases-no').textContent)).toEqual(['3', '2', '1']);
    const row = rows[1];
    expect(row.className).toBe('cases-item cases-item--file');
    expect(row.querySelector('.badge--file').textContent).toBe('Your file');
    expect(row.textContent).toContain(NOTICE);
    expect(row.textContent).toContain('Saved web page: https://x.com/NASA');
    expect(row.textContent).toContain('Shows the reply.');
    expect(row.textContent).not.toMatch(/Captured|Complete|erified/);
    expect(row.querySelectorAll('a')).toEqual([]);
    expect(page.text()).toContain('Captures and your files');
  });

  it('edits the note and takes the file out of the case only', async () => {
    const path = `/v1/cases/${CASE}/records/${rec(1)}`;
    const page = await openCase(caseOf({ counts: counts({ fileRecords: 1 }), fileRecords: [ownFile(1, { tool: 'slack', pageUrl: null, seenAt: null })] }), {
      [`PATCH ${path}`]: [200, ownFile(1, { note: 'The thread.' })], [`DELETE ${path}`]: [204],
    });
    expect(page.text()).toContain('Slack export');
    page.button('Add note').click();
    page.document.getElementById('case-note-1').value = 'The thread.';
    page.button('Save note').click();
    await page.settle();
    expect(page.sent).toContainEqual(['PATCH', path, { note: 'The thread.' }]);
    expect(page.button('Edit note').getAttribute('aria-label')).toBe('Edit note, item 1');

    page.button('Remove').click();
    expect(page.text()).toContain('Remove this file record from the case? It stays under Your files.');
    page.view.querySelectorAll('.cases-remove-confirm')[0].click();
    await page.settle();
    expect(page.sent).toContainEqual(['DELETE', path]);
    expect(page.text()).toContain('This case has no captures yet');
  });

  it('leads to the form, and from a failed capture with its address', async () => {
    const page = await openCase(caseOf({ counts: counts({ captures: 1, failed: 1 }), captures: [capture(1, { status: 'failed', url: 'https://x.com/a?b=1', error: 'HTTP 403' })] }));
    expect(page.link('Add your own file').getAttribute('href')).toBe(`#/records?case=${CASE}`);
    expect(page.link('Sign my own screenshot or PDF').getAttribute('href')).toBe(`#/records?page=https%3A%2F%2Fx.com%2Fa%3Fb%3D1&case=${CASE}`);
    const empty = await openCase(caseOf());
    expect(empty.link('Add your own file')).toBeTruthy();
  });

  it('offers the report and the download for files alone', async () => {
    const page = await openCase(caseOf({
      counts: counts({ fileRecords: 1 }), fileRecords: [ownFile(1)],
      export: { bytes: 900, parts: [{ from: 1, to: 1, captures: 0, fileRecords: 1, bytes: 2000, url: 'https://api.test/export' }] },
    }));
    page.button('Make report').click();
    const make = page.view.querySelectorAll('button').filter((b) => b.textContent === 'Make report')[1];
    expect(make.hidden).toBe(false);
    page.button('Download bundles').click();
    expect(page.text()).toContain('WRL has no copy of your own files, so the download holds only their signature files.');
  });

  it('says before sharing what the page shows of the own files', async () => {
    const page = await openCase(caseOf({ counts: counts({ fileRecords: 1 }), fileRecords: [ownFile(1)] }));
    page.button('Share').click();
    expect(page.text()).toContain('It also lists your own files: what they are, the page address and time you entered, their size and hash. The files are not on it.');
  });
});

describe('the form of Your files', () => {
  it('offers the cases, and starts with the one the address names', async () => {
    const page = await openRecords([], [caseOf(), caseOf({ id: OTHER, name: 'Other' })], `#/records?page=https%3A%2F%2Fx.com%2Fa&case=${OTHER}`);
    const select = page.document.getElementById('records-case');
    expect(select.querySelectorAll('option').map((o) => o.textContent)).toEqual(['No case', 'NASA on X', 'Other']);
    expect(select.value).toBe(OTHER);
    expect(page.document.getElementById('records-page').value).toBe('https://x.com/a');
    expect((await openRecords([], [])).document.getElementById('records-case')).toBeNull();
    // A case of someone else, or one that is gone, is not chosen in silence
    const gone = await openRecords([], [caseOf()], `#/records?case=${OTHER}`);
    expect(gone.document.getElementById('records-case').value).toBe('');
    expect(gone.text()).toContain('Case not found. The record goes into no case.');
  });

  it('sends the case with the record', async () => {
    const page = open({ 'POST /v1/records': [409, { detail: 'full' }] }, '#/records');
    await expect(page.ui.records_create('other', [new File(['a'], 'a.txt')], '', null, null, () => {}, CASE)).rejects.toThrow('full');
    expect(page.sent[0][2]).toMatchObject({ tool: 'other', caseId: CASE });
    await expect(page.ui.records_create('other', [new File(['a'], 'a.txt')], '', null, null, () => {}, null)).rejects.toThrow('full');
    expect(page.sent[1][2]).not.toHaveProperty('caseId');
  });
});

describe('the row of a record', () => {
  const inCase = record(1, { cases: [{ id: CASE, name: 'NASA on X', itemNo: 2 }] });

  it('names its cases, and asks before a deletion takes it out of them', async () => {
    const page = await openRecords([inCase], [caseOf()]);
    expect(page.link('NASA on X').getAttribute('href')).toBe(`#/cases/${CASE}`);
    expect(page.text()).toContain('In the case NASA on X, item 2');
    expect(page.button('Add to case')).toBeUndefined(); // it is in the only one
    page.button('Delete').click();
    expect(page.text()).toContain('Delete this record? It is item 2 of the case “NASA on X” and leaves the case too, with its note there.');
    expect((await openRecords([record(1)], [caseOf()])).text()).not.toContain('leaves the case');
  });

  it('adds the record to a case', async () => {
    const page = await openRecords([inCase], [caseOf(), caseOf({ id: OTHER, name: 'Other' })], '#/records', {
      [`POST /v1/cases/${OTHER}/records`]: [200, { added: 1, alreadyInCase: 0, notFound: [], counts: counts({ fileRecords: 1 }) }],
      [`GET /v1/records/${rec(1)}`]: [200, { ...inCase, cases: [...inCase.cases, { id: OTHER, name: 'Other', itemNo: 1 }] }],
    });
    const button = page.button('Add to case');
    expect(button.getAttribute('aria-label')).toMatch(/^Add to case, Web page, /);
    button.click();
    const select = page.view.querySelectorAll('select').at(-1);
    expect(select.querySelectorAll('option').map((o) => o.textContent)).toEqual(['Other']);
    page.button('Add').click();
    await page.settle();
    expect(page.sent).toContainEqual(['POST', `/v1/cases/${OTHER}/records`, { recordIds: [rec(1)] }]);
    expect(page.text()).toContain('In the cases NASA on X, item 2; Other, item 1');
    expect(page.button('Add to case')).toBeUndefined();
  });

  it('says why it was not added, and has no button without a case', async () => {
    const page = await openRecords([record(1)], [caseOf()], '#/records', { [`POST /v1/cases/${CASE}/records`]: [409, { detail: 'A case can hold 500 captures.' }] });
    page.button('Add to case').click();
    page.button('Add').click();
    await page.settle();
    expect(page.document.getElementById('records-list-status').textContent).toBe('A case can hold 500 captures.');
    expect((await openRecords([record(1)], [])).button('Add to case')).toBeUndefined();
  });
});
