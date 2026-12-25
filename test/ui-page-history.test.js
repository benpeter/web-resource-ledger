// tva
/**
 * Page history in the dashboard (sites PR 8): the CSV an auditor asks for
 * and the route, pulled out of the view string like test/ui-sites.test.js.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { htmlDashboard } from '../src/ui/ui-shell.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const historyCsv = evalFromSource(SITES_JS, 'sites_historyCsv');
const historyHash = evalFromSource(SITES_JS, 'sites_historyHash');

const history = {
  url: 'https://example.com/pricing',
  versions: [
    { number: 2, textHash: 'sha256:b', captures: [{ id: 'cap_2', title: 'Pricing, €24', completedAt: '2026-10-15T06:00:00.000Z', source: 'publish', verifyUrl: 'https://x/v1/verify/cap_2' }] },
    { number: 1, textHash: 'sha256:a', captures: [
      { id: 'cap_1b', completedAt: '2026-10-08T06:00:00.000Z', source: 'check', verifyUrl: 'https://x/v1/verify/cap_1b' },
      { id: 'cap_1a', completedAt: '2026-10-01T06:00:00.000Z', source: 'request', verifyUrl: 'https://x/v1/verify/cap_1a' },
    ] },
  ],
};

describe('sites_historyCsv', () => {
  it('has one row per capture, oldest first, with URL, version, source, text and bundle hash and verification link', () => {
    expect(historyCsv(history).split('\n')).toEqual([
      'captured_at,capture_id,url,version,source,text_hash,bundle_hash,http_status,render_quality,verify_url,window,title',
      '2026-10-01T06:00:00.000Z,cap_1a,https://example.com/pricing,1,request,sha256:a,,,,https://x/v1/verify/cap_1a,1280 x 720,',
      '2026-10-08T06:00:00.000Z,cap_1b,https://example.com/pricing,1,check,sha256:a,,,,https://x/v1/verify/cap_1b,1280 x 720,',
      '2026-10-15T06:00:00.000Z,cap_2,https://example.com/pricing,2,publish,sha256:b,,,,https://x/v1/verify/cap_2,1280 x 720,"Pricing, €24"',
    ]);
  });

  it('leaves a missing text hash empty', () => {
    const csv = historyCsv({ versions: [{ number: 1, textHash: null, captures: [{ id: 'cap_1', completedAt: 't', source: 'request', verifyUrl: 'v' }] }] });
    expect(csv.split('\n')[1]).toBe('t,cap_1,,1,request,,,,,v,1280 x 720,');
  });
});

describe('the title of a page in a CSV', () => {
  it('is text in a spreadsheet, also when it starts like a formula', () => {
    const titled = (title) => historyCsv({ versions: [{ number: 1, captures: [{ id: 'cap_1', title, completedAt: 't', source: 'request', verifyUrl: 'v' }] }] }).split('\n')[1];
    expect(titled('=1+1')).toBe("t,cap_1,,1,request,,,,,v,1280 x 720,'=1+1");
    expect(titled('A "b"')).toBe('t,cap_1,,1,request,,,,,v,1280 x 720,"A ""b"""');
  });

  it('is saved with the mark that makes Excel read the file as UTF-8', () => {
    const saved = [];
    // eslint-disable-next-line no-new-func
    new Function('document', 'URL', 'Blob', 'setTimeout', `${SITES_JS}\nreturn sites_saveCsv;`)(
      { createElement: () => ({ click() {}, remove() {} }), body: { appendChild() {} } },
      { createObjectURL: (blob) => saved.push(blob.parts.join('')) }, function (parts) { this.parts = parts; }, () => {})('x', 'a,b');
    expect(saved).toEqual(['\ufeffa,b']);
  });
});

describe('page history route', () => {
  it('builds the link to a page history', () => {
    expect(historyHash('example.com', 'https://example.com/a b?x=1')).toBe('#/sites/example.com/history?url=https%3A%2F%2Fexample.com%2Fa%20b%3Fx%3D1');
  });

  it('routes #/sites/{host}/history', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('function renderPageHistory(');
    expect(html).toMatch(/\\\/history\\\?url=/);
    expect(html).toContain('Page history');
  });
});
