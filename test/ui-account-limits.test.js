// tva
// What the dashboard says before somebody tries (phase 0353): with a key that can't
// capture there is no capture form and one sentence says why, and the Sites page says
// how many sites are set up before the form reads a sitemap.

import { describe, it, expect } from 'vitest';
import { htmlDashboard } from '../src/ui/ui-shell.js';
import { miniDocument } from './mini-dom.js';

const LOOK_ONLY = 'You can look at this account, but not capture.';
const NO_CAPTURES = { data: [], pagination: { total: 0, offset: 0, limit: 100, hasMore: false } };
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((resolve) => { setTimeout(resolve, 0); }); };

/** The whole script on a small DOM, signed in with a session or with a stored key. */
async function boot({ hash = '#/captures', stored = {}, answers = {} } = {}) {
  const document = miniDocument();
  document.body.textContent = '';
  const app = document.createElement('div');
  app.id = 'app';
  document.body.appendChild(app);
  const requests = [];
  const storage = new Map(Object.entries(stored));
  const session = stored.wrl_api_key || answers.signedOut
    ? { authenticated: false }
    : { authenticated: true, user: { githubLogin: 'ada', tenantId: 't1', tosAcceptedAt: '2026-12-01T00:00:00.000Z' } };
  const all = { '/auth/session': session, '/v1/captures': NO_CAPTURES, '/v1/crawls': { data: [], next: null }, '/v1/cases': { data: [] }, ...answers };
  const fetchStub = (path, options = {}) => {
    requests.push(`${options.method ?? 'GET'} ${path}`);
    const answer = all[path] ?? all[path.split('?')[0]];
    if (answer === undefined) return new Promise(() => {});
    return Promise.resolve(answer instanceof Response ? answer.clone() : Response.json(answer));
  };
  const listeners = {};
  const location = { hash, search: '', pathname: '/ui', replace(to) { this.hash = to; } };
  const script = (await htmlDashboard().text()).split('<script>')[1].split('</script>')[0];
  // eslint-disable-next-line no-new-func
  new Function('document', 'window', 'location', 'history', 'sessionStorage', 'localStorage', 'fetch', 'setTimeout', 'setInterval', 'clearInterval', script)(
    document, { addEventListener: (type, fn) => { listeners[type] = fn; }, history: { state: null, replaceState() {} }, scrollTo() {} }, location, { replaceState() {} },
    { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)), removeItem: (key) => storage.delete(key) },
    { getItem: () => null, setItem() {} }, fetchStub, () => 0, () => 0, () => {},
  );
  await settle();
  const find = (selector, text) => app.querySelectorAll(selector).find((el) => el.textContent === text);
  return {
    app, document, requests, storage,
    text: () => app.textContent,
    button: (text) => find('button', text) ?? find('summary', text),
    link: (text) => find('a', text),
    async go(to) { location.hash = to; listeners.hashchange(); await settle(); },
    settle,
  };
}

describe('a key that can only read', () => {
  const stored = { wrl_api_key: 'wrl_live_x', wrl_api_key_scopes: 'read' };

  it('gets no forms that capture, and the reason on every page', async () => {
    const page = await boot({ stored, answers: { '/v1/sites': { data: [], used: 0, limit: 10 } } });
    expect(page.text()).toContain(LOOK_ONLY);
    expect(page.document.getElementById('capture-form')).toBeFalsy();
    await page.go('#/crawls');
    expect(page.text()).toContain(LOOK_ONLY);
    expect(page.button('New crawl')).toBeUndefined();
    await page.go('#/sites');
    expect(page.text()).toContain(LOOK_ONLY);
    expect(page.button('Add a site')).toBeUndefined();
  });

  it('still shows the captures', async () => {
    const capture = { id: 'cap_' + 'a'.repeat(32), status: 'complete', url: 'https://example.com/1', createdAt: '2026-12-24T09:01:00.000Z', completedAt: '2026-12-24T09:02:00.000Z' };
    const page = await boot({ stored, answers: { '/v1/captures': { data: [capture], pagination: { total: 1, offset: 0, limit: 100, hasMore: false } } } });
    expect(page.text()).toContain('example.com/1');
  });

  it('is told apart at the sign-in', async () => {
    const page = await boot({ answers: { signedOut: true, '/v1/account/usage': { keyScopes: ['read'] } } });
    const input = page.app.querySelectorAll('input').find((el) => el.type === 'password');
    input.value = 'wrl_live_y';
    page.app.querySelectorAll('form').at(-1).dispatch('submit');
    await page.settle();
    expect(page.storage.get('wrl_api_key_scopes')).toBe('read');
    expect(page.text()).toContain(LOOK_ONLY);
  });
});

describe('a key that can capture, and a browser session', () => {
  it.each([
    ['a session', {}],
    ['a key', { wrl_api_key: 'wrl_live_x', wrl_api_key_scopes: 'capture,read' }],
    ['a key from before the scopes were kept', { wrl_api_key: 'wrl_live_x' }],
  ])('get the form: %s', async (_name, stored) => {
    const page = await boot({ stored });
    expect(page.text()).not.toContain(LOOK_ONLY);
    expect(page.document.getElementById('capture-form')).toBeTruthy();
  });
});

describe('the Sites page', () => {
  const site = (host, keptCurrent = { onPublish: false, dailyCheck: true }) => ({
    host, pages: 1, captures: 1, capturedPages: 1, sitemapPages: null, lastCaptureAt: null, keptCurrent, attention: keptCurrent ? 0 : null, ownership: null,
  });
  const open = (used, limit) => boot({ hash: '#/sites', answers: { '/v1/sites': { data: [site('one.example'), site('seen.example', null)], used, limit } } });
  const room = (page) => page.document.getElementById('sites-room').textContent;

  async function add(page, host) {
    page.document.getElementById('sites-add-host').value = host;
    page.app.querySelectorAll('form').find((f) => f.className === 'sites-add__form').dispatch('submit');
    await page.settle();
    return page.app.querySelector('.sites-add__status').textContent;
  }

  it('says how many sites are set up, before the form', async () => {
    const page = await open(7, 10);
    expect(room(page)).toBe('7 of 10 sites are set up. With a payment method you can set up 100.');
    const text = page.text();
    expect(text.indexOf('7 of 10 sites')).toBeLessThan(text.indexOf('Enter your website'));
    expect(room(await open(12, 100))).toBe('12 of 100 sites are set up.');
    expect(room(await open(0, 10))).toBe('');
  });

  it('refuses the 11th site before it reads a sitemap, and says what to do', async () => {
    const page = await open(10, 10);
    expect(room(page)).toBe('10 of 10 sites are set up. To add another one, add a payment method under Billing for up to 100 sites, or choose "Stop keeping it current" in the Settings of one you no longer need.');
    expect(page.link('Billing')).toBeDefined();
    expect(await add(page, 'https://new.example/shop')).toBe('new.example was not added: 10 of 10 sites are set up.');
    expect(page.requests.filter((r) => r.includes('sitemap'))).toEqual([]);
    // A site that is set up can be looked at, as before
    await add(page, 'one.example');
    expect(page.requests).toContain('POST /v1/sites/one.example/sitemap');
  });

  it('has no plan to offer at 100', async () => {
    const page = await open(100, 100);
    expect(room(page)).toBe('100 of 100 sites are set up. To add another one, choose "Stop keeping it current" in the Settings of one you no longer need.');
  });
});
