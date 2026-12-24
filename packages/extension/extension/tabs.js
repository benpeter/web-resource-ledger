// tva
// Capture the tabs of this window: first the list with the number, then how it
// goes. The run is in the address, so that a reload shows the same results.
import { createApi, verifyUrl } from './lib/api.js';
import { API } from './lib/config.js';
import { ask, byId, copy, el, localize, markSeen, showCaptures, watch } from './lib/page.js';
import { DEFAULT_PER_MINUTE, minutesToSend, summarize } from './lib/queue.js';
import { planTabs } from './lib/tab-plan.js';
import { count, reasonText, shortUrl, t, when } from './lib/text.js';

const SECTIONS = ['permission', 'choice', 'sign-in', 'progress'];
const selected = (new URLSearchParams(location.search).get('selected') ?? '').split(',').filter(Boolean).map(Number);
let run = location.hash.slice(1);
let state = {};
let free = null; // { limit, remaining } on the free plan

localize();

const showSection = (name) => SECTIONS.forEach((id) => { byId(id).hidden = id !== name; });
const boxes = () => [...byId('tabs').querySelectorAll('input')];
const ticked = () => boxes().filter((box) => box.checked);

async function choose() {
  run = '';
  history.replaceState(null, '', location.pathname + location.search);
  if (!state.account || state.queue?.needsKey) {
    showSection('sign-in');
    return;
  }
  if (!await chrome.permissions.contains({ permissions: ['tabs'] })) {
    showSection('permission');
    return;
  }
  const own = [chrome.runtime.getURL(''), `${API}/ui`];
  const tabs = (await chrome.tabs.query({ currentWindow: true })).filter((tab) => !own.some((start) => tab.url.startsWith(start)));
  const plan = planTabs(tabs, { selected, items: state.queue?.items ?? [], now: Date.now() });
  byId('tabs').replaceChildren(...plan.map(tabRow));
  byId('qualified').hidden = state.qualified !== true;
  showSection('choice');
  showNumbers();
  const usage = await createApi().usage(state.account.key);
  free = Number.isInteger(usage?.captures.limit) ? usage.captures : null;
  showNumbers();
}

function tabRow({ title, url, kind, checked, reason, suspect, capturedAt }) {
  const why = {
    ready: () => '',
    blocked: () => reasonText({ key: reason }),
    duplicate: () => t('tabDuplicate'),
    private: () => t('tabPrivate', [suspect]),
    recent: () => t('tabRecent', [when(capturedAt)]),
  }[kind]();
  return el('li', { className: `tab ${kind}` }, el('label', {},
    el('input', { type: 'checkbox', checked, disabled: kind === 'blocked', value: url, onchange: showNumbers }),
    el('span', { className: 'title' }, title || shortUrl(url)),
    el('span', { className: 'address', title: url }, shortUrl(url)),
    el('span', { className: 'why' }, why)));
}

function showNumbers() {
  const pages = ticked().length;
  const perMinute = state.queue?.perMinute ?? DEFAULT_PER_MINUTE;
  const minutes = minutesToSend(pages, perMinute);
  byId('start').textContent = count('captureNow', pages);
  byId('start').disabled = pages === 0;
  byId('time').textContent = minutes > 0 ? `${count('sendingTakes', minutes)} ${t('sendingPace', [String(perMinute)])}` : '';
  const missing = free ? pages - free.remaining : 0;
  byId('free').textContent = !free ? '' : `${t('freeLeft', [String(free.remaining), String(free.limit)])} ${missing > 0 ? count('freeMissing', missing) : ''}`;
  byId('free').className = missing > 0 ? 'warning' : '';
}

function showProgress() {
  const { queue = {} } = state;
  const items = (queue.items ?? []).filter((item) => item.run === run);
  const { total, waiting, running, done, failed, nextIn } = summarize({ ...queue, items }, Date.now());
  const sent = String(total - waiting);
  showSection('progress');
  byId('bar').max = total;
  byId('bar').value = done + failed;

  let message;
  if (queue.needsKey && waiting) message = t('keyRefused');
  else if (waiting) message = t('sentOf', [sent, String(total)]);
  else if (running) message = t('allSent', [sent, String(total)]);
  else message = failed ? t('finishedSome', [String(done), String(failed)]) : count('finished', done);
  if (byId('message').textContent !== message) byId('message').textContent = message;

  byId('next').textContent = nextIn && !queue.needsKey ? count('nextIn', nextIn) : '';
  byId('stop').hidden = waiting === 0;
  byId('copy-all').hidden = byId('copy-help').hidden = done === 0;
  byId('copy-all').classList.toggle('primary', !waiting && !running);
  byId('copy-all').onclick = ({ target }) => copy(target, items.filter((item) => item.state === 'done')
    .map((item) => `${item.url}\t${verifyUrl(item.captureId)}`).join('\n'));
  showCaptures(byId('results'), items);
}

byId('allow').onclick = async () => {
  if (await chrome.permissions.request({ permissions: ['tabs'] })) choose();
};
byId('settings').onclick = () => chrome.runtime.openOptionsPage();
const tick = (which) => () => {
  boxes().forEach((box) => { box.checked = which(box); });
  showNumbers();
};
// A link that looks private is ticked one by one, never with all the others.
byId('all').onclick = tick((box) => !box.closest('.blocked, .private, .duplicate'));
byId('none').onclick = tick(() => false);
byId('stop').onclick = () => ask('stop');
byId('again').onclick = choose;
byId('start').onclick = async () => {
  byId('start').disabled = true;
  run = crypto.randomUUID();
  await ask('capture', { urls: ticked().map((box) => box.value), run });
  history.replaceState(null, '', `#${run}`);
};

const hasRun = () => run && state.queue?.items.some((item) => item.run === run);
let known = null;
await watch(['account', 'queue', 'qualified'], async (next) => {
  state = next;
  if (hasRun()) {
    showProgress();
    markSeen();
  } else if (known !== state.account?.key) {
    await choose();
  }
  known = state.account?.key;
});
setInterval(() => { if (hasRun()) showProgress(); }, 1000);
