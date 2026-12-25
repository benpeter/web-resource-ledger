// tva
/**
 * The Captures page and the page of one capture on a small DOM (mini-dom.js),
 * with a browser history, a rate limiter's answers and timers that a test runs.
 */

import { AUTH_JS } from '../src/ui/ui-auth.js';
import { QUALIFIED_JS } from '../src/ui/ui-qualified.js';
import { SCHEDULES_JS } from '../src/ui/ui-schedules.js';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { CASES_JS } from '../src/ui/ui-cases.js';
import { MANY_JS } from '../src/ui/ui-many.js';
import { POLL_JS } from '../src/ui/ui-poll.js';
import { SUBMIT_VIEW_JS } from '../src/ui/ui-submit.js';
import { DETAIL_VIEW_JS } from '../src/ui/ui-detail.js';
import { miniDocument } from './mini-dom.js';

const SOURCE = [AUTH_JS, QUALIFIED_JS, SCHEDULES_JS, SITES_JS, CASES_JS, MANY_JS, POLL_JS, SUBMIT_VIEW_JS, DETAIL_VIEW_JS].join('\n');
export const SCHEDULE = 'sch_' + 'd'.repeat(32);
export const CASE = 'case_' + 'c'.repeat(32);
export const id = (n) => 'cap_' + String(n).padStart(32, '0');
export const capture = (n, over = {}) => ({ id: id(n), status: 'complete', url: `https://example.com/${n}`, createdAt: '2026-12-24T09:01:00.000Z', completedAt: '2026-12-24T09:02:00.000Z', ...over });

/** An account with `count` captures, the way the API pages through them. */
export const account = (count, rows = Array.from({ length: count }, (_, i) => capture(count - i))) => (path) => {
  const q = new URLSearchParams(path.split('?')[1]);
  const offset = Number(q.get('offset') ?? 0);
  const limit = Number(q.get('limit'));
  const data = rows.slice(offset, offset + limit);
  return [200, { data, pagination: { total: rows.length, offset, limit, hasMore: offset + data.length < rows.length } }];
};

/**
 * The views with a browser history. `lists` answers GET /v1/captures: a function
 * of the path, or a list of them for one request after the other. `stored` is a
 * Map in place of localStorage (without one it is blocked), `history` answers
 * the history of a page.
 */
export function open(lists, hash = '#/captures', { sites = [], stored = null, tenant = null, history: pageHistory = null } = {}) {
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
  const localStorage = {
    getItem: (key) => { if (stored === null) throw new Error('blocked'); return stored.get(key) ?? null; },
    setItem: (key, value) => { if (stored === null) throw new Error('blocked'); stored.set(key, value); },
  };
  const window = { addEventListener() {}, history, scrollY: 0, scrollTo(_, y) { this.scrollY = y; } };
  const queue = Array.isArray(lists) ? [...lists] : null;
  const request = (path, options = {}) => {
    sent.push([options.method ?? 'GET', path]);
    let answer;
    if (path.startsWith('/v1/captures?')) answer = (queue ? (queue.length > 1 ? queue.shift() : queue[0]) : lists)(path);
    else if (path === '/v1/sites') answer = [200, { data: sites }];
    else if (path.includes('/history?url=')) answer = pageHistory(path);
    else if (path === '/v1/cases') answer = [200, { data: [] }];
    else if (path === '/v1/captures' && options.method === 'POST') answer = [202, { id: id(9999) }];
    if (!answer) return Promise.reject(new TypeError('Failed to fetch'));
    if (answer instanceof Promise) return answer;
    const [status, data, headers] = answer;
    return Promise.resolve({ ok: status < 400, status, headers: new Headers(headers), json: () => Promise.resolve(data) });
  };
  // eslint-disable-next-line no-new-func
  const ui = new Function('document', 'location', 'window', 'fetch', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'localStorage', `${SOURCE}
    _authMethod = 'session';
    _wrlUser = ${JSON.stringify(tenant && { tenantId: tenant })};
    return { renderCaptures, mountCaptures, submit_keepList, submit_filterFrom, submit_filterQuery, renderSites, mountSites, buildBackLink, updateCaptureItem, buildCompareSection };`)(
    document, location, window, request,
    (fn, ms) => { timers.set(++lastTimer, { fn, ms }); return lastTimer; }, () => 0, (n) => timers.delete(n), () => {}, localStorage,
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

export async function captures(...args) {
  const page = open(...args);
  await page.show();
  return page;
}

