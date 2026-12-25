// tva
/**
 * "Download everything" and "Delete account" in Settings (phase 0356), and the
 * notice on every page while the 30 days run.
 */
import { describe, it, expect } from 'vitest';
import { AUTH_JS } from '../src/ui/ui-auth.js';
import { SETTINGS_JS } from '../src/ui/ui-settings.js';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { CASES_JS } from '../src/ui/ui-cases.js';
import { LEAVE_JS } from '../src/ui/ui-leave.js';
import { miniDocument } from './mini-dom.js';

const SOURCE = [AUTH_JS, SETTINGS_JS, SITES_JS, CASES_JS, LEAVE_JS].join('\n');
const DELETES_AT = '2027-01-24T14:40:00.000Z';
const PLAN = {
  captures: 700, fileRecords: 2, bytes: 612_000_000,
  parts: [
    { from: 1, to: 500, captures: 498, fileRecords: 0, firstAt: '2026-05-03T09:00:00.000Z', lastAt: '2026-11-01T09:00:00.000Z', bytes: 498_000_000, url: '/v1/account/export/bundles?from=a&to=b&first=1' },
    { from: 501, to: 702, captures: 200, fileRecords: 2, firstAt: '2026-11-01T10:00:00.000Z', lastAt: '2026-12-24T09:00:00.000Z', bytes: 114_000_000, url: '/v1/account/export/bundles?from=c&to=d&first=501&files=1' },
  ],
};

function start(answers = {}, user = {}) {
  const document = miniDocument();
  const app = document.createElement('div');
  app.id = 'app';
  document.body.appendChild(app);
  const sent = [];
  const request = (path, options = {}) => {
    const line = `${options.method ?? 'GET'} ${path}`;
    sent.push(options.body ? `${line} ${options.body}` : line);
    if (!answers[line]) return Promise.reject(new TypeError('Failed to fetch'));
    const [status, data] = answers[line];
    return Promise.resolve({ ok: status < 400, status, headers: new Headers(), json: () => Promise.resolve(data) });
  };
  // eslint-disable-next-line no-new-func
  const ui = new Function('document', 'location', 'window', 'request', 'setTimeout', 'USER', `${SOURCE}
    apiFetch = request;
    _authMethod = 'session';
    _wrlUser = USER;
    function route() {
      var view = document.getElementById('view');
      view.textContent = '';
      leave_settings(view);
    }
    return { renderAppShell, user: function() { return _wrlUser; } };`)(
    document, { hash: '#/settings' }, { addEventListener() {} }, request, () => 0,
    { githubLogin: 'testuser', tenantId: 'gh-1', tosAcceptedAt: 'x', ...user });
  document.getElementById('view').remove?.();
  ui.renderAppShell();
  const page = {
    document, app, sent, ui,
    text: () => app.textContent,
    button: (label) => app.querySelectorAll('button').find((b) => b.textContent === label && !b.hidden),
    links: () => app.querySelectorAll('a').filter((a) => String(a.href).startsWith('/v1/account/export')),
    banner: () => document.getElementById('leave-banner'),
    settle: async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); },
    async press(label) { page.button(label).click(); await page.settle(); },
  };
  return page;
}

describe('Download everything', () => {
  it('links the two lists as downloads', () => {
    const page = start();
    expect(page.links().map((a) => a.href)).toEqual(['/v1/account/export/list.csv', '/v1/account/export/list.json']);
    for (const link of page.links()) expect(link.getAttribute('download')).toBe('');
  });

  it('lists the signed files in parts, with the captures, the dates and the size of each', async () => {
    const page = start({ 'GET /v1/account/export': [200, PLAN] });
    await page.press('Show signed files');
    expect(page.text()).toContain('The signed files (WACZ) of this account, 612 MB in 2 files.');
    const [, , first, second] = page.links();
    expect(first.textContent).toBe('Items 1 to 500, May 3, 2026 to Nov 1, 2026 (498 MB)');
    expect(second.textContent).toBe('Items 501 to 702, Nov 1, 2026 to Dec 24, 2026 (114 MB)');
    expect(page.text()).toContain('WRL has no copy of your own files, so the last file holds only their signature files.');
    expect(page.text()).toContain('If a download stops, start that file again.');
    expect(page.document.activeElement).toBe(first);
  });

  it('says when there are none, and when the list can not be read', async () => {
    let page = start({ 'GET /v1/account/export': [200, { captures: 0, fileRecords: 0, bytes: 0, parts: [] }] });
    await page.press('Show signed files');
    expect(page.text()).toContain('This account has no signed files yet.');
    page = start({ 'GET /v1/account/export': [500, { detail: 'Internal error' }] });
    await page.press('Show signed files');
    expect(page.app.querySelectorAll('[role="alert"]').map((el) => el.textContent).join('')).toContain('WRL could not list the files. Try again.');
    expect(page.button('Show signed files').disabled).toBe(false);
  });
});

