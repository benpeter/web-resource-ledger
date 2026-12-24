// tva
// The PDF step of a case report (phase 0301) in a real Chromium: the PDF is
// made, and nothing the page names is loaded. test/case-report.test.js covers
// the rest of the report without a browser.
import { env } from 'cloudflare:test';
import { describe, it, expect, inject } from 'vitest';
import { PDFDocument, PDFName } from 'pdf-lib';
import { htmlToPdf } from '../../src/pdf.js';
import { buildReportRecord, buildReportNotes, reportHtml, reportFooter } from '../../src/case-report.js';

const hash = (c) => 'sha256:' + c.repeat(64);
const caseRecord = { id: 'case_' + 'a'.repeat(32), name: 'Северный ветер 日本語', description: 'مرحبا\nline two', createdAt: '2026-12-23T09:00:11.002Z' };
const items = (count) => Array.from({ length: count }, (_, i) => ({
  itemNo: i + 1, captureId: 'cap_' + String(i + 1).padStart(32, '0'), status: 'complete', url: `https://example.com/${i + 1}?${'q'.repeat(i % 200)}`,
  createdAt: '2026-12-23T09:01:02.120Z', completedAt: '2026-12-23T09:01:38.544Z', addedAt: '2026-12-23T09:01:02.120Z', note: i % 5 ? '' : 'Заметка о странице',
  renderQuality: 'full', render: { httpStatus: 200 },
  wacz: { key: `captures/${hash('d')}.wacz`, bundleHash: hash('b'), size: 1, keyId: 'ab487612', timestampStatus: 'present', qualifiedTimestampStatus: 'skipped' },
}));

function report(count, words = {}) {
  const captures = items(count);
  const record = buildReportRecord(caseRecord, captures, { origin: 'https://api.wrl.test', generatedAt: '2026-12-24T14:12:38.471Z', notes: true });
  const notes = { ...buildReportNotes(caseRecord, captures), ...words };
  return { html: reportHtml(record, notes, { fileName: 'wrl-case-report-case-20261224T141238Z.zip', timestamp: true }), footer: reportFooter(record) };
}

describe('the PDF of a case report', () => {
  it('has pages, tags and an outline for the most captures a case can hold', async () => {
    const { html, footer } = report(500);
    const started = Date.now();
    const pdf = await htmlToPdf(env.BROWSER, html, footer);
    console.log(`PDF of 500 captures: ${pdf.length} bytes in ${Date.now() - started} ms`);
    expect(pdf).toBeInstanceOf(Uint8Array);
    const doc = await PDFDocument.load(pdf);
    expect(doc.getTitle()).toBe('Case report: Северный ветер 日本語');
    expect(doc.getPageCount()).toBeGreaterThan(20);
    for (const part of ['StructTreeRoot', 'Outlines']) expect(doc.catalog.has(PDFName.of(part))).toBe(true);
  });

  it('loads nothing, even if a note got into the page as markup', async () => {
    const at = (name) => `http://127.0.0.1:${inject('testServerPort')}/hit/${name}`;
    await fetch(at('control'));
    const markup = `<link rel="stylesheet" href="${at('css')}"><link rel="preload" as="fetch" href="${at('preload')}"><link rel="prefetch" href="${at('prefetch')}">
      <style>@import url(${at('import')}); @font-face { font-family: f; src: url(${at('font')}) } body { font-family: f; background: url(${at('background')}) }</style>
      <img src="${at('img')}" onerror="fetch('${at('onerror')}')"><script>fetch('${at('script')}')</script><script src="${at('src')}"></script>
      <iframe src="${at('iframe')}"></iframe><object data="${at('object')}"></object><video src="${at('video')}"></video>
      <svg><image href="${at('svg')}"/></svg>`;
    const { html, footer } = report(1, { description: 'PLACE' });
    expect(html).toContain('PLACE');
    const pdf = await htmlToPdf(env.BROWSER, html.replace('PLACE', () => markup), footer);
    expect(new TextDecoder().decode(pdf.subarray(0, 5))).toBe('%PDF-');
    // A page that wants to go elsewhere may fail to print, but doesn't get there
    await htmlToPdf(env.BROWSER, html.replace('PLACE', () => `<meta http-equiv="refresh" content="0;url=${at('refresh')}">`), footer)
      .catch((err) => expect(err.message).toContain('Printing failed'));
    expect(await (await fetch(at('').replace('/hit/', '/hits'))).json()).toEqual(['control']);
  });
});
