// tva
import { dashboardUrl } from './lib/api.js';
import { announce, ask, byId, localize, markSeen, showCaptures, watch } from './lib/page.js';
import { summarize } from './lib/queue.js';
import { count, reasonText, shortUrl, t } from './lib/text.js';
import { checkUrl } from './lib/url-check.js';

localize();
// Without the `tabs` permission only the active tab has an address (activeTab).
const tabs = await chrome.tabs.query({ currentWindow: true });
const selected = tabs.filter((tab) => tab.highlighted);

// A right-click or shortcut that needs an answer first, see captureOrAsk().
const { question } = await chrome.storage.session.get('question');
await chrome.storage.session.remove('question');

const address = question ? question.url : tabs.find((tab) => tab.active)?.url;
// Chrome keeps the address of its own pages and of local files to itself.
const check = address ? checkUrl(address) : { ok: false, reason: 'urlHidden' };
const run = crypto.randomUUID();
let state = {};

byId('page-heading').textContent = question?.link ? t('thisLink') : t('thisPage');
if (address) {
  byId('address').textContent = shortUrl(address);
  byId('address').title = address;
}
byId('all').href = dashboardUrl();

function showPage() {
  const { account, queue = {}, qualified } = state;
  const connected = account && !queue.needsKey;
  const mine = queue.items?.find((item) => item.run === run);
  const canCapture = connected && check.ok && !mine;

  let message = '';
  if (!account) message = t('signInFirst');
  else if (queue.needsKey) message = t('keyRefused');
  else if (!check.ok) message = t('cannotCapture', [reasonText({ key: check.reason })]);
  else if (mine) message = { done: t('pageDone'), failed: t('pageFailed') }[mine.state] ?? t('pageCapturing');
  else if (check.suspect) message = t('looksPrivate', [check.suspect]);
  // Written only when it changes: a screen reader reads every write.
  if (byId('message').textContent !== message) byId('message').textContent = message;
  byId('message').className = canCapture && check.suspect ? 'warning' : '';

  byId('capture').hidden = !canCapture;
  byId('capture').textContent = check.suspect ? t('captureAnyway') : (question?.link ? t('captureLink') : t('capturePage'));
  byId('capture').classList.toggle('primary', !check.suspect);
  byId('cancel').hidden = !(canCapture && check.suspect);
  byId('sign-in').hidden = Boolean(connected);
  byId('note').hidden = !canCapture;
  byId('qualified').hidden = !(canCapture && qualified === true);
  // Chrome can't show the tabs page in an Incognito window.
  byId('tabs').hidden = !connected || Boolean(question) || tabs.length < 2 || tabs[0].incognito;
}

function showList() {
  const { queue = {} } = state;
  const { items = [] } = queue;
  byId('captures').hidden = items.length === 0;
  showCaptures(byId('recent'), items.toReversed());
  byId('clear').hidden = !items.some((item) => item.doneAt);
  showWaiting();
}

function showWaiting() {
  const { waiting, nextIn } = summarize(state.queue ?? {}, Date.now());
  byId('waiting').hidden = waiting === 0;
  byId('waiting-text').textContent = `${count('waiting', waiting)} ${nextIn ? count('nextIn', nextIn) : ''}`;
}

byId('tabs').textContent = selected.length > 1 ? t('captureSelected', [String(selected.length)]) : t('captureTabs', [String(tabs.length)]);

byId('capture').onclick = () => {
  byId('capture').disabled = true;
  ask('capture', { urls: [check.url], run });
};
byId('cancel').onclick = () => window.close();
byId('sign-in').onclick = byId('settings').onclick = () => chrome.runtime.openOptionsPage();
byId('tabs').onclick = async () => {
  const query = selected.length > 1 ? `?selected=${selected.map(({ id }) => id).join()}` : '';
  await chrome.tabs.create({ url: `tabs.html${query}` });
  window.close();
};
byId('stop').onclick = () => ask('stop');
byId('clear').onclick = async () => {
  await ask('clear');
  announce(t('listCleared'));
};

await watch(['account', 'queue', 'qualified'], (next) => {
  state = next;
  showPage();
  showList();
  markSeen();
});
['cancel', 'capture', 'sign-in', 'tabs'].map(byId).find((button) => !button.hidden)?.focus();
setInterval(showWaiting, 1000);
