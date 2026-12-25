// tva
// Phase 0370: a citation to copy on the verification page and on the page of a
// capture, and the title of the page in the signed bundle.
import { env } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { unzipSync } from 'fflate';
import { fetchMock } from './fetch-mock.js';
import { cleanDb } from './fixtures.js';
import { miniDocument } from './mini-dom.js';
import { createCapture, getCapture } from '../src/db.js';
import { performCapture } from '../src/capture.js';
import { performVerification } from '../src/verify.js';
import { citation } from '../src/citation.js';
import { escapeHtml, htmlVerifyResponse } from '../src/verify-page.js';
import { AUTH_JS } from '../src/ui/ui-auth.js';
import { QUALIFIED_JS } from '../src/ui/ui-qualified.js';
import { SCHEDULES_JS } from '../src/ui/ui-schedules.js';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { CASES_JS } from '../src/ui/ui-cases.js';
import { EXHIBITS_JS } from '../src/ui/ui-exhibits.js';
import { POLL_JS } from '../src/ui/ui-poll.js';
import { SUBMIT_VIEW_JS } from '../src/ui/ui-submit.js';
import { DETAIL_VIEW_JS } from '../src/ui/ui-detail.js';

const ID = 'cap_' + '9d'.repeat(16);
const HEX = 'be'.repeat(32);
const LINK = `https://api.webresourceledger.com/v1/verify/${ID}`;
const FACTS = { id: ID, title: 'Rates & fees', url: 'https://example.com/rates?a=1', completedAt: '2026-12-25T13:51:07.123Z', fileHash: `sha256:${HEX}`, link: LINK };
const TEXT = `"Rates & fees". https://example.com/rates?a=1 (captured 25 December 2026, 13:51:07 UTC by Web Resource Ledger). ${LINK} (SHA-256 of the signed file: ${HEX})`;

describe('citation', () => {
  it('has title, address, time in UTC, the link to check it and the hash of the file', () => {
    expect(citation(FACTS).text).toBe(TEXT);
  });

  it('starts with the address when the page has no title', () => {
    for (const title of [undefined, null, '']) {
      expect(citation({ ...FACTS, title }).text).toBe(TEXT.replace('"Rates & fees". ', ''));
      expect(citation({ ...FACTS, title }).bibtex).toContain('title = {{https://example.com/rates?a=1}},');
      expect(citation({ ...FACTS, title }).ris).toContain('TI  - https://example.com/rates?a=1\r\n');
    }
  });

  it('is a BibTeX entry', () => {
    expect(citation(FACTS).bibtex).toBe([
      `@misc{${ID},`,
      '  title = {{Rates \\& fees}},',
      '  url = {https://example.com/rates?a=1},',
      '  urldate = {2026-12-25},',
      `  note = {Captured 25 December 2026, 13:51:07 UTC by Web Resource Ledger. \\url{${LINK}} (SHA-256 of the signed file: ${HEX})}`,
      '}',
      '',
    ].join('\n'));
  });

  it('is a RIS record', () => {
    expect(citation(FACTS).ris).toBe([
      'TY  - ELEC',
      `ID  - ${ID}`,
      'TI  - Rates & fees',
      'UR  - https://example.com/rates?a=1',
      'Y2  - 2026/12/25/',
      `N1  - Captured 25 December 2026, 13:51:07 UTC by Web Resource Ledger. ${LINK} (SHA-256 of the signed file: ${HEX})`,
      'ER  - ',
      '',
    ].join('\r\n'));
  });

  it('is a whole BibTeX entry whatever the page calls itself', () => {
    const { bibtex } = citation({ ...FACTS, title: '} a_b {100%} #1 $5 ^x ~y \\input{z}', url: 'https://example.com/?q={a}\\b' });
    expect(bibtex).toContain('  title = {{\\textbraceright{} a\\_b \\textbraceleft{}100\\%\\textbraceright{} \\#1 \\$5 \\textasciicircum{}x \\textasciitilde{}y \\textbackslash{}input\\textbraceleft{}z\\textbraceright{}}},\n');
    expect(bibtex).toContain('  url = {https://example.com/?q=%7Ba%7D%5Cb},\n');
    expect(bibtex.split('{')).toHaveLength(bibtex.split('}').length);
  });

  it('can go into a link when a title ends in half a character', () => {
    const { bibtex, ris } = citation({ ...FACTS, title: 'Rates \ud83d' });
    expect(() => encodeURIComponent(bibtex + ris)).not.toThrow();
  });

  it('needs nothing from outside, because the dashboard takes its source', () => {
    // eslint-disable-next-line no-new-func
    expect(new Function(`return ${citation.toString()}`)()(FACTS)).toEqual(citation(FACTS));
  });
});

