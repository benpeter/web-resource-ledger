// tva
/**
 * Deleting a capture on its page in the dashboard (phase 0355): the question,
 * what it says about cases, schedules and links, and what the page shows after.
 */
import { describe, it, expect } from 'vitest';
import { AUTH_JS } from '../src/ui/ui-auth.js';
import { QUALIFIED_JS } from '../src/ui/ui-qualified.js';
import { SCHEDULES_JS } from '../src/ui/ui-schedules.js';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { CASES_JS } from '../src/ui/ui-cases.js';
import { EXHIBITS_JS } from '../src/ui/ui-exhibits.js';
import { POLL_JS } from '../src/ui/ui-poll.js';
import { SUBMIT_VIEW_JS } from '../src/ui/ui-submit.js';
import { DETAIL_VIEW_JS } from '../src/ui/ui-detail.js';
import { miniDocument } from './mini-dom.js';

const ID = 'cap_' + '1'.repeat(32);
const HASH = 'sha256:' + 'b'.repeat(64);
const FILE_HASH = 'sha256:' + 'd'.repeat(64);
const SOURCE = [AUTH_JS, QUALIFIED_JS, SCHEDULES_JS, SITES_JS, CASES_JS, EXHIBITS_JS, POLL_JS, SUBMIT_VIEW_JS, DETAIL_VIEW_JS].join('\n');
const CAPTURE = {
  id: ID, status: 'complete', url: 'https://shop.example.com/team/anna-schmidt', createdAt: '2026-12-24T09:01:00.000Z', completedAt: '2026-12-24T09:02:00.000Z',
  warnings: [], artifacts: { screenshot: 's', html: 'h', text: 't' }, wacz: { url: 'w', size: 4, bundleHash: HASH },
};
const DELETED = { status: 410, title: 'Gone', detail: '', id: ID, completedAt: CAPTURE.completedAt, deletedAt: '2026-12-25T10:00:00.000Z', bundleHash: HASH, waczSha256: FILE_HASH };
const caseOf = (name) => ({ id: 'case_' + name.repeat(32).slice(0, 32), name });

async function open(answers) {
  const document = miniDocument();
  const sent = [];
  const request = (path, options = {}) => {
    const method = options.method ?? 'GET';
    sent.push(`${method} ${path}`);
    let answer = answers[`${method} ${path}`];
    if (Array.isArray(answer?.[0])) answer = answer.length > 1 ? answer.shift() : answer[0];
    if (!answer) return Promise.reject(new TypeError('Failed to fetch'));
    const [status, data] = answer;
    return Promise.resolve({ ok: status < 400, status, headers: new Headers(), json: () => Promise.resolve(data) });
  };
  // eslint-disable-next-line no-new-func
  const ui = new Function('document', 'location', 'window', 'request', 'setTimeout', 'setInterval', 'clearInterval', `${SOURCE}
    apiFetch = request;
    _authMethod = 'session';
    return { renderDetail, mountDetail };`)(
    document, { hash: `#/captures/${ID}` }, { addEventListener() {} }, request, () => 0, () => 0, () => {});
  const view = document.getElementById('view');
  const page = {
    document, view, sent,
    text: () => view.textContent,
    button: (label) => view.querySelectorAll('button').find((b) => b.textContent === label),
    question: () => view.querySelectorAll('[role="group"]').find((el) => el.getAttribute('aria-label') === 'Delete this capture'),
    settle: async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); },
    async press(label) { page.button(label).click(); await page.settle(); },
  };
  ui.renderDetail(ID);
  ui.mountDetail(ID);
  await page.settle();
  return page;
}

const answers = (cases = [], over = {}) => ({
  [`GET /v1/captures/${ID}`]: [[200, CAPTURE], [410, DELETED]],
  [`GET /v1/cases?capture_id=${ID}`]: [200, { data: cases }],
  'GET /v1/cases': [200, { data: cases }],
  [`DELETE /v1/captures/${ID}`]: [204, null],
  ...over,
});

