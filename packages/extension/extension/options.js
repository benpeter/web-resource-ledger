// tva
// Settings, and the first page after installing: signing in to WRL.
//
// Signing in happens on the WRL page in another tab. WRL allows ten requests a
// minute to its sign-in routes, so this page doesn't keep asking whether it is
// done: it looks when a WRL page has loaded and when someone comes back here.
import { createApi } from './lib/api.js';
import { API } from './lib/config.js';
import { ask, byId, localize, watch } from './lib/page.js';
import { t } from './lib/text.js';

const api = createApi();
const { local } = chrome.storage;
const CHOICES = { account: null, always: true, never: false };
const TABS = { permissions: ['tabs'] };

let account = null;
let connected = false;
let signedInAs = null; // on the WRL page, not in this extension
let signInTab = null;
let checking = false;

localize();
byId('dashboard-settings').href = `${API}/ui#/settings`;

const say = (text) => { byId('message').textContent = text; };

function show({ account: stored, queue, qualified = null }) {
  account = stored;
  connected = Boolean(account) && !queue?.needsKey;
  byId('heading').textContent = connected ? t('settingsTitle') : t('setupTitle');
  if (!connected) byId('account').textContent = account ? t('keyRefused') : t('signInHelp');
  else byId('account').textContent = account.name ? t('connectedAs', [account.name]) : t('connectedWithKey', [account.key.slice(-4)]);
  byId('sign-in').hidden = connected || Boolean(signedInAs);
  byId('connect').hidden = connected || !signedInAs;
  byId('connect').textContent = t('connectAs', [signedInAs ?? '']);
  byId('disconnect').hidden = !connected;
  byId('paste').hidden = connected;
  const choice = Object.keys(CHOICES).find((name) => CHOICES[name] === qualified);
  document.querySelector(`input[value="${choice}"]`).checked = true;
}
const refresh = async () => show(await local.get(['account', 'queue', 'qualified']));

async function use(result) {
  signInTab = null;
  await local.set({ account: result });
  say(t('ready'));
}

function explain(status) {
  if (status === 'keyLimit') byId('paste').open = true;
  say({
    signedOut: () => t('waitingForSignIn'),
    terms: () => t('waitingForTerms'),
    keyLimit: () => t('keyLimit'),
    invalid: () => t('keyInvalid'),
    readOnly: () => t('keyReadOnly'),
    unreachable: () => t('unreachable'),
    busy: () => t('busy'),
  }[status]?.() ?? t('serverError'));
}

// Makes this browser's key if someone is signed in to WRL by now.
async function connect() {
  if (checking || connected) return;
  checking = true;
  const result = await api.connect();
  checking = false;
  if (result.status === 'busy') {
    say(t('busyWaiting'));
    setTimeout(connect, 60_000);
    return;
  }
  if (result.status !== 'connected') {
    explain(result.status);
    return;
  }
  const cameFromSignIn = signInTab !== null;
  await use(result.account);
  if (cameFromSignIn) {
    const { id } = await chrome.tabs.getCurrent();
    await chrome.tabs.update(id, { active: true });
  }
}

byId('connect').onclick = connect;

byId('sign-in').onclick = async () => {
  signInTab = await chrome.tabs.create({ url: `${API}/ui` });
  signInTab.fresh = true;
  say(t('waitingForSignIn'));
};
// Host permission for WRL shows the address of WRL's own tabs.
chrome.tabs.onUpdated.addListener((id, { status }, tab) => {
  if (!signInTab || status !== 'complete' || !tab.url?.startsWith(`${API}/ui`)) return;
  if (id === signInTab.id && signInTab.fresh) signInTab.fresh = false; // the sign-in form itself
  else connect();
});
document.addEventListener('visibilitychange', () => {
  if (signInTab && document.visibilityState === 'visible') connect();
});

byId('paste-form').onsubmit = async (event) => {
  event.preventDefault();
  say(t('checkingKey'));
  const result = await api.checkKey(byId('key').value);
  if (result.status === 'connected') {
    await use(result.account);
    byId('key').value = '';
  } else {
    explain(result.status);
  }
};

byId('disconnect').onclick = async () => {
  const { keyName } = account;
  // Pages still waiting must not go out later with someone else's account.
  await ask('stop');
  const result = await api.revoke(account);
  await local.remove('account');
  say({
    revoked: () => t('disconnectedRevoked'),
    onlyKey: () => t('disconnectedOnlyKey', [keyName]),
    failed: () => t('disconnectedKeyLeft', [keyName]),
    pasted: () => t('disconnectedPasted'),
  }[result]());
  await lookForSession();
};

async function lookForSession() {
  if (connected) return;
  signedInAs = await api.signedInAs();
  await refresh();
}

for (const input of document.querySelectorAll('input[name=qualified]')) {
  input.onchange = () => local.set({ qualified: CHOICES[input.value] });
}

const [{ shortcut }] = await chrome.commands.getAll().then((all) => all.filter(({ name }) => name === 'capture-page'));
byId('shortcut').textContent = shortcut ? t('howShortcut', [shortcut]) : t('howNoShortcut');
byId('change-shortcut').onclick = () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });

byId('tabs-access').hidden = !await chrome.permissions.contains(TABS);
byId('remove-tabs-access').onclick = async () => {
  await chrome.permissions.remove(TABS);
  byId('tabs-access').hidden = true;
};

await watch(['account', 'queue', 'qualified'], show);
await lookForSession();
