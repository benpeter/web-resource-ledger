// tva
/**
 * Two captures next to each other (phase 0372). Two product pages of 3 MB of HTML
 * said "0 words removed, 0 added" and "No HTML changes", because WRL had compared
 * neither. The text is compared whatever the size of the HTML, and what WRL did not
 * compare says so, in the API, in MCP and in the dashboard.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { detectChange } from '../src/change-detection.js';
import { completeCapture, createCapture } from '../src/db.js';
import { diffHeaders } from '../src/diff.js';
import { DIFF_VIEW_JS } from '../src/ui/ui-diff.js';
import { cleanDb } from './fixtures.js';
import { miniDocument } from './mini-dom.js';

const PAGE = 'https://shop.example/dp/1';
const id = (n) => 'cap_' + String(n).repeat(32);
// 3 MB of HTML, two words of text
const large = (price) => `<html><body><p>Price ${price}</p><script>${'x'.repeat(3 * 1024 * 1024)}</script></body></html>`;
const headers = { source: 'browser', status: 200, headers: { server: 'nginx' } };

async function capture(n, files) {
  const artifacts = {};
  for (const [name, body] of Object.entries(files)) {
    artifacts[name] = `captures/${id(n)}/${name}`;
    await env.BUCKET.put(artifacts[name], typeof body === 'object' ? JSON.stringify(body) : body);
  }
  await createCapture(env.DB, id(n), PAGE, '1.2.3.4', 'default');
  await completeCapture(env.DB, id(n), artifacts);
}

const compare = async (include = 'html,text,screenshot,headers') =>
  (await SELF.fetch(`https://worker.test/v1/captures/${id(1)}/diff/${id(2)}?include=${include}`, { headers: { Authorization: 'Bearer test-api-key-for-vitest' } })).json();

async function mcp() {
  const res = await SELF.fetch('https://worker.test/mcp', {
    method: 'POST',
    headers: { Authorization: 'Bearer test-api-key-for-vitest', 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'diff_captures', arguments: { base_id: id(1), target_id: id(2) } } }),
  });
  return (await res.json()).result.content[0].text;
}

beforeEach(() => cleanDb(env.DB));

describe('two pages of 3 MB of HTML', () => {
  it('have their texts compared, and the HTML is not', async () => {
    await capture(1, { html: large('29 EUR'), text: 'Price 29 EUR', screenshot: 'a', headers });
    await capture(2, { html: large('39 EUR'), text: 'Price 39 EUR', screenshot: 'b', headers });
    const { summary, text, html } = await compare();
    expect(text).toMatchObject({ changed: true, truncated: false, stats: { addedWords: 1, removedWords: 1 } });
    expect(text).not.toHaveProperty('compared');
    expect(html).toEqual({ changed: true, compared: false, truncated: true, stats: { additions: 0, deletions: 0 }, hunks: [] });
    expect(summary).toMatchObject({ changed: true, sections: { text: { changed: true }, html: { changed: true, compared: false }, screenshot: { changed: true } } });
  });

  it('have it worked out for captures without a text file', async () => {
    await capture(1, { html: large('29 EUR') });
    await capture(2, { html: large('39 EUR') });
    expect((await compare('text')).text.stats).toEqual({ addedWords: 1, removedWords: 1 });
  });

  it('are the same when every byte is', async () => {
    await capture(1, { html: large('29 EUR') });
    await capture(2, { html: large('29 EUR') });
    const { html } = await compare('html');
    expect(html).toEqual({ changed: false, truncated: false, stats: { additions: 0, deletions: 0 }, hunks: [] });
  });

  it('say the same over MCP', async () => {
    await capture(1, { html: large('29 EUR'), text: 'Price 29 EUR', headers });
    await capture(2, { html: large('39 EUR'), text: 'Price 39 EUR', headers });
    const text = await mcp();
    expect(text.split('\n')[0]).toBe('Page text: changed (+1 word(s) -1 word(s))');
    expect(text).toContain('  HTML:       not compared, because the HTML of one of the captures is larger than 2 MB. The two are not the same.');
    expect(text).toContain('  Screenshot: not compared, because one of the captures has no screenshot.');
    expect(text).toContain('  - 29');
  });
});

describe('the change that is stored with a capture', () => {
  it('says that the HTML was not compared', async () => {
    await capture(1, { html: large('29 EUR'), text: 'Price 29 EUR' });
    await capture(2, { html: large('39 EUR'), text: 'Price 39 EUR' });
    await env.DB.prepare("UPDATE captures SET created_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").bind(id(1)).run();
    expect(await detectChange(env, id(2))).toMatchObject({ changed: true, html: { changed: true, compared: false }, text: { changed: true } });
  });
});

describe('a text that is too long', () => {
  it('is not compared, and WRL says that it differs', async () => {
    await capture(1, { html: '<p>a</p>', text: 'word '.repeat(110_000) + '29' });
    await capture(2, { html: '<p>b</p>', text: 'word '.repeat(110_000) + '39' });
    const { text, summary } = await compare('text');
    expect(text).toMatchObject({ changed: true, compared: false, truncated: true, segments: [] });
    expect(summary.sections.text).toEqual({ changed: true, compared: false });
    expect((await mcp()).split('\n')[0]).toBe('Page text: not compared, because the text of one of the captures is longer than 500,000 characters. The two are not the same.');
  });
});

describe('files', () => {
  it('have no text, HTML or screenshot to compare, but WRL says whether they are the same', async () => {
    await capture(1, { resource: '%PDF 29 EUR', headers });
    await capture(2, { resource: '%PDF 39 EUR', headers });
    const { text, html, screenshot, summary } = await compare();
    expect(text).toMatchObject({ changed: true, compared: false });
    expect(html).toMatchObject({ changed: false, compared: false });
    expect(screenshot).toEqual({ changed: false, method: 'hash', compared: false });
    expect(summary).toMatchObject({ changed: true, sections: { screenshot: { changed: false, compared: false } } });
    expect((await mcp()).split('\n')[0]).toBe('Page text: not compared, because one of the captures has no text. The two are not the same.');
  });

  it('are the same when every byte is', async () => {
    await capture(1, { resource: '%PDF 29 EUR' });
    await capture(2, { resource: '%PDF 29 EUR' });
    const { text, summary } = await compare('text');
    expect(text).toMatchObject({ changed: false });
    expect(text).not.toHaveProperty('compared');
    expect(summary.changed).toBe(false);
  });

  it('are not compared with a page', async () => {
    await capture(1, { resource: '%PDF 29 EUR' });
    await capture(2, { html: '<p>Price 29 EUR</p>', text: 'Price 29 EUR', screenshot: 'b' });
    const { text, html, screenshot } = await compare();
    for (const part of [text, html, screenshot]) expect(part).toMatchObject({ changed: true, compared: false });
  });
});

describe('headers', () => {
  it('that one of the captures lacks are not compared', () => {
    for (const pair of [[null, headers], [headers, null], [null, null]]) {
      expect(diffHeaders(...pair)).toMatchObject({ changed: false, compared: false });
    }
  });
});

describe('the comparison in the dashboard', () => {
  const names = ['normaliseApiResponse', 'diff_summaryParts', 'buildTextDiffSection', 'buildHtmlDiffSection', 'buildScreenshotSection'];
  // eslint-disable-next-line no-new-func
  const ui = new Function('document', 'window', `${DIFF_VIEW_JS}\nreturn { ${names.join(', ')} };`)(miniDocument(), {});

  it('says "not compared" at the top and never "no changes" or "0 words"', async () => {
    await capture(1, { html: large('29 EUR'), text: 'word '.repeat(110_000) + '29' });
    await capture(2, { html: large('39 EUR'), text: 'word '.repeat(110_000) + '39' });
    const data = await compare();
    expect(ui.diff_summaryParts(ui.normaliseApiResponse(data), data.text)).toEqual(['Text not compared', 'HTML not compared', 'Screenshot not compared', 'Headers not compared']);
  });

  it('says in each section why', async () => {
    await capture(1, { html: large('29 EUR'), text: 'word '.repeat(110_000) + '29' });
    await capture(2, { html: large('39 EUR'), text: 'word '.repeat(110_000) + '39' });
    const page = await compare();
    const shown = ui.normaliseApiResponse(page);
    expect(ui.buildTextDiffSection(page.text).textContent).toBe('Text ChangesNot compared, because the text of one of the captures is longer than 500,000 characters. The two are not the same.');
    expect(ui.buildHtmlDiffSection(shown.hunks, shown.htmlTruncated, shown.htmlNotCompared).textContent).toBe('HTML ChangesNot compared, because the HTML of one of the captures is larger than 2 MB. The two are not the same.');

    await cleanDb(env.DB);
    await capture(1, { resource: '%PDF 29 EUR' });
    await capture(2, { resource: '%PDF 39 EUR' });
    const files = await compare();
    const shownFiles = ui.normaliseApiResponse(files);
    expect(ui.buildTextDiffSection(files.text).textContent).toBe('Text ChangesNot compared, because one of the captures has no text. The two are not the same.');
    expect(ui.buildHtmlDiffSection(shownFiles.hunks, shownFiles.htmlTruncated, shownFiles.htmlNotCompared).textContent).toBe('HTML ChangesNot compared, because one of the captures has no HTML.');
    const pictures = ui.buildScreenshotSection(id(1), id(2), shownFiles);
    expect(pictures.textContent).toBe('Screenshot ComparisonNot compared, because one of the captures has no screenshot.');
    expect(pictures.querySelectorAll('img')).toEqual([]);
  });
});
