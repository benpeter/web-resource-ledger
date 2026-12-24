// tva
import { test, expect } from '@playwright/test';
import { startStub, KEY_HASH } from './stub-api.js';
import { launch } from './browser.js';

let stub;
let chrome;

async function start(options = {}) {
  stub = await startStub();
  chrome = await launch({ rules: stub.rules, ...options });
}

test.afterEach(async () => {
  await chrome?.close();
  stub?.close();
});

// Connected without going through the sign-in page.
async function connect() {
  const key = `wrl_live_${'k'.repeat(43)}`;
  stub.keys.add(key);
  await (await chrome.worker()).evaluate((account) => chrome.storage.local.set({ account }), { key, keyHash: KEY_HASH, keyName: 'Chrome extension 2026-12-24', name: 'ada' });
}

const open = async (url) => {
  const page = await chrome.context.newPage();
  await page.goto(url);
  return page;
};
// A page the extension opened by itself.
async function openedPage(name) {
  let page;
  await expect.poll(() => { page = chrome.context.pages().find((candidate) => candidate.url().includes(name)); return page; }).toBeTruthy();
  return page;
}
const popupText = (popup) => expect.poll(() => popup.text(), { timeout: 30_000 });
const badgeText = () => expect.poll(async () => (await chrome.worker()).evaluate(() => chrome.action.getBadgeText({})), { timeout: 30_000 });
const sentUrls = () => stub.batches.flatMap((batch) => batch.urls.map(({ url }) => url));

test('first run: sign in on the WRL page, and the extension connects by itself', async () => {
  await start();
  stub.keys.add('wrl_live_first'); // every new account has one
  const settings = await openedPage('options.html');
  await expect(settings.getByRole('heading', { level: 1 })).toHaveText('Set up the WRL extension');
  await expect(settings.getByText('on its own servers, without your logins')).toBeVisible();

  const opening = chrome.context.waitForEvent('page');
  await settings.getByRole('button', { name: 'Sign in to WRL' }).click();
  const wrl = await opening;
  await expect(settings.getByRole('status')).toContainText('Waiting for you to sign in');
  await wrl.getByRole('button', { name: 'Sign in with GitHub' }).click();

  await expect(settings.getByText('Connected as ada')).toBeVisible();
  expect(stub.keys.size).toBe(2);
  const { account } = await (await chrome.worker()).evaluate(() => chrome.storage.local.get('account'));
  expect(account.keyName).toMatch(/^Chrome extension \d{4}-\d\d-\d\d$/);
  expect(await (await chrome.worker()).evaluate(() => chrome.storage.sync.get(null))).toEqual({});

  // Disconnecting revokes the key while the WRL session is there.
  await settings.getByRole('button', { name: 'Disconnect' }).click();
  await expect(settings.getByRole('button', { name: 'Connect as ada' })).toBeVisible();
  await expect(settings.getByRole('status')).toContainText('its key is revoked');
  expect([...stub.keys]).toEqual(['wrl_live_first']);

  // WRL does not revoke the only key of an account.
  await settings.getByRole('button', { name: 'Connect as ada' }).click();
  await expect(settings.getByText('Connected as ada')).toBeVisible();
  stub.keys.delete('wrl_live_first');
  await settings.getByRole('button', { name: 'Disconnect' }).click();
  await expect(settings.getByRole('status')).toContainText('the only key of your account');
});

test('signing in goes on by itself when WRL asks to slow down', async () => {
  await start();
  const settings = await openedPage('options.html');
  await settings.clock.install();
  const opening = chrome.context.waitForEvent('page');
  await settings.getByRole('button', { name: 'Sign in to WRL' }).click();
  stub.busy = true;
  await (await opening).getByRole('button', { name: 'Sign in with GitHub' }).click();
  await expect(settings.getByRole('status')).toContainText('tries again in a minute');
  await settings.clock.fastForward(60_000);
  await expect(settings.getByText('Connected as ada')).toBeVisible();
});

test('a pasted key is checked before it is used', async () => {
  await start();
  const settings = await open(chrome.page('options.html'));
  await settings.getByText('Use an API key instead').click();
  await settings.getByLabel('API key', { exact: true }).fill('wrl_live_wrongwrongwrongwrongwrong');
  await settings.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(settings.getByRole('status')).toContainText('WRL does not know this key');

  stub.keys.add(`wrl_live_${'p'.repeat(43)}`);
  await settings.getByLabel('API key', { exact: true }).fill(` wrl_live_${'p'.repeat(43)} `);
  await settings.keyboard.press('Enter');
  await expect(settings.getByText('Connected with the API key ending in pppp')).toBeVisible();
  expect(stub.batches).toEqual([]);
});

