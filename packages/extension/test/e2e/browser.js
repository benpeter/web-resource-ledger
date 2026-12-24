// tva
// Chromium with the extension, and the toolbar popup, which Playwright doesn't
// show as a page.
import { chromium } from '@playwright/test';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { buildFiles } from '../../scripts/build.js';

// grantTabs moves the optional `tabs` permission into the required ones: nobody
// can click Chrome's permission prompt in a headless browser.
export async function launch({ rules = '', grantTabs = false, api, colorScheme = 'light', viewport, deviceScaleFactor } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'wrl-extension-'));
  const extension = join(dir, 'extension');
  for (const [name, data] of Object.entries(buildFiles({ api }))) {
    let content = data;
    if (name === 'manifest.json' && grantTabs) {
      const manifest = JSON.parse(Buffer.from(data).toString('utf8'));
      manifest.permissions.push(...manifest.optional_permissions.splice(0));
      content = JSON.stringify(manifest);
    }
    mkdirSync(dirname(join(extension, name)), { recursive: true });
    writeFileSync(join(extension, name), content);
  }

  const context = await chromium.launchPersistentContext(join(dir, 'profile'), {
    channel: 'chromium',
    headless: true,
    colorScheme,
    viewport,
    deviceScaleFactor,
    args: [
      `--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
      '--enable-unsafe-extension-debugging', // Extensions.triggerAction
      ...(rules ? [`--host-resolver-rules=${rules}`, '--ignore-certificate-errors'] : []),
    ],
  });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const id = new URL(worker.url()).host;
  const browser = await context.browser().newBrowserCDPSession();
  const targets = async () => (await browser.send('Target.getTargets', { filter: [{}] })).targetInfos;

  return {
    context, id, browser,
    page: (name) => `chrome-extension://${id}/${name}`,
    // The service worker, started again if Chrome stopped it.
    worker: async () => context.serviceWorkers()[0] ?? context.waitForEvent('serviceworker'),

    // What Chrome does after 30 idle seconds.
    async stopWorker() {
      const running = async () => (await targets()).find((target) => target.type === 'service_worker' && target.url.includes(id));
      await browser.send('Target.closeTarget', { targetId: (await running()).targetId });
      while (await running()) await new Promise((resolve) => { setTimeout(resolve, 50); });
    },

    // A click on the toolbar button while `page` is shown.
    async openPopup(page) {
      await page.bringToFront();
      const tab = (await targets()).find((target) => target.type === 'tab' && target.url === page.url());
      await browser.send('Extensions.triggerAction', { id, targetId: tab.targetId });
      return this.popup();
    },

    async popup() {
      let target;
      for (let i = 0; i < 100 && !target; i += 1) {
        target = (await targets()).find(({ type, url }) => type === 'page' && url.includes('/popup.html'));
        if (!target) await new Promise((resolve) => { setTimeout(resolve, 50); });
      }
      if (!target) throw new Error('the popup did not open');
      return attach(browser, target.targetId);
    },

    async close() {
      await context.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

// Just enough of a page: run code, read text, click by accessible name.
async function attach(browser, targetId) {
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: false });
  let last = 0;
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = (last += 1);
    const receive = ({ sessionId: from, message }) => {
      const answer = JSON.parse(message);
      if (from !== sessionId || answer.id !== id) return;
      browser.off('Target.receivedMessageFromTarget', receive);
      if (answer.error) reject(new Error(answer.error.message));
      else resolve(answer.result);
    };
    browser.on('Target.receivedMessageFromTarget', receive);
    browser.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method, params }) }).catch(reject);
  });
  const run = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  return {
    send, run,
    text: () => run('document.body?.innerText ?? ""'),
    // Waits up to 5 seconds for it, like Playwright does.
    click: (name) => run(`(async () => {
      const name = ${JSON.stringify(name)};
      const find = () => [...document.querySelectorAll('button, a')].find((el) => el.checkVisibility() && (el.getAttribute('aria-label') ?? el.innerText).trim().startsWith(name));
      for (let i = 0; i < 100 && !find(); i += 1) await new Promise((resolve) => { setTimeout(resolve, 50); });
      if (!find()) throw new Error('nothing to click: ' + name);
      find().click();
    })()`),
    // PNG as base64, once the popup has the size of its content.
    async screenshot(colorScheme) {
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: colorScheme }] });
      let size;
      for (let i = 0; i < 40; i += 1) {
        await new Promise((resolve) => { setTimeout(resolve, 100); });
        size = await run('({ width: innerWidth, height: innerHeight, content: document.documentElement.offsetHeight })');
        if (i > 4 && size.height === Math.min(size.content, 600)) break;
      }
      const { width, height } = size;
      return (await send('Page.captureScreenshot', { clip: { x: 0, y: 0, width, height, scale: 2 } })).data;
    },
    close: () => browser.send('Target.closeTarget', { targetId }),
  };
}
