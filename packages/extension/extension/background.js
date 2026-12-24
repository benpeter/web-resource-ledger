// tva
// The service worker. Only it changes the queue and sends captures; the popup
// and the pages ask it to. Chrome stops it when it is idle, so nothing but the
// timer lives in a variable.
import { createApi } from './lib/api.js';
import { badge, createQueue } from './lib/queue.js';
import { count, t } from './lib/text.js';
import { checkUrl } from './lib/url-check.js';

const { local, session } = chrome.storage;
const COLORS = { running: '#2f6680', failed: '#b71c1c', done: '#1b5e20' };

const queue = createQueue({
  load: async () => (await local.get('queue')).queue,
  save: (state) => local.set({ queue: state }),
  api: createApi(),
  getKey: async () => (await local.get('account')).account?.key,
});

// Does what is due, then waits for the next thing: with a timer while it is
// soon, and with an alarm (30 seconds at least) in case Chrome stops this worker.
let timer;
async function work() {
  await queue.run();
  const wait = await queue.next();
  clearTimeout(timer);
  if (wait === null) {
    chrome.alarms.clear('work');
    return;
  }
  chrome.alarms.create('work', { delayInMinutes: Math.max(wait, 30_000) / 60_000 });
  if (wait <= 25_000) timer = setTimeout(work, wait);
}

async function capture(urls, run) {
  const { qualified = null } = await local.get('qualified');
  await queue.add(urls, { qualified, run });
  work();
}

// Right-click and shortcut: start at once, or let the popup explain and ask.
async function captureOrAsk(url, link = false) {
  const { account } = await local.get('account');
  const check = checkUrl(url);
  if (account && check.ok && !check.suspect) {
    await capture([check.url]);
    return;
  }
  await session.set({ question: { url, link } });
  try {
    await chrome.action.openPopup();
  } catch {
    // Chrome opens the popup only in a focused window that shows the toolbar.
    await chrome.windows.create({ url: 'popup.html', type: 'popup', width: 420, height: 560 });
  }
}

async function showBadge() {
  const { queue: state, seenAt = 0 } = await local.get(['queue', 'seenAt']);
  const { text, kind } = badge(state ?? {}, seenAt);
  chrome.action.setBadgeText({ text });
  if (kind !== 'none') {
    chrome.action.setBadgeBackgroundColor({ color: COLORS[kind] });
    chrome.action.setBadgeTextColor({ color: '#ffffff' });
  }
  const titles = { running: () => count('titleRunning', Number(text)), failed: () => t('titleFailed'), done: () => t('titleDone') };
  chrome.action.setTitle({ title: titles[kind]?.() ?? t('buttonTitle') });
}

chrome.runtime.onInstalled.addListener(({ reason }) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'page', title: t('menuPage'), contexts: ['page', 'selection', 'image'], documentUrlPatterns: ['*://*/*'] });
    chrome.contextMenus.create({ id: 'link', title: t('menuLink'), contexts: ['link'], targetUrlPatterns: ['*://*/*'] });
  });
  if (reason === 'install') chrome.runtime.openOptionsPage();
  work();
});
chrome.runtime.onStartup.addListener(work);
chrome.alarms.onAlarm.addListener(work);

chrome.contextMenus.onClicked.addListener(({ menuItemId, linkUrl, pageUrl }) => {
  if (menuItemId === 'link') captureOrAsk(linkUrl, true);
  else captureOrAsk(pageUrl);
});
chrome.commands.onCommand.addListener((command, tab) => captureOrAsk(tab?.url));

chrome.storage.local.onChanged.addListener((changes) => {
  if (changes.queue || changes.seenAt) showBadge();
  if (changes.account?.newValue) queue.resume().then(work);
});

const actions = {
  capture: ({ urls, run }) => capture(urls, run),
  retry: async ({ id }) => { await queue.retry(id); work(); },
  stop: () => queue.stop(),
  clear: () => queue.clear(),
};
chrome.runtime.onMessage.addListener((message, sender, answer) => {
  actions[message.action](message).then(() => answer());
  return true;
});