describe('Delete account', () => {
  it('says what happens and wants the name of the account before it sends anything', async () => {
    const page = start({ 'POST /v1/account/deletion': [200, { deletionRequestedAt: 'x', deletesAt: DELETES_AT, emailTo: 'anna@example.com' }] });
    expect(page.banner()).toBeNull();
    await page.press('Delete account');
    expect(page.text()).toContain('WRL makes no new captures from now on, and your schedules stop.');
    expect(page.text()).toContain('For 30 days you can sign in, download everything, and take this back.');
    expect(page.text()).toContain('After that WRL deletes the account with all captures, cases, file records and API keys. Links you gave to others stop working. This can\u2019t be undone.');
    const input = page.document.getElementById('leave-confirm');
    expect(page.document.activeElement).toBe(input);
    expect(page.text()).toContain('Type testuser to confirm');

    await page.press('Delete in 30 days');
    expect(page.sent).toEqual([]);
    expect(page.document.getElementById('leave-problem').textContent).toBe('Type testuser to confirm.');

    input.value = ' TestUser ';
    await page.press('Delete in 30 days');
    expect(page.sent).toEqual(['POST /v1/account/deletion {"confirm":"TestUser"}']);
    expect(page.ui.user().deletesAt).toBe(DELETES_AT);
    expect(page.banner().textContent).toContain('WRL deletes this account on Jan 24, 2027.');
    expect(page.document.activeElement).toBe(page.banner());
    expect(page.text()).toContain('WRL sent the date to anna@example.com.');
    expect(page.document.getElementById('leave-confirm')).toBeNull();
  });

  it('goes back with Cancel, and shows why it did not work', async () => {
    const page = start({ 'POST /v1/account/deletion': [500, { detail: 'Internal error' }] });
    await page.press('Delete account');
    await page.press('Cancel');
    expect(page.document.activeElement).toBe(page.button('Delete account'));
    await page.press('Delete account');
    page.document.getElementById('leave-confirm').value = 'testuser';
    await page.press('Delete in 30 days');
    expect(page.document.getElementById('leave-problem').textContent).toBe('The account was not deleted. Internal error');
    expect(page.banner()).toBeNull();
  });

  it('asks for the email address after an email sign-in', async () => {
    const page = start({}, { githubLogin: null, email: 'anna@example.com', displayName: 'anna@example.com' });
    await page.press('Delete account');
    expect(page.text()).toContain('Type anna@example.com to confirm');
  });
});

describe('the notice while the 30 days run', () => {
  it('is on every page, with the way back', async () => {
    const page = start({ 'DELETE /v1/account/deletion': [200, { deletionRequestedAt: null }] }, { deletesAt: DELETES_AT });
    expect(page.banner().textContent).toContain('WRL deletes this account on Jan 24, 2027. Until then you can download everything, but WRL makes no new captures.');
    expect(page.button('Delete account')).toBeUndefined();

    await page.press('Keep account');
    expect(page.sent).toEqual(['DELETE /v1/account/deletion']);
    expect(page.ui.user().deletesAt).toBeUndefined();
    expect(page.banner().textContent).toBe('You keep the account. Captures and schedules work again.');
    expect(page.document.activeElement).toBe(page.banner());
    expect(page.button('Delete account')).toBeDefined();
  });

  it('stays, with the reason, when it is too late', async () => {
    const page = start({ 'DELETE /v1/account/deletion': [409, { detail: 'The 30 days are over. WRL is deleting this account.' }] }, { deletesAt: DELETES_AT });
    await page.press('Keep account');
    expect(page.banner().textContent).toContain('The 30 days are over. WRL is deleting this account.');
    expect(page.button('Keep account').disabled).toBe(false);
  });
});
