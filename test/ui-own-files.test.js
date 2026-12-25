// tva
/**
 * What to do when a site refuses WRL (phase 0332): the user saves the page and
 * WRL signs the file. The offer is under the address box, in the list and on
 * the page of a failed capture, and opens "Your files" with the address filled
 * in. Runs the views with a small DOM and an API that answers from a table.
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
import { htmlDashboard } from '../src/ui/ui-shell.js';
import { miniDocument } from './mini-dom.js';

const CAP = 'cap_' + 'a'.repeat(32);
const NEXT = 'cap_' + 'b'.repeat(32);
const URL_X = 'https://x.com/NASA?a=1&b=2';
const OWN = 'Sign my own screenshot or PDF';
const OWN_HREF = '#/records?page=https%3A%2F%2Fx.com%2FNASA%3Fa%3D1%26b%3D2';
const REFUSED = "The site refused WRL's browser (HTTP 403)";
const TIMED_OUT = 'Page did not finish loading within 20 seconds. WRL tried 4 times.';
const SOURCE = [AUTH_JS, QUALIFIED_JS, SCHEDULES_JS, SITES_JS, POLL_JS, SETTINGS_JS, CASES_JS, MANY_JS, SUBMIT_VIEW_JS, DETAIL_VIEW_JS, RECORDS_JS].join('\n');
const EXPOSED = ['renderDetail', 'mountDetail', 'renderCaptures', 'mountCaptures', 'renderRecords', 'mountRecords', 'buildCaptureItem', 'detail_worthTryingAgain'];

function open(answers = {}, hash = '#/captures') {
  const document = miniDocument();
  const sent = [];
  const location = { hash };
  const request = (path, options = {}) => {
    const method = options.method ?? 'GET';
    sent.push([method, path, ...(options.body ? [JSON.parse(options.body)] : [])]);
    const [status, data] = answers[`${method} ${path.split('?')[0]}`] ?? [404, {}];
    return Promise.resolve({ ok: status < 400, status, headers: new Headers(), json: () => Promise.resolve(data) });
  };
  const Option = function (text, value) {
    const el = document.createElement('option');
    el.textContent = text;
    el.value = value;
    return el;
  };
  // eslint-disable-next-line no-new-func
  const ui = new Function('document', 'location', 'window', 'request', 'setInterval', 'clearInterval', 'Option', `${SOURCE}
    apiFetch = request;
    _authMethod = 'session';
    _wrlUser = { tenantId: 'me' };
    return { ${EXPOSED.join(', ')} };`)(
    document, location, { addEventListener() {}, removeEventListener() {} }, request, () => 0, () => {}, Option);
  const view = document.getElementById('view');
  return {
    ui, document, view, sent, location,
    text: () => view.textContent,
    button: (label) => view.querySelectorAll('button').find((b) => b.textContent === label),
    link: (label) => view.querySelectorAll('a').find((a) => a.textContent === label),
    settle: async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); },
  };
}

async function openFailed(status, more = {}) {
  const page = open({
    [`GET /v1/captures/${CAP}/status`]: [200, { id: CAP, status: 'failed', retryable: false, url: URL_X, createdAt: '2026-12-25T09:00:00.000Z', failedAt: '2026-12-25T09:01:00.000Z', ...status }],
    ...more,
  }, `#/captures/${CAP}`);
  page.ui.renderDetail(CAP);
  page.ui.mountDetail(CAP);
  await page.settle();
  return page;
}

describe('the page of a failed capture', () => {
  it('has the address, the reason and the way to a file of my own', async () => {
    const page = await openFailed({ error: REFUSED });
    expect(page.link(URL_X).href).toBe(URL_X);
    expect(page.text()).toContain(REFUSED);
    expect(page.text()).toContain('If the page opens in your own browser, save it there as a screenshot or PDF.');
    expect(page.link(OWN).href).toBe(OWN_HREF);
    expect(page.text().toLowerCase()).not.toContain('embed');
  });

  it('says what happened, in full', async () => {
    const long = 'The browser tab crashed on this page, often because the page needs too much memory. The files of this page add up to 272 MB. WRL tried 4 times.';
    const page = await openFailed({ error: long });
    expect(page.view.querySelectorAll('h2').map((h) => h.textContent)).toContain('What happened');
    expect(page.view.querySelectorAll('.alert--error').map((el) => el.textContent)).toEqual([long]);
  });

  it('offers another try only when that can help', async () => {
    expect((await openFailed({ error: REFUSED })).button('Try again')).toBeUndefined();
    expect((await openFailed({ error: TIMED_OUT })).button('Try again')).toBeDefined();
    const { ui } = open();
    expect(ui.detail_worthTryingAgain({ url: URL_X, error: 'WRL lost track of this capture before it finished.', retryable: true })).toBe(true);
    expect(ui.detail_worthTryingAgain({ url: URL_X, error: 'The capture failed 4 times without a recorded reason.' })).toBe(true);
    expect((await openFailed({ url: null, error: TIMED_OUT, retryable: true })).button('Try again')).toBeUndefined();
  });

  it('captures the page again and opens the new capture', async () => {
    const page = await openFailed({ error: TIMED_OUT }, { 'POST /v1/captures': [202, { id: NEXT }] });
    page.button('Try again').click();
    await page.settle();
    expect(page.sent.at(-1)).toEqual(['POST', '/v1/captures', { url: URL_X }]);
    expect(page.location.hash).toBe(`#/captures/${NEXT}`);
  });

  it('says why another try did not start', async () => {
    const page = await openFailed({ error: TIMED_OUT }, { 'POST /v1/captures': [422, { detail: 'Could not resolve hostname' }] });
    page.button('Try again').click();
    await page.settle();
    expect(page.text()).toContain('Could not resolve hostname');
    expect(page.button('Try again').disabled).toBe(false);
    expect(page.location.hash).toBe(`#/captures/${CAP}`);
  });
});

describe('the list', () => {
  it('leads from a failed capture to what you can do', () => {
    const { ui } = open();
    const failed = ui.buildCaptureItem({ id: CAP, status: 'failed', url: URL_X, error: REFUSED });
    expect(failed.textContent).toContain(REFUSED);
    expect(failed.textContent).toContain('See what you can do');
    // The row is a link already, so there is none inside it
    expect(failed.querySelectorAll('a')).toEqual([]);
    expect(ui.buildCaptureItem({ id: CAP, status: 'complete', url: URL_X }).textContent).not.toContain('See what you can do');
  });
});

describe('the address box', () => {
  it('offers a file of my own next to the note about a site', () => {
    const page = open();
    page.ui.renderCaptures();
    const input = page.document.getElementById('capture-url-input');
    const type = (text) => { input.value = text; input.dispatch('input'); };
    const offer = () => page.document.getElementById('capture-own-file');

    expect(offer().hidden).toBe(true);
    type('x.com/NASA?a=1&b=2');
    expect(page.document.getElementById('capture-site-note').textContent).toContain('X refuses');
    expect(offer().hidden).toBe(false);
    expect(page.link(OWN).href).toBe(OWN_HREF);
    type('https://example.com/');
    expect(offer().hidden).toBe(true);
  });
});

describe('the form under Your files', () => {
  const PNG = new File(['picture'], 'Bildschirmfoto Anna.png');
  const RECORD = {
    id: 'rec_' + '1'.repeat(32), createdAt: '2026-12-25T10:00:00.000Z', tool: 'webpage', pageUrl: URL_X, seenAt: null, note: null, cases: [],
    files: [{ path: 'original/file-1.png', sha256: '0'.repeat(64), bytes: 7 }],
    signatureFiles: { 'datapackage.json': '{}', 'datapackage-digest.json': '{}' },
  };
  const openForm = async (hash, answers) => {
    const page = open({ 'GET /v1/records': [200, { data: [RECORD], next: null }], ...answers }, hash);
    page.ui.renderRecords();
    page.ui.mountRecords();
    await page.settle();
    return page;
  };
  const by = (page, id) => page.document.getElementById(id);

  it('opens with the web page chosen and the address filled in', async () => {
    const page = await openForm(OWN_HREF);
    expect(by(page, 'records-app').value).toBe('webpage');
    expect(by(page, 'records-page').value).toBe(URL_X);
    expect(by(page, 'records-page-fields').hidden).toBe(false);
  });

  it('takes nothing else than a web address from the link', async () => {
    for (const hash of ['#/records?page=javascript%3Aalert(1)', '#/records?page=%E0%A4%A']) {
      const page = await openForm(hash);
      expect(by(page, 'records-app').value).toBe('webpage');
      expect(by(page, 'records-page').value).toBe('');
    }
  });

  it('asks for the address of a web page only', async () => {
    const page = await openForm('#/records');
    expect(by(page, 'records-page-fields').hidden).toBe(true);
    by(page, 'records-app').value = 'webpage';
    by(page, 'records-app').dispatch('change');
    expect(by(page, 'records-page-fields').hidden).toBe(false);
    by(page, 'records-app').value = 'slack';
    by(page, 'records-app').dispatch('change');
    expect(by(page, 'records-page-fields').hidden).toBe(true);
  });

  it('sends the address and the time with the hash, and no file name', async () => {
    const page = await openForm(OWN_HREF, { 'POST /v1/records': [201, RECORD] });
    by(page, 'records-files').files = [PNG];
    by(page, 'records-seen').value = '2026-12-25T10:30';
    page.view.querySelector('form').dispatch('submit');
    for (let i = 0; i < 20 && !page.text().includes('Record created'); i++) await new Promise((resolve) => { setTimeout(resolve, 5); });
    expect(page.text()).toContain('Record created');
    const [, , body] = page.sent.find(([method, path]) => method === 'POST' && path === '/v1/records');
    expect(body).toEqual({
      tool: 'webpage', pageUrl: URL_X, seenAt: new Date('2026-12-25T10:30').toISOString(),
      files: [{ sha256: expect.stringMatching(/^[a-f0-9]{64}$/), bytes: 7, extension: 'png' }],
    });
    expect(JSON.stringify(page.sent)).not.toContain('Anna');
  });

  it('stops at something that is no address', async () => {
    const page = await openForm('#/records?page=');
    by(page, 'records-files').files = [PNG];
    by(page, 'records-page').value = 'not an address';
    page.view.querySelector('form').dispatch('submit');
    await page.settle();
    expect(page.text()).toContain('Enter the address of the page, for example https://example.com/page, or leave it empty.');
    expect(page.sent.some(([method]) => method === 'POST')).toBe(false);
  });

  it('shows the address of a web page in the list as text', async () => {
    const page = await openForm('#/records');
    const row = by(page, 'records-list-body').querySelector('tr');
    expect(row.textContent).toContain('Web page');
    expect(row.textContent).toContain(URL_X);
    expect(row.querySelectorAll('a')).toEqual([]);
  });
});

describe('the name', () => {
  it('is Your files, and the dashboard still parses', async () => {
    const html = await htmlDashboard().text();
    // eslint-disable-next-line no-new-func
    expect(() => new Function(html.match(/<script>([\s\S]*)<\/script>/)[1])).not.toThrow();
    expect(html).toContain("'#/records', 'Your files'");
    expect(html).toContain("path.indexOf('/records?') === 0");
    expect(html.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '')).not.toMatch(/chat exports/i);
  });
});
