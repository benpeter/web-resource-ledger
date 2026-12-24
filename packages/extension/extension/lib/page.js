// tva
// What the popup and the two pages share.
import { dashboardUrl, verifyUrl } from './api.js';
import { t, reasonText, shortUrl, when } from './text.js';

export const byId = (id) => document.getElementById(id);
export const ask = (action, more) => chrome.runtime.sendMessage({ action, ...more });

// data-i18n names the text of an element, data-i18n-label its accessible name.
export function localize() {
  for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n);
  for (const node of document.querySelectorAll('[data-i18n-label]')) node.ariaLabel = t(node.dataset.i18nLabel);
}

export function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// Calls show({ account, queue, ... }) now and whenever one of the keys changes.
export async function watch(keys, show) {
  const state = await chrome.storage.local.get(keys);
  chrome.storage.local.onChanged.addListener((changes) => {
    const changed = keys.filter((key) => changes[key]);
    for (const key of changed) state[key] = changes[key].newValue;
    if (changed.length) show(state);
  });
  await show(state);
}

// Results up to now have been looked at: the badge doesn't need to show them.
export function markSeen() {
  if (document.visibilityState === 'visible') chrome.storage.local.set({ seenAt: Date.now() });
}

export function announce(text) {
  byId('announcer').textContent = text;
}

export async function copy(button, text) {
  await navigator.clipboard.writeText(text);
  const label = button.textContent;
  button.textContent = t('copied');
  announce(t('copied'));
  setTimeout(() => { button.textContent = label; announce(''); }, 2000);
}

// The captures as a list. Rows that did not change stay as they are, so that
// keyboard focus and a screen reader's position survive an update.
export function showCaptures(list, items) {
  const version = (item) => `${item.addedAt} ${item.state}`;
  const wanted = new Set(items.map((item) => item.id));
  for (const row of [...list.children]) if (!wanted.has(row.dataset.id)) row.remove();
  const rows = new Map([...list.children].map((row) => [row.dataset.id, row]));

  items.forEach((item, i) => {
    let row = rows.get(item.id);
    if (row?.dataset.version !== version(item)) {
      const fresh = captureRow(item);
      Object.assign(fresh.dataset, { id: item.id, version: version(item) });
      const focused = row?.contains(document.activeElement);
      row?.replaceWith(fresh);
      if (focused) fresh.focus();
      row = fresh;
    }
    if (list.children[i] !== row) list.insertBefore(row, list.children[i] ?? null);
  });
}

function captureRow(item) {
  const address = shortUrl(item.url);
  const row = el('li', { className: `capture ${item.state}`, tabIndex: -1 }, el('p', { className: 'address', title: item.url }, address));
  const button = (text, onclick) => el('button', { type: 'button', className: 'small', ariaLabel: `${text}: ${address}`, onclick }, text);
  const link = (text, href) => el('a', { href, target: '_blank', ariaLabel: `${text}: ${address}` }, text);

  if (item.state === 'done') {
    const verification = verifyUrl(item.captureId);
    row.append(
      el('p', { className: 'state' }, t('stateDone', [when(item.doneAt)])),
      el('p', { className: 'actions' },
        button(t('copyLink'), (event) => copy(event.target, verification)),
        link(t('openVerification'), verification),
        link(t('openDashboard'), dashboardUrl(item.captureId))),
    );
  } else if (item.state === 'failed') {
    row.append(
      el('p', { className: 'state' }, reasonText(item.reason)),
      el('p', { className: 'actions' }, button(t('tryAgain'), () => ask('retry', { id: item.id }))),
    );
  } else {
    row.append(el('p', { className: 'state' }, item.state === 'queued' ? t('stateQueued') : t('stateCapturing')));
  }
  return row;
}
