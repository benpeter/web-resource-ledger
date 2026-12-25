// tva
/**
 * PDF exhibits (phase 0323), made in the browser. Here the PDF is written with
 * stand-ins for what needs a canvas; test/integration/exhibits.test.js makes
 * one from a screenshot in a real browser.
 */

import { describe, it, expect } from 'vitest';
import { PDFDocument, PDFName } from 'pdf-lib';
import { AUTH_JS } from '../src/ui/ui-auth.js';
import { CASES_JS } from '../src/ui/ui-cases.js';
import { MANY_JS } from '../src/ui/ui-many.js';
import { DETAIL_VIEW_JS } from '../src/ui/ui-detail.js';
import { EXHIBITS_JS } from '../src/ui/ui-exhibits.js';
import { POLL_JS } from '../src/ui/ui-poll.js';
import { QUALIFIED_JS } from '../src/ui/ui-qualified.js';
import { SCHEDULES_JS } from '../src/ui/ui-schedules.js';
import { SETTINGS_JS } from '../src/ui/ui-settings.js';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { SUBMIT_VIEW_JS } from '../src/ui/ui-submit.js';
import { htmlDashboard } from '../src/ui/ui-shell.js';
import { miniDocument } from './mini-dom.js';

const cap = (n) => 'cap_' + String(n).padStart(32, '0');
const hash = (c) => 'sha256:' + c.repeat(64);

/** A capture as GET /v1/captures/{id} gives it. */
const record = (n, over = {}) => ({
  id: cap(n), status: 'complete', url: `https://example.com/${n}`, createdAt: '2026-12-24T10:00:00.000Z', completedAt: '2026-12-24T10:01:02.500Z',
  renderQuality: 'full', warnings: [], artifacts: { screenshot: 'x' }, render: { httpStatus: 200, title: 'About us' },
  captureSettings: { viewport: { width: 1280, height: 720 }, browserLocation: { colo: 'DFW', country: 'US' } },
  wacz: { bundleHash: hash('b'), sha256: hash('d'), size: 1 }, verifyUrl: `https://api.wrl.test/v1/verify/${cap(n)}`, timestamps: { standard: true, qualified: false }, ...over,
});

const { exhibits_paper, exhibits_layout, exhibits_make } = new Function(`${QUALIFIED_JS}\n${EXHIBITS_JS}
  return { exhibits_paper, exhibits_layout, exhibits_make };`)();

/** Stands in for the browser: pictures of `bytes` bytes, and letters that are all half as wide as high. */
function fakeTools(records, { height = 16000, bytes = 1000, more = [] } = {}) {
  const drawn = [];
  const closed = [];
  return {
    drawn, closed,
    measure: (text, size) => text.length * size * 0.5,
    textImage: (text) => { drawn.push(text); return Promise.resolve({ jpeg: new Blob([new Uint8Array(10)]), width: 40, height: 10 }); },
    load(id) {
      const data = records.find((r) => r.id === id);
      if (!data) return Promise.reject(new Error('gone'));
      if (data.artifacts.resource) return Promise.resolve({ data, close() {} });
      const slices = [];
      return Promise.resolve({
        data, sha256: 'e'.repeat(64), more, width: 2560, height, slices,
        slice(top, high, width) { slices.push([top, high]); return Promise.resolve({ jpeg: new Blob([new Uint8Array(bytes)]), width, height: Math.round(width * high / 2560) }); },
        close() { closed.push(id); },
      });
    },
  };
}

const latin1 = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return s; };

async function make(records, options = {}, tools = fakeTools(records)) {
  const items = records.map((r, i) => ({ id: r.id, itemNo: options.single ? null : i + 1 }));
  const result = await exhibits_make(items, { label: 'Exhibit A', paper: 'letter', size: 'sharp', name: 'northwind', ...options }, tools);
  const files = await Promise.all(result.files.map(async (file) => {
    const bytes = new Uint8Array(await file.blob.arrayBuffer());
    return { ...file, bytes, text: latin1(bytes), doc: await PDFDocument.load(bytes) };
  }));
  return { ...result, files, tools };
}
/** The texts of a page of the PDF, which are not compressed. */
const lines = (text) => [...text.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, '$1'));

