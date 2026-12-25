// tva
/**
 * The dashboard in a unit test: its whole script, routes included, with a small
 * DOM, a clock of its own and an API that answers from a table.
 */
import { htmlDashboard } from '../src/ui/ui-shell.js';
import { miniDocument } from './mini-dom.js';

const MADE = '2026-12-25T09:00:00.000Z';

const script = (await htmlDashboard().text()).match(/<script>([\s\S]*)<\/script>/)[1].trim();
const BOOT = /bootApp\(\);\s*\}\(\)\);$/;

/** The dashboard at an address. answers: 'METHOD /path' to [status, body], or a list of them, one per request. */
export async function openDashboard(hash, answers = {}) {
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
    return Promise.resolve({ ok: status < 400, status, headers: new Headers(), json: () => Promise.resolve(data), text: () => Promise.resolve(data), blob: () => Promise.resolve(data) });
  };
  const Option = function (text, value) { const el = document.createElement('option'); el.textContent = text; el.value = value; return el; };

  if (!BOOT.test(script)) throw new Error('The dashboard no longer starts with bootApp()');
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
