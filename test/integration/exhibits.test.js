// tva
/**
 * exhibits.test.js -- a PDF exhibit made by a real browser from a screenshot
 * the Worker sends (phase 0323). The page in it has bands of known colours, so
 * the test sees that the pages show all of it, in order and at one scale. Its lower
 * part is in a second screenshot with half the pixels, as on a long page (phase 0330).
 */

import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { it, expect } from 'vitest';
import { Buffer } from 'node:buffer';
import { acquire, connect } from '@cloudflare/playwright';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import worker from '../../src/index.js';
import { seedApiKey, seedCapture } from '../fixtures.js';

const KEY = 'wrl_live_' + 'x'.repeat(43);
const ORIGIN = 'https://dashboard.test';
const ID = 'cap_' + 'e'.repeat(32);
const HEIGHT = 4000;
const SECOND = 2500; // where the second screenshot begins, in the middle of a page of the PDF
const BAND = 100;
/** The grey of the band at a height in px. */
const grey = (y) => 20 + 5 * Math.floor(y / BAND);

it('integration: the browser cuts a screenshot into the pages of a PDF', async () => {
  await seedApiKey(env.DB, KEY, { tenantId: 'exhibits' });
  const session = await acquire(env.BROWSER, { keep_alive: 60000 });
  const browser = await connect(env.BROWSER, session.sessionId);
  try {
    const camera = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })).newPage();
    await camera.setContent(`<body style="margin:0">${Array.from({ length: HEIGHT / BAND }, (_, i) => `<div style="height:${BAND}px;background:rgb(${Array(3).fill(grey(i * BAND))})"></div>`).join('')}`);
    const png = await camera.screenshot({ fullPage: true, clip: { x: 0, y: 0, width: 1280, height: SECOND } });
    const second = await camera.screenshot({ fullPage: true, scale: 'css', clip: { x: 0, y: SECOND, width: 1280, height: HEIGHT - SECOND } });
    await env.BUCKET.put(`captures/${ID}/screenshot.png`, png);
    await env.BUCKET.put(`captures/${ID}/screenshot-2.png`, second);
    await seedCapture(env.DB, ID, {
      tenantId: 'exhibits', status: 'complete', url: 'https://example.com/terms', completedAt: '2026-12-24T10:01:02.000Z', renderQuality: 'full',
      artifacts: { screenshot: `captures/${ID}/screenshot.png`, screenshot2: `captures/${ID}/screenshot-2.png` },
      render: { httpStatus: 404, title: 'Условия', moreScreenshots: [{ from: SECOND, to: HEIGHT }] },
      captureSettings: { viewport: { width: 1280, height: 720 }, browserLocation: { colo: 'DFW', country: 'US' } },
    });

    const page = await (await browser.newContext({ locale: 'en-US' })).newPage();
    await page.route('**/*', async (route) => {
      const request = route.request();
      if (!request.url().startsWith(ORIGIN)) return route.abort();
      const ctx = createExecutionContext();
      const res = await worker.fetch(new Request(request.url(), { method: request.method(), headers: request.headers() }), env, ctx);
      await waitOnExecutionContext(ctx);
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
    });
    // Signed in with an API key. The PDF the page saves is kept for the test.
    await page.addInitScript((key) => {
      sessionStorage.setItem('wrl_api_key', key);
      const createObjectURL = URL.createObjectURL.bind(URL);
      window.saved = [];
      URL.createObjectURL = (blob) => { window.saved.push(blob); return createObjectURL(blob); };
    }, KEY);
    await page.goto(`${ORIGIN}/ui#/captures/${ID}`);
    await page.getByRole('button', { name: 'Make an exhibit (PDF)' }).click();
    await page.getByLabel('Exhibit label (optional)').fill('Exhibit C');
    expect(await page.getByLabel('Paper').inputValue()).toBe('letter');
    await page.getByRole('button', { name: 'Make PDF' }).click();
    await page.getByRole('link', { name: `Save wrl-exhibit-example.com-${ID}.pdf` }).waitFor({ timeout: 30000 });

    const bytes = new Uint8Array(await page.evaluate(async () => [...new Uint8Array(await window.saved[0].arrayBuffer())]));
    const doc = await PDFDocument.load(bytes);
    expect(doc.getTitle()).toBe('Exhibit C');
    // 1645 px of the screenshot go onto a letter page, and 48 of them come again
    expect(doc.getPageCount()).toBe(4);
    const text = Buffer.from(bytes).toString('latin1');
    for (const picture of [png, second]) expect(text).toContain(`(sha256:${Buffer.from(await crypto.subtle.digest('SHA-256', picture)).toString('hex')}) Tj`);
    expect(text).toContain('(HTTP 404. The site answered with HTTP 404, so the capture can show an error page or a block page.) Tj');
    expect(text).toContain('(Page 4 of 4) Tj');

    const pictures = doc.getPages().map((p) => {
      const images = p.node.Resources().lookup(PDFName.of('XObject'));
      return images.keys().map((name) => images.lookup(name)).filter((o) => o instanceof PDFRawStream).map((o) => [...o.contents]);
    });
    expect(pictures.map((p) => p.length)).toEqual([1, 1, 1, 1]); // the first page has the title, which its fonts lack
    const tops = [0, 1597, 3194];
    for (const [i, top] of tops.entries()) {
      const height = Math.min(1645, HEIGHT - top);
      // Also on both sides of the place where the second screenshot begins
      const border = SECOND > top && SECOND < top + height ? [SECOND - top - 8, SECOND - top + 8] : [];
      const at = [50, Math.floor(height / 2 / BAND) * BAND + 50, height - 60, ...border];
      const seen = await camera.evaluate(async ({ jpeg, at: ys, height: high }) => {
        const bitmap = await createImageBitmap(new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }));
        const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
        context.drawImage(bitmap, 0, 0);
        return ys.map((y) => context.getImageData(100, Math.round(y * bitmap.height / high), 1, 1).data[0]);
      }, { jpeg: pictures[i + 1][0], at, height });
      at.forEach((y, n) => {
        const near = Math.min((top + y) % BAND, BAND - (top + y) % BAND) < 4; // the seam of two bands
        if (!near) expect(Math.abs(seen[n] - grey(top + y))).toBeLessThanOrEqual(2);
      });
    }
  } finally {
    await browser.close();
  }
}, 60000);
