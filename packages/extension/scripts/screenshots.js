// tva
// The screenshots of the store listing, 1280 x 800, from the real extension
// with a stub API and made-up pages:
//   node scripts/screenshots.js [folder] [light|dark]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { KEY_HASH, startStub } from '../test/e2e/stub-api.js';
import { launch } from '../test/e2e/browser.js';

const folder = resolve(process.argv[2] ?? join(import.meta.dirname, '../../../docs/chrome-extension'));
const colorScheme = process.argv[3] ?? 'light';
const size = { width: 1280, height: 800 };

const TITLES = {
  'harbourline-shipping.example/fleet': 'Our fleet - Harbourline Shipping',
  'harbourline-shipping.example/about/directors': 'Directors - Harbourline Shipping',
  'harbourline-shipping.example/news/new-terminal': 'New terminal opens in spring - Harbourline Shipping',
  'portregister.example/vessels/9321483': 'MV Calder Star, IMO 9321483 - Port Register',
  'portregister.example/vessels/9447615': 'MV Calder Dawn, IMO 9447615 - Port Register',
  'northcoast-times.example/2026/12/terminal-permit': 'Terminal permit granted after two years - North Coast Times',
  'northcoast-times.example/2026/11/harbourline-owner': 'Who owns Harbourline? - North Coast Times',
  'companies.example/entity/HL-204518': 'HL Holdings Ltd - Company Register',
  'council.example/minutes/2026-11-18': 'Minutes of 18 November 2026 - Harbour Council',
};
const PRIVATE = 'files.example/shared/permit-draft?token=8f3kq0z1x7';
TITLES[PRIVATE] = 'permit-draft.pdf - Shared file';

const stub = await startStub();
Object.assign(stub, { limit: 20, titles: TITLES, blocked: 'companies.example' });
const chrome = await launch({ rules: stub.rules, grantTabs: true, colorScheme, viewport: size, deviceScaleFactor: 1 });
const key = `wrl_live_${'k'.repeat(43)}`;
stub.keys.add(key);
const worker = await chrome.worker();
await worker.evaluate((account) => chrome.storage.local.set({ account }), { key, keyHash: KEY_HASH, keyName: 'Chrome extension 2026-12-24', name: 'Ada Example' });
mkdirSync(folder, { recursive: true });

const open = async (address) => {
  const page = await chrome.context.newPage();
  await page.goto(address.includes('://') ? address : `http://${address}`);
  return page;
};
const shoot = async (page, name) => {
  await page.mouse.move(0, 0);
  await page.screenshot({ path: join(folder, `${name}.png`) });
};

// A popup is 384 px wide, so its picture goes next to a sentence.
const frames = await chromium.launch();
async function shootPopup(popup, name, sentence) {
  const data = await popup.screenshot(colorScheme);
  const frame = await frames.newPage({ viewport: size });
  await frame.setContent(`<style>
    body { margin: 0; height: 800px; display: flex; align-items: center; justify-content: center; gap: 72px; background: #2a3444; color: #f8f8fa; font: 600 40px/1.25 -apple-system, "Segoe UI", Roboto, sans-serif }
    p { width: 480px; margin: 0 } img { width: 460px; border-radius: 8px; box-shadow: 0 12px 40px #0008 }
  </style><p>${sentence}</p><img src="data:image/png;base64,${data}">`);
  await frame.screenshot({ path: join(folder, `${name}.png`) });
  await frame.close();
}

const pages = [];
for (const address of Object.keys(TITLES)) pages.push(await open(address));
const [fleet] = pages;
const privatePage = pages.at(-1);

let popup = await chrome.openPopup(fleet);
await shootPopup(popup, '1-popup', 'Capture the page you are on with one click.');
await popup.click('Capture tabs of this window');

const tabs = await chrome.context.waitForEvent('page');
await tabs.getByText('free captures left').waitFor();
await shoot(tabs, '2-tabs');
await tabs.getByRole('button', { name: /^Capture \d+ pages/ }).click();
await tabs.getByText(/not captured$/).waitFor({ timeout: 60_000 });
await shoot(tabs, '3-results');

// Without the list of the nine captures.
await worker.evaluate(() => chrome.storage.local.remove('queue'));
popup = await chrome.openPopup(privatePage);
await shootPopup(popup, '4-private-link', 'It asks before a private link is sent.');
await popup.close();

const settings = await open(chrome.page('options.html'));
await settings.getByText('Connected as').waitFor();
await shoot(settings, '5-settings');

await frames.close();
await chrome.close();
stub.close();
console.log(folder);
