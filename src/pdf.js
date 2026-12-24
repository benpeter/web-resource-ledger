// tva
/*
 * pdf.js -- an HTML page as a PDF, made by the browser that also captures.
 *
 * The page must need nothing from the network: scripts are off and every
 * request is refused. A <link rel="prefetch"> gets past that, so a page with
 * words of others in it escapes them and has a policy of its own, as the case
 * report does (default-src 'none').
 *
 * Tests: test/integration/case-report.test.js (real browser)
 */

import { getOrCreateSession } from './capture.js';

const PDF_MAX_MS = 30_000;
const CLOSE_MAX_MS = 3000;

/** No browser could be had: all are busy, or the account may start no more now. */
export class NoBrowserError extends Error {
  name = 'NoBrowserError';
}

/**
 * @param {unknown} browserBinding  Cloudflare BROWSER binding
 * @param {string} html
 * @param {string} footer  HTML of the page footer. <span class="pageNumber"> and
 *   <span class="totalPages"> are filled in by the browser.
 * @returns {Promise<Uint8Array>}
 * @throws {NoBrowserError}
 */
export async function htmlToPdf(browserBinding, html, footer) {
  let browser;
  try {
    browser = await getOrCreateSession(browserBinding);
  } catch (err) {
    throw new NoBrowserError(String(err?.message ?? err));
  }
  let timer;
  try {
    return await Promise.race([
      print(browser, html, footer),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`PDF not ready after ${PDF_MAX_MS} ms`)), PDF_MAX_MS); }),
    ]);
  } finally {
    clearTimeout(timer);
    // Closed even after an error, and a browser that hangs is not waited for
    await Promise.race([
      Promise.allSettled(browser.contexts().map((context) => context.close())).then(() => browser.close()),
      new Promise((resolve) => { setTimeout(resolve, CLOSE_MAX_MS); }),
    ]);
  }
}

async function print(browser, html, footer) {
  const context = await browser.newContext({ javaScriptEnabled: false });
  await context.route('**/*', (route) => route.abort());
  const page = await context.newPage();
  await page.setContent(html);
  return new Uint8Array(await page.pdf({
    format: 'A4',
    margin: { top: '18mm', right: '18mm', bottom: '20mm', left: '18mm' },
    printBackground: true,
    tagged: true,
    outline: true,
    displayHeaderFooter: true,
    headerTemplate: '<span></span>',
    footerTemplate: footer,
  }));
}