describe('Cite on the verification page', () => {
  const CARD = { url: FACTS.url, title: FACTS.title, completedAt: FACTS.completedAt, verified: true, since: FACTS.completedAt, timeConfirmed: true, httpStatus: 200, fileHash: FACTS.fileHash, keyId: 'ab487612' };
  const page = (card) => htmlVerifyResponse(ID, 'https://api.webresourceledger.com', 'no-store', { ...CARD, ...card }).text();
  const cite = async (card) => (await page(card)).split('<script>')[0].match(/<details class="cite">[\s\S]*?<\/details>/)?.[0];

  it('has the text and both files without a script', async () => {
    const html = await cite();
    expect(html).toContain('<summary>Cite</summary>');
    expect(html).toContain(`<p id="cite-text">${escapeHtml(TEXT)}</p>`);
    const files = [...html.matchAll(/<a class="btn btn--ghost" href="data:([^,]+),([^"]+)" download="([^"]+)">([^<]+)<\/a>/g)].map(([, type, data, name, label]) => [label, name, type, decodeURIComponent(data)]);
    expect(files).toEqual([
      ['Download BibTeX', `${ID}.bib`, 'application/x-bibtex;charset=utf-8', citation(FACTS).bibtex],
      ['Download RIS', `${ID}.ris`, 'application/x-research-info-systems;charset=utf-8', citation(FACTS).ris],
    ]);
  });

  it('shows the button to copy only with a script', async () => {
    expect(await cite()).toContain('<button type="button" class="btn btn--ghost" id="cite-copy" hidden>Copy</button>');
  });

  it('is not there for a record that did not pass', async () => {
    expect(await cite({ verified: false })).toBeUndefined();
  });

  it('goes when the data the page loads says that the record did not pass', async () => {
    const script = (await page()).split('<script>')[1].split('</script>')[0];
    const element = () => ({ classList: { add() {} }, style: {} });
    const elements = { result: element(), loading: element() };
    const removed = [];
    const document = { getElementById: (id) => elements[id] ?? null, querySelector: (selector) => ({ remove: () => removed.push(selector) }) };
    // eslint-disable-next-line no-new-func
    new Function('document', 'fetch', 'navigator', 'window', script)(document, async () => ({ ok: true, json: async () => ({ verified: false, checks: [] }) }), {}, {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(removed).toEqual(['.file-check', '.cite']);
  });

  it('escapes what the page calls itself', async () => {
    const html = await cite({ title: '<img src=x onerror=alert(1)>"' });
    expect(html).not.toContain('<img');
    expect(html).toContain('&quot;&lt;img src=x onerror=alert(1)&gt;&quot;&quot;.');
  });
});

describe('the times on the verification page', () => {
  it('are in UTC for every reader', async () => {
    const script = (await htmlVerifyResponse(ID, 'https://verify.test', 'no-store').text()).split('<script>')[1];
    // eslint-disable-next-line no-new-func
    const fmtDate = new Function(`${script.match(/function fmtDate[\s\S]*?\n {2}\}/)[0]}\nreturn fmtDate;`)();
    expect(script).toContain("timeZone: 'UTC'");
    expect(fmtDate('2026-12-25T13:51:07.123Z')).toMatch(/01:51.PM UTC/);
  });
});

describe('Cite on the page of a capture', () => {
  const SOURCE = [AUTH_JS, QUALIFIED_JS, SCHEDULES_JS, SITES_JS, CASES_JS, EXHIBITS_JS, POLL_JS, SUBMIT_VIEW_JS, DETAIL_VIEW_JS].join('\n');
  const CAPTURE = {
    id: ID, status: 'complete', url: FACTS.url, createdAt: '2026-12-25T13:50:00.000Z', completedAt: FACTS.completedAt, warnings: [],
    render: { title: FACTS.title, httpStatus: 200 }, artifacts: { screenshot: 's', html: 'h', text: 't' }, wacz: { url: 'w', size: 4, bundleHash: 'sha256:aa', sha256: FACTS.fileHash },
  };

  async function open(capture) {
    const document = miniDocument();
    const copied = [];
    const navigator = { clipboard: { writeText: (text) => { copied.push(text); return Promise.resolve(); } } };
    const request = (path) => Promise.resolve({ ok: true, status: 200, headers: new Headers(), json: () => Promise.resolve(path === `/v1/captures/${ID}` ? capture : { data: [] }) });
    // eslint-disable-next-line no-new-func
    const ui = new Function('document', 'location', 'window', 'navigator', 'request', 'setTimeout', 'setInterval', 'clearInterval', `${SOURCE}
      apiFetch = request;
      _authMethod = 'session';
      return { renderDetail, mountDetail };`)(
      document, { hash: `#/captures/${ID}` }, { addEventListener() {}, location: { origin: 'https://api.webresourceledger.com' } }, navigator, request, () => 0, () => 0, () => {});
    ui.renderDetail(ID);
    ui.mountDetail(ID);
    const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
    await settle();
    const view = document.getElementById('view');
    const section = view.querySelectorAll('section').find((s) => s.children[0]?.textContent === 'Cite');
    return { section, copied, settle };
  }

  it('has the same words as the verification page, to copy and as files', async () => {
    const { section, copied, settle } = await open(CAPTURE);
    expect(section.textContent).toContain(TEXT);
    section.querySelectorAll('button').find((b) => b.textContent === 'Copy').click();
    await settle();
    expect(copied).toEqual([TEXT]);
    expect(section.querySelectorAll('[role="status"]')[0].textContent).toBe('Copied.');
    expect(section.querySelectorAll('a').map((a) => [a.textContent, a.download, decodeURIComponent(a.href.split(',')[1])])).toEqual([
      ['Download BibTeX', `${ID}.bib`, citation(FACTS).bibtex],
      ['Download RIS', `${ID}.ris`, citation(FACTS).ris],
    ]);
  });

  it('is not there without a signed file', async () => {
    expect((await open({ ...CAPTURE, wacz: undefined })).section).toBeUndefined();
  });
});

describe('the page in pages.jsonl of the signed bundle', () => {
  const PAGE = 'https://example.com/';
  const bundled = async (html) => {
    fetchMock.get('https://example.com').intercept({ path: '/', method: 'GET' }).reply(200, 'ok', { headers: { 'content-type': 'text/html' } });
    await createCapture(env.DB, ID, PAGE, '1.2.3.4', 'cite');
    await performCapture(env, PAGE, '1.2.3.4', ID, 'cite', undefined, async () => ({ screenshot: new Uint8Array([1]), html, partial: false, render: { httpStatus: 200 }, consent: null }));
    const record = await getCapture(env.DB, ID);
    const files = unzipSync(new Uint8Array(await (await env.BUCKET.get(record.wacz.key)).arrayBuffer()));
    expect((await performVerification(env, ID)).result.verified).toBe(true);
    return JSON.parse(new TextDecoder().decode(files['pages/pages.jsonl']).split('\n')[1]);
  };

  beforeEach(async () => { await cleanDb(env.DB); fetchMock.activate(); fetchMock.disableNetConnect(); });
  afterEach(() => fetchMock.deactivate());

  it('has the title of the page', async () => {
    expect((await bundled('<html><head><title>Rates &amp; fees</title></head><body><p>From 24</p></body></html>')).title).toBe('Rates & fees');
  });

  it('has the address of a page without a title', async () => {
    expect((await bundled('<html><head></head><body><p>From 24</p></body></html>')).title).toBe(PAGE);
  });
});