test('toolbar button: capture the page, see it finish, copy the link', async () => {
  await start();
  await connect();
  const page = await open('http://example.com/article');
  const popup = await chrome.openPopup(page);
  await popupText(popup).toContain('example.com/article');
  expect(await popup.text()).toContain('without your logins');
  await popup.click('Capture this page');
  await popupText(popup).toContain('Capturing');
  await badgeText().toBe('1');
  await popupText(popup).toContain('Captured');
  expect(sentUrls()).toEqual(['http://example.com/article']);
  expect(stub.batches[0].qualifiedTimestamp).toBeUndefined();

  const id = [...stub.captures.keys()][0];
  const links = await popup.run(`[...document.querySelectorAll('#recent a')].map((a) => a.href)`);
  expect(links).toEqual([`https://api.webresourceledger.com/v1/verify/${id}`, `https://api.webresourceledger.com/ui#/captures/${id}`]);

  // With the popup closed the badge says how it went; opening it again clears that.
  await popup.close();
  await chrome.openPopup(page);
  await badgeText().toBe('');

  const captureRequests = stub.requests.filter(({ path }) => path.startsWith('/v1/captures'));
  expect(captureRequests.every(({ cookie, authorization }) => !cookie && authorization?.startsWith('Bearer wrl_live_'))).toBe(true);
});

test('an address with a token asks first, with the focus on Cancel', async () => {
  await start();
  await connect();
  const page = await open('http://example.com/file?token=s3cret');
  const popup = await chrome.openPopup(page);
  await popupText(popup).toContain('"token"');
  expect(await popup.run(`document.activeElement.innerText`)).toBe('Cancel');
  expect(stub.batches).toEqual([]);
  await popup.click('Capture anyway');
  await popupText(popup).toContain('Capturing');
  await expect.poll(sentUrls).toEqual(['http://example.com/file?token=s3cret']);
});

test('a page WRL cannot reach is refused with the reason', async () => {
  await start();
  await connect();
  const page = await open('http://localhost/');
  const popup = await chrome.openPopup(page);
  await popupText(popup).toContain('only exists on your computer or in your network');
  expect(await popup.text()).not.toContain('Capture this page');
});

test('right-click and shortcut capture at once, or ask in the popup', async () => {
  await start();
  await connect();
  const page = await open('http://example.com/article');
  const worker = await chrome.worker();
  const menu = (info) => worker.evaluate(async (click) => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    chrome.contextMenus.onClicked.dispatch(click, tab);
  }, info);

  await menu({ menuItemId: 'link', linkUrl: 'http://example.com/linked', pageUrl: page.url() });
  await menu({ menuItemId: 'page', pageUrl: page.url() });
  await expect.poll(sentUrls).toEqual(['http://example.com/linked', 'http://example.com/article']);

  // A real toolbar click gave the extension this tab (activeTab), as the shortcut does.
  await (await chrome.openPopup(page)).close();
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    chrome.commands.onCommand.dispatch('capture-page', tab);
  });
  await expect.poll(sentUrls).toHaveLength(3);

  await menu({ menuItemId: 'link', linkUrl: 'http://example.com/reset/a1b2c3d4e5f6a7b8c9d0', pageUrl: page.url() });
  const popup = await chrome.popup();
  await popupText(popup).toContain('"reset"');
  expect(await popup.text()).toContain('This link');
  await popup.click('Capture anyway');
  await expect.poll(sentUrls).toHaveLength(4);
});

test('a failed capture says why and can be tried again', async () => {
  await start();
  await connect();
  const popup = await chrome.openPopup(await open('http://example.com/bot-check'));
  await popup.click('Capture this page');
  await popupText(popup).toContain('Cloudflare bot check');
  await popup.click('Try again');
  await expect.poll(sentUrls).toHaveLength(2);
});

test('a revoked key is explained, and signing in again sends what waited', async () => {
  await start();
  await connect();
  stub.keys.clear();
  const popup = await chrome.openPopup(await open('http://example.com/article'));
  await popup.click('Capture this page');
  await popupText(popup).toContain('no longer accepts');
  await badgeText().toBe('!');

  const wrl = await open('https://api.webresourceledger.com/ui');
  await wrl.getByRole('button', { name: 'Sign in with GitHub' }).click();
  const settings = await open(chrome.page('options.html'));
  await settings.getByRole('button', { name: 'Connect as ada' }).click();
  await expect.poll(sentUrls).toEqual(['http://example.com/article']);
});