describe('the paper', () => {
  it('is letter in the US and Canada, and A4 elsewhere', () => {
    for (const language of ['en-US', 'es-US', 'fr-CA', 'en']) expect([language, exhibits_paper(language)]).toEqual([language, 'letter']);
    for (const language of ['en-GB', 'de', 'de-DE', 'fr', 'ja', '', undefined, 'not a language']) expect([language, exhibits_paper(language)]).toEqual([language, 'a4']);
  });
});

describe('the pages of a screenshot', () => {
  it.each(['letter', 'a4'])('show all of it on %s, with a small overlap and normal text at 6.5 pt or more', (paper) => {
    const { scale, slices, width } = exhibits_layout(1280, 8000, paper);
    expect(16 * scale).toBeGreaterThanOrEqual(6.5);
    expect(1280 * scale).toBeLessThanOrEqual(width - 70);
    expect(slices[0].top).toBe(0);
    expect(slices.at(-1).top + slices.at(-1).height).toBe(8000);
    slices.slice(1).forEach((s, i) => expect(slices[i].top + slices[i].height - s.top).toBe(48));
    expect(slices).toHaveLength(5);
  });

  it('are one for a short page, also when the overlap alone is left', () => {
    expect(exhibits_layout(1280, 720, 'letter').slices).toEqual([{ top: 0, height: 720 }]);
    const full = exhibits_layout(1280, 8000, 'letter').slices[0].height;
    expect(exhibits_layout(1280, full, 'letter').slices).toHaveLength(1);
    expect(exhibits_layout(1280, full + 1, 'letter').slices).toHaveLength(2);
  });

  it('do not blow up a phone page, and lie on their side for a wide one', () => {
    expect(exhibits_layout(390, 3000, 'a4').scale).toBe(0.75);
    const wide = exhibits_layout(1920, 5000, 'letter');
    expect([wide.width, wide.height]).toEqual([792, 612]);
  });
});

