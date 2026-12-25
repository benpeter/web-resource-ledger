// tva
/**
 * "Text of this page" (phase 0348): the title and the text of a captured page on
 * its page in the dashboard and on the public verification page, for people who
 * can't see the screenshot. The text is loaded by the browser, so the access
 * rules of the text artifact hold.
 */
import { describe, it, expect } from 'vitest';
import { htmlVerifyResponse } from '../src/verify-page.js';
import { openDashboard } from './dashboard-page.js';
import { miniDocument } from './mini-dom.js';

const CAP = 'cap_' + 'a'.repeat(32);
const ORIGIN = 'https://verify.example.test';
const URL_A = 'https://example.org/a-page';
const MADE = '2026-12-25T09:00:00.000Z';
const TEXT_PATH = `/v1/captures/${CAP}/artifacts/text`;
const TITLE = 'Prices & <b>offers</b>';
const WORDS = 'Team plan $49 <img src=x onerror=alert(1)> billed yearly';
const NOTE = 'These are words of the captured page, not of WRL. They come from its HTML, so words in pictures are missing, and some may not be in the screenshot.';
const POINTER = 'The words of the page are under \u201cText of this page\u201d.';
const LONG = 'word '.repeat(700).trim(); // 3,499 characters

const record = (over = {}) => ({
  id: CAP, status: 'complete', url: URL_A, createdAt: MADE, completedAt: MADE, render: { title: TITLE },
  artifacts: { screenshot: `${ORIGIN}/v1/captures/${CAP}/artifacts/screenshot`, html: 'x', text: ORIGIN + TEXT_PATH }, ...over,
});
const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };

/** What the section says: its parts by class name, and the button if there is one. */
function read(section) {
  const text = (selector) => section.querySelector(selector)?.textContent ?? null;
  const button = section.querySelector('button');
  return { title: text('.captured-text-title'), note: text('.captured-text-note'), text: text('blockquote'), button: button && button.textContent, press: () => button.click() };
}

/** The page of the capture in the dashboard. */
async function dashboard(capture, answer) {
  const page = await openDashboard(`#/captures/${CAP}`, { [`GET /v1/captures/${CAP}`]: [200, capture], [`GET ${TEXT_PATH}`]: answer });
  const section = page.view.querySelectorAll('section').find((el) => el.querySelector('h2')?.textContent === 'Text of this page');
  return { section, document: page.document, heard: page.heard, sent: page.sent.map(([, path]) => path), alts: page.view.querySelectorAll('img').map((img) => img.alt) };
}

/** The script of the public page, with the section and the place of the screenshot. */
async function publicPage(capture, [status, text] = [404, '']) {
  const html = await htmlVerifyResponse(CAP, ORIGIN, 'no-store', { url: URL_A, completedAt: MADE, verified: true, since: MADE, timeConfirmed: false }).text();
  const document = miniDocument();
  const place = (id, tag = 'div') => { const el = document.createElement(tag); el.id = id; document.body.appendChild(el); return el; };
  const section = place('captured-text', 'section');
  section.hidden = true;
  const wrap = place('screenshot-wrap');
  const result = { innerHTML: '', classList: { add() {} } };
  const sent = [];
  const fetch = async (url) => {
    sent.push(url.replace(ORIGIN, ''));
    if (url.includes('/v1/verify/')) return { ok: true, json: async () => ({ verified: true, capture: { id: CAP, url: URL_A, completedAt: MADE }, signing: {}, checks: [] }) };
    if (url.endsWith('/text')) return { ok: status < 400, status, text: async () => text };
    return { ok: capture !== null, json: async () => capture };
  };
  const page = {
    getElementById: (id) => ({ result, loading: { style: {} } })[id] ?? document.getElementById(id),
    querySelector: () => null, createElement: document.createElement,
  };
  const script = html.slice(html.indexOf('<script>') + '<script>'.length, html.lastIndexOf('</script>'));
  // eslint-disable-next-line no-new-func
  new Function('document', 'fetch', 'navigator', 'window', script)(page, fetch, {}, {});
  await settle();
  return { html, section, document, sent, heard: [], alts: wrap.querySelectorAll('img').map((img) => img.alt) };
}