test('tabs of the window: the number first, then sent at the pace WRL allows', async () => {
  await start({ grantTabs: true });
  await connect();
  stub.window = 4_000;
  for (let i = 1; i <= 12; i += 1) await open(`http://example.com/${i}`);
  await open('http://example.com/12');
  await open('http://example.com/private?sid=1');
  await open('http://localhost/');
  await open('https://api.webresourceledger.com/ui'); // the WRL dashboard is not one of the pages to capture
  const last = await open('http://no-such-site.example/');

  const popup = await chrome.openPopup(last);
  await popupText(popup).toMatch(/Capture tabs of this window \(\d+\)/);
  const opening = chrome.context.waitForEvent('page');
  await popup.click('Capture tabs of this window');
  const tabs = await opening;
  await expect(tabs.getByRole('button', { name: 'Capture 13 pages' })).toBeVisible();
  await expect(tabs.getByText('163 of 200 free captures left')).toBeVisible();
  await expect(tabs.getByText('about 1 minute')).toBeVisible();
  await expect(tabs.getByRole('checkbox', { name: /private\?sid=1/ })).not.toBeChecked();
  await expect(tabs.getByRole('checkbox', { name: /localhost/ })).toBeDisabled();
  await expect(tabs.getByRole('checkbox', { name: /webresourceledger/ })).toHaveCount(0);
  expect(stub.batches).toEqual([]);

  await tabs.getByRole('checkbox', { name: /^Page \/3 / }).uncheck();
  await tabs.getByRole('button', { name: 'Capture 12 pages' }).click();
  await expect(tabs.getByRole('status')).toContainText('10 of 12 sent');
  await expect(tabs.getByRole('status')).toContainText('11 captured, 1 not captured', { timeout: 60_000 });
  expect(stub.batches.map(({ urls }) => urls.length)).toEqual([10, 2]);
  expect(sentUrls()).not.toContain('http://example.com/3');
  await expect(tabs.getByText('WRL could not find this site')).toBeVisible();

  await chrome.context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await tabs.getByRole('button', { name: 'Copy all links' }).click();
  const lines = (await tabs.evaluate(() => navigator.clipboard.readText())).split('\n');
  expect(lines).toHaveLength(11);
  expect(lines[0]).toBe(`http://example.com/1\thttps://api.webresourceledger.com/v1/verify/${[...stub.captures.keys()][0]}`);

  // The next sitting: what is captured already starts unticked.
  await tabs.getByRole('button', { name: 'Choose tabs again' }).click();
  await expect(tabs.getByRole('checkbox', { name: /^Page \/1 / })).not.toBeChecked();
  await expect(tabs.getByRole('button', { name: 'Capture 2 pages' })).toBeVisible();

  // All means all pages, but a link that looks private only goes when it is ticked itself.
  await tabs.getByRole('button', { name: 'Tick all', exact: true }).click();
  await expect(tabs.getByRole('button', { name: 'Capture 13 pages' })).toBeVisible();
  await expect(tabs.getByRole('checkbox', { name: /private\?sid=1/ })).not.toBeChecked();
});

test('a batch goes on after Chrome has stopped the service worker', async () => {
  await start();
  await connect();
  stub.window = 15_000;
  const tabs = await open(chrome.page('tabs.html'));
  await tabs.evaluate(() => chrome.runtime.sendMessage({ action: 'capture', run: 'r', urls: Array.from({ length: 12 }, (_, i) => `http://example.com/${i}`) }));
  await expect.poll(sentUrls).toHaveLength(10);
  await tabs.close(); // an open page of the extension could wake it
  await chrome.stopWorker();
  expect(sentUrls()).toHaveLength(10);
  await expect.poll(sentUrls, { timeout: 50_000 }).toHaveLength(12);
});

test('the results stay on the tabs page when the list is cleared in the popup', async () => {
  await start();
  await connect();
  const settings = await open(chrome.page('options.html'));
  const send = (message) => settings.evaluate((value) => chrome.runtime.sendMessage(value), message);
  await send({ action: 'capture', run: 'r', urls: ['http://example.com/1'] });
  const tabs = await open(`${chrome.page('tabs.html')}#r`);
  await expect(tabs.getByRole('status')).toContainText('1 captured', { timeout: 20_000 });
  await send({ action: 'clear' });
  await tabs.waitForTimeout(1500); // the page counts down every second
  await expect(tabs.getByRole('status')).toContainText('1 captured');
});

test('without the tabs permission nothing is listed until it is asked for', async () => {
  await start();
  await connect();
  const tabs = await open(chrome.page('tabs.html'));
  await expect(tabs.getByRole('button', { name: 'Show my tabs' })).toBeVisible();
  await expect(tabs.getByRole('checkbox')).toHaveCount(0);
});

test('the qualified timestamp setting goes with each capture', async () => {
  await start();
  await connect();
  const settings = await open(chrome.page('options.html'));
  await expect(settings.getByText('50 a month are free, then EUR 0.10 each')).toBeVisible();
  await settings.getByRole('radio', { name: 'Always' }).check();
  const popup = await chrome.openPopup(await open('http://example.com/contract'));
  await popupText(popup).toContain('qualified timestamp');
  await popup.click('Capture this page');
  await expect.poll(() => stub.batches[0]?.qualifiedTimestamp).toBe(true);
});