describe('the PDF', () => {
  it('has a first page and the screenshot for each capture, on the paper that was chosen', async () => {
    const { files, skipped, tools } = await make([record(1), record(2)]);
    expect(skipped).toEqual([]);
    expect(files.map((f) => f.name)).toEqual(['wrl-exhibits-northwind-items-1-to-2.pdf']);
    const [{ doc }] = files;
    expect(doc.getPageCount()).toBe(12);
    expect(doc.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    expect(doc.getTitle()).toBe('Exhibit A-1 to A-2');
    expect(tools.closed).toEqual([cap(1), cap(2)]);
    expect((await make([record(1)], { paper: 'a4' })).files[0].doc.getPage(3).getSize()).toEqual({ width: 595.28, height: 841.89 });
  });

  it('names address, time, capture, exhibit and page at the foot of each page', async () => {
    const { files: [{ text }] } = await make([record(1), record(2)]);
    const all = lines(text);
    const count = (line) => all.filter((l) => l === line).length;
    expect(count('Exhibit A-2')).toBe(6 + 1); // and once at the top of its first page
    for (let page = 1; page <= 6; page++) expect(count(`Page ${page} of 6`)).toBe(2);
    expect(count(`Captured 24 December 2026, 10:01:02 UTC by Web Resource Ledger, ${cap(2)}`)).toBe(6);
    expect(count('https://example.com/2')).toBe(6 + 1);
  });

  it('says on the first page what the picture is, what is wrong with it, and that it is a copy', async () => {
    const { files: [{ text, doc }] } = await make([record(1, {
      render: { httpStatus: 403, title: 'Pardon (our) \\ interruption', finalUrl: 'https://example.com/moved' },
      warnings: [{ code: 'http_error', label: 'HTTP 403', text: 'The site answered with HTTP 403.' }],
    })]);
    const first = lines(text.slice(0, text.indexOf('Page 1 of 6'))).join(' ');
    for (const words of [
      'Pardon (our) \\ interruption', 'https://example.com/moved', '24 December 2026, 10:01:02 UTC', 'DFW, US (Cloudflare data center)', cap(1),
      `Signed file ${hash('d')}`, `Manifest hash ${hash('b')}`, 'sha256:' + 'e'.repeat(64), `https://api.wrl.test/v1/verify/${cap(1)}`, 'Standard (RFC 3161)', 'HTTP 403. The site answered with HTTP 403.',
      'The next 5 pages show the screenshot', 'repeats the last 48 px', 'What the pictures show', "What they don't show",
      'This PDF is a copy for reading.', 'The evidence is the signed file (WACZ)',
    ]) expect(first).toContain(words);
    const links = doc.getPage(0).node.Annots();
    expect(links.size()).toBe(1);
    expect(text).toContain(`/URI (https://api.wrl.test/v1/verify/${cap(1)})`);
  });

  // Phase 0330: a page of more than 8,000 px has several screenshots
  it('has all screenshots of a long page one below the other, and the hash of each', async () => {
    const records = [record(1)];
    const { files: [{ text, doc }] } = await make(records, {}, fakeTools(records, { height: 2 * 18060, more: ['f'.repeat(64), 'a'.repeat(64)] }));
    expect(doc.getPageCount()).toBe(1 + 12);
    const first = lines(text.slice(0, text.indexOf('Page 1 of 13'))).join(' ');
    for (const words of [
      'The next 12 pages show the 3 screenshots WRL took of the page, one below the other, cut from top to bottom.',
      'Together the screenshots are 1,280 px wide and 18,060 px high.',
      'Screenshot hash sha256:' + 'e'.repeat(64), 'Screenshot 2 hash sha256:' + 'f'.repeat(64), 'Screenshot 3 hash sha256:' + 'a'.repeat(64),
    ]) expect(first).toContain(words);
  });

  it('draws what its fonts do not have, and writes the rest as text', async () => {
    const { files: [{ text, doc }], tools } = await make([record(1, { render: { title: 'Ледокол' } })], { label: 'Anlage „Ä“ – 5 €' });
    expect(tools.drawn).toEqual(['Ледокол']);
    expect(text).toContain('(Anlage \\204\\304\\223 \\226 5 \\200-1) Tj');
    expect(doc.getTitle()).toBe('Anlage „Ä“ – 5 €-1');
  });

  it('shortens a long address at the foot, and has all of it on the first page', async () => {
    const url = 'https://example.com/?q=' + 'abcdefghij'.repeat(90);
    const { files: [{ text }] } = await make([record(1, { url })]);
    const all = lines(text);
    expect(all.join('')).toContain(url);
    expect(all.filter((l) => l.endsWith('\\205'))).toHaveLength(6);
  });

  it('has no exhibit line without a label, and no number for a single capture', async () => {
    const none = await make([record(1)], { label: '' });
    expect(none.files[0].text).not.toContain('Exhibit');
    expect(lines(none.files[0].text)).toContain('Item 1');
    const single = await make([record(1)], { single: true, name: undefined });
    expect(lines(single.files[0].text)).toContain('Exhibit A');
    expect(single.files[0].name).toBe(`wrl-exhibit-example.com-${cap(1)}.pdf`);
  });

  it('has only the first page for a file such as a PDF, and says why', async () => {
    const { files: [{ doc, text }] } = await make([record(1, { artifacts: { resource: 'x' }, render: null })]);
    expect(doc.getPageCount()).toBe(1);
    expect(lines(text).join(' ')).toContain('The address answered with a file, such as a PDF, so there is no screenshot.');
    expect(lines(text)).toContain('Page 1 of 1');
  });

  it('does not speak of a signed file that a capture does not have', async () => {
    const { files: [{ text, doc }] } = await make([record(1, { wacz: undefined, verifyUrl: undefined, timestamps: undefined })]);
    expect(lines(text).join(' ')).toContain('WRL could not make a signed file of this capture.');
    expect(text).not.toContain('The evidence is');
    expect(doc.getPage(0).node.get(PDFName.of('Annots'))).toBeUndefined();
  });
});

describe('several files', () => {
  it('start after 20 captures', async () => {
    const { files } = await make(Array.from({ length: 41 }, (_, i) => record(i + 1)));
    expect(files.map((f) => f.name)).toEqual([
      'wrl-exhibits-northwind-items-1-to-20.pdf', 'wrl-exhibits-northwind-items-21-to-40.pdf', 'wrl-exhibits-northwind-items-41-to-41.pdf',
    ]);
  });

  it('start before a capture that would not fit, and small ones stay under 5 MB', async () => {
    const records = [record(1), record(2), record(3)];
    const { files } = await make(records, { size: 'small' }, fakeTools(records, { bytes: 480_000 })); // 2.4 MB each
    expect(files.map((f) => f.doc.getPageCount())).toEqual([12, 6]);
    for (const { bytes } of files) expect(bytes.length).toBeLessThanOrEqual(5_000_000);
  });

  it('name the captures that could not be drawn, and leave no gap in silence', async () => {
    const records = [record(1), record(2), record(3)];
    const tools = fakeTools([records[0], records[2]]);
    const { files, skipped } = await make(records, {}, tools);
    expect(skipped).toEqual([2]);
    expect(files[0].doc.getPageCount()).toBe(12);
    expect((await make([record(1)], {}, fakeTools([]))).files).toEqual([]);
  });

  it('report progress, and end when they are stopped', async () => {
    const seen = [];
    const records = [record(1), record(2), record(3)];
    const { files } = await make(records, { onProgress: (n) => seen.push(n), stopped: () => seen.length === 2 });
    expect(seen).toEqual([1, 2]);
    expect(files).toEqual([]);
  });
});

describe('in the dashboard', () => {
  const CASE = 'case_' + 'a'.repeat(32);
  const counts = (c) => ({ captures: 0, complete: 0, pending: 0, failed: 0, quarantined: 0, ...c });
  const item = (n, over = {}) => ({ itemNo: n, note: '', id: cap(n), status: 'complete', url: `https://example.com/${n}`, createdAt: '2026-12-24T10:00:00.000Z', completedAt: '2026-12-24T10:01:00.000Z', warnings: [], ...over });

  function open(language = 'en-US') {
    const document = miniDocument();
    const made = [];
    const answers = [];
    const ui = new Function('document', 'location', 'window', 'navigator', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'URL', 'made', 'answers', `
      ${[AUTH_JS, QUALIFIED_JS, SCHEDULES_JS, SITES_JS, POLL_JS, SETTINGS_JS, CASES_JS, EXHIBITS_JS, MANY_JS, SUBMIT_VIEW_JS, DETAIL_VIEW_JS].join('\n')}
      _authMethod = 'session';
      exhibits_make = function(items, options) { made.push([items, options]); return new Promise(function(resolve) { answers.push(resolve); }); };
      return { cases_buildPage, exhibits_captureForm };`)(
      document, { hash: '' }, { addEventListener() {} }, { language }, () => 0, () => 0, () => {}, () => {},
      { createObjectURL: () => 'blob:1', revokeObjectURL() {} }, made, answers,
    );
    const view = document.getElementById('view');
    return {
      ui, document, view, made, answers,
      settle: async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); },
      button: (label) => view.querySelectorAll('button').find((b) => b.textContent === label),
      byLabel: (label) => document.getElementById(view.querySelectorAll('label').find((l) => l.textContent === label)?.htmlFor),
    };
  }

  async function openCase(items, language) {
    const page = open(language);
    const box = page.document.createElement('div');
    page.view.appendChild(box);
    page.case = page.ui.cases_buildPage(box, { id: CASE, name: 'Northwind Ltd' });
    const complete = items.filter((i) => i.status === 'complete').length;
    page.case.update({ id: CASE, name: 'Northwind Ltd', description: '', captures: items, counts: counts({ captures: items.length, complete }), share: null });
    page.button('Make exhibits').click();
    return page;
  }

  it('is in the script, which still parses', async () => {
    const script = (await htmlDashboard().text()).match(/<script>([\s\S]*)<\/script>/)[1];
    expect(script).toContain('function exhibits_make(');
    // eslint-disable-next-line no-new-func
    expect(() => new Function(script)).not.toThrow();
    expect(EXHIBITS_JS).not.toContain('innerHTML');
  });

  it('asks for label, paper and size, and makes the finished captures of a case', async () => {
    const page = await openCase([item(1), item(2, { status: 'failed' }), item(3)]);
    expect(page.byLabel('Exhibit label (optional)')).toBe(page.document.activeElement);
    expect(page.byLabel('Paper').value).toBe('letter');
    expect(page.byLabel('File size').value).toBe('sharp');
    expect(page.view.textContent).toContain('A PDF with the screenshots of this case, cut into pages');
    expect(page.view.textContent).toContain('1 item has no finished capture and is left out.');
    page.byLabel('Exhibit label (optional)').value = ' Exhibit A ';
    page.byLabel('File size').value = 'small';
    page.button('Make PDF').click();
    const [items, options] = page.made[0];
    expect(items.map((i) => i.itemNo)).toEqual([1, 3]);
    expect(options).toMatchObject({ label: 'Exhibit A', paper: 'letter', size: 'small', name: 'northwind-ltd' });
    options.onProgress(2, 2);
    expect(page.view.textContent).toContain('Drawing capture 2 of 2...');
    expect(options.stopped()).toBe(false);
    page.button('Stop').click();
    expect(options.stopped()).toBe(true);
  });

  it('lists the files with their size, and what is missing', async () => {
    const page = await openCase([item(1), item(2)], 'de-DE');
    expect(page.byLabel('Paper').value).toBe('a4');
    page.button('Make PDF').click();
    page.answers[0]({ files: [{ name: 'a.pdf', blob: new Blob([new Uint8Array(1_250_000)]) }, { name: 'b.pdf', blob: new Blob(['x']) }], skipped: [2] });
    await page.settle();
    const links = page.view.querySelectorAll('a').filter((a) => a.download);
    expect(links.map((a) => [a.download, a.textContent])).toEqual([['a.pdf', 'Save a.pdf (1.3 MB)'], ['b.pdf', 'Save b.pdf (1 B)']]);
    expect(page.view.textContent).toContain('Not in the PDF, because the screenshot did not load: item 2.');
    expect(page.button('Make PDF').disabled).toBe(false);
  });

  it('says so when a case has nothing to show', async () => {
    const page = await openCase([item(1, { status: 'pending', completedAt: undefined })]);
    expect(page.view.textContent).toContain('This case has no finished captures yet.');
    expect(page.button('Make PDF').hidden).toBe(true);
  });

  it('is on the page of a capture', async () => {
    const page = open();
    page.view.appendChild(page.ui.exhibits_captureForm(record(7)));
    page.button('Make an exhibit (PDF)').click();
    page.byLabel('Exhibit label (optional)').value = 'Exhibit C';
    page.button('Make PDF').click();
    expect(page.made[0][0]).toEqual([{ id: cap(7), itemNo: null }]);
    expect(page.made[0][1]).toMatchObject({ label: 'Exhibit C', paper: 'letter' });
  });
});