describe.each([['the page of a capture', dashboard], ['the public verification page', publicPage]])('%s', (_, show) => {
  it('has the title and the text of the captured page, as its words and not as markup', async () => {
    const { section, sent, heard } = await show(record(), [200, WORDS]);
    expect(section.hidden).toBe(false);
    expect(read(section)).toMatchObject({ title: `Title: ${TITLE}`, note: NOTE, text: WORDS, button: null });
    expect(section.querySelectorAll('img, b')).toEqual([]);
    expect(section.querySelector('blockquote').getAttribute('dir')).toBe('auto');
    expect(sent.filter((path) => path === TEXT_PATH)).toHaveLength(1);
    // Nobody asked for it to be read out
    expect(heard).toEqual([]);
    for (let el = section; el; el = el.parentNode) expect([el.getAttribute('role'), el.getAttribute('aria-live')]).toEqual([null, null]);
  });

  it('shows the first 2,000 characters of a long text and the rest on request, where reading goes on', async () => {
    const { section, document } = await show(record(), [200, LONG]);
    const before = read(section);
    expect(before.text).toBe(LONG.slice(0, 1999));
    expect(before.button).toBe('Show the whole text (3,499 characters)');
    before.press();
    expect(read(section)).toMatchObject({ text: LONG, button: null });
    expect(document.activeElement.textContent).toBe(LONG.slice(1999));
  });

  it('cuts a text without spaces, and no character in half', async () => {
    const { section } = await show(record(), [200, '\u{20BB7}\u91CE'.repeat(1500)]);
    expect(read(section).text).toBe('\u{20BB7}\u91CE'.repeat(1000));
  });

  it('says so when there is no text, or it could not be loaded', async () => {
    expect(read((await show(record(), [200, ''])).section)).toMatchObject({ note: 'WRL found no text in the HTML of this page.', text: null, button: null });
    expect(read((await show(record(), [500, ''])).section)).toMatchObject({ note: 'WRL could not load the text. Reload the page to try again.', text: null, button: null });
  });

  it('has no title line for an older capture', async () => {
    const { section, alts } = await show(record({ render: {} }), [200, WORDS]);
    expect(read(section)).toMatchObject({ title: null, text: WORDS });
    expect(alts[0]).toContain(`Screenshot of ${URL_A}`);
  });

  it('names the page in the text of the picture, and where its words are', async () => {
    const { alts } = await show(record(), [200, WORDS]);
    expect(alts).toHaveLength(1);
    expect(alts[0]).toContain(`Screenshot of \u201c${TITLE}\u201d, ${URL_A}`);
    expect(alts[0].endsWith(`. ${POINTER}`)).toBe(true);
  });

  it('has no such section for a file', async () => {
    const { section, sent } = await show(record({ artifacts: { resource: `${ORIGIN}/v1/captures/${CAP}/artifacts/resource` } }), [404, '']);
    expect(section?.hidden ?? true).toBe(true);
    expect(sent).not.toContain(TEXT_PATH);
  });
});

describe('the public verification page', () => {
  it('asks for no text when WRL withholds the capture or does not know it', async () => {
    for (const capture of [null, { id: CAP, status: 'quarantined', url: URL_A, completedAt: MADE }]) {
      const { section, sent } = await publicPage(capture);
      expect(section.hidden).toBe(true);
      expect(sent).not.toContain(TEXT_PATH);
    }
  });

  it('has the section outside of the part that is read out by itself, hidden until there is something in it', async () => {
    const { html } = await publicPage(record());
    const at = html.indexOf('<section id="captured-text"');
    expect(html.slice(at, html.indexOf('</section>', at))).toMatch(/hidden[\s\S]*<h2[^>]*>Text of this page<\/h2>/);
    expect(html.indexOf('aria-live="polite"></div>')).toBeLessThan(at);
  });
});