describe('Delete on the page of a capture', () => {
  it('asks first, and says what goes, that it is final and what a link shows then', async () => {
    const page = await open(answers());
    expect(page.question().hidden).toBe(true);
    await page.press('Delete');
    expect(page.question().hidden).toBe(false);
    expect(page.question().textContent).toContain('WRL deletes the screenshot, the HTML, the text and the signed file. This can\u2019t be undone. If you may need the capture later, download the WACZ archive first.');
    expect(page.question().textContent).toContain('Links to it stop working. They say that its owner deleted it, with its ID, its time and its hashes, but not the address of the page.');
    expect(page.question().textContent).not.toContain('case');
    // Pressing Enter twice does not delete
    expect(page.document.activeElement).toBe(page.button('Cancel'));
    expect(page.sent.filter((line) => line.startsWith('DELETE'))).toEqual([]);

    await page.press('Cancel');
    expect(page.question().hidden).toBe(true);
    expect(page.document.activeElement).toBe(page.button('Delete'));
  });

  it('names the cases that lose it', async () => {
    let page = await open(answers([caseOf('Northwind')]));
    await page.press('Delete');
    expect(page.question().textContent).toContain('It is in the case \u201cNorthwind\u201d and leaves it too, with its note there.');
    page = await open(answers([caseOf('Northwind'), caseOf('Shop X')]));
    await page.press('Delete');
    expect(page.question().textContent).toContain('It is in 2 cases, \u201cNorthwind\u201d and \u201cShop X\u201d, and leaves them too, with its notes there.');
  });

  it('says so when it can not read the cases', async () => {
    const page = await open(answers([], { [`GET /v1/cases?capture_id=${ID}`]: [500, {}] }));
    await page.press('Delete');
    expect(page.question().textContent).toContain('If it is in a case, it leaves the case too, with its note there.');
  });

  it('says that a schedule goes on capturing the page', async () => {
    const page = await open(answers([], { [`GET /v1/captures/${ID}`]: [200, { ...CAPTURE, scheduleId: 'sch_' + 'c'.repeat(32) }] }));
    await page.press('Delete');
    expect(page.question().textContent).toContain('The schedule that made it goes on capturing the page.');
  });

  it('deletes, and shows what stays', async () => {
    const page = await open(answers());
    await page.press('Delete');
    await page.press('Delete capture');
    expect(page.sent.filter((line) => line.startsWith('DELETE'))).toEqual([`DELETE /v1/captures/${ID}`]);
    expect(page.text()).toContain('This capture was deleted');
    for (const kept of [ID, HASH, FILE_HASH, 'Dec 24, 2026']) expect(page.text()).toContain(kept);
    expect(page.text()).not.toContain('shop.example.com');
    expect(page.document.activeElement.textContent).toBe('This capture was deleted');
    expect(page.button('Delete')).toBeUndefined();
  });

  it('keeps the capture on the page and says why when it was not deleted', async () => {
    const page = await open(answers([], { [`DELETE /v1/captures/${ID}`]: [409, { detail: 'The crawl is still running.' }] }));
    await page.press('Delete');
    await page.press('Delete capture');
    expect(page.view.querySelectorAll('[role="alert"]').map((el) => el.textContent)).toContain('The capture was not deleted. The crawl is still running.');
    expect(page.button('Delete capture').disabled).toBe(false);
    expect(page.text()).toContain('shop.example.com');
  });

  it('is there for a failed capture, which has no files', async () => {
    const page = await open(answers([], {
      [`GET /v1/captures/${ID}`]: [404, {}],
      [`GET /v1/captures/${ID}/status`]: [200, { id: ID, status: 'failed', url: CAPTURE.url, createdAt: CAPTURE.createdAt, failedAt: CAPTURE.completedAt, error: 'Refused' }],
    }));
    await page.press('Delete');
    expect(page.question().textContent).toContain('WRL deletes the address of the page and the error. This can\u2019t be undone.');
    expect(page.question().textContent).not.toContain('screenshot');
  });

  it('is not there for a capture that a security check closed', async () => {
    const page = await open(answers([], { [`GET /v1/captures/${ID}`]: [200, { ...CAPTURE, status: 'quarantined', artifacts: undefined, wacz: undefined }] }));
    expect(page.text()).toContain('shop.example.com');
    expect(page.button('Delete')).toBeUndefined();
  });
});
