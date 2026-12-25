// tva
/**
 * Sites PR 9 in the dashboard: the check line names changed pages and says
 * when the sitemap has no last-modified dates; pages a check left for later
 * that are on record show as Out of date.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const checkSummary = evalFromSource(SITES_JS, 'sites_checkSummary');
const markOutOfDate = evalFromSource(SITES_JS, 'sites_markOutOfDate');
const stateLabel = evalFromSource(SITES_JS, 'sites_stateLabel');

describe('sites_checkSummary with changed pages', () => {
  it('names new and changed pages', () => {
    expect(checkSummary({ pagesRead: 7, newPages: 1, changedPages: 2, captured: 3, leftOutCount: 0, withLastmod: 7 }))
      .toBe('7 pages in the sitemap, 1 without a capture, 2 changed since their last capture, 3 captures started.');
    expect(checkSummary({ pagesRead: 7, newPages: 0, changedPages: 0, captured: 0, leftOutCount: 0, withLastmod: 7 }))
      .toBe('7 pages in the sitemap, all of them captured before, so nothing was captured.');
  });

  it('says when the sitemap has no last-modified dates', () => {
    expect(checkSummary({ pagesRead: 7, newPages: 0, changedPages: 0, captured: 0, leftOutCount: 0, withLastmod: 0 }))
      .toBe('7 pages in the sitemap, all of them captured before, so nothing was captured. The sitemap has no last-modified dates, so a check finds new pages but not edited ones.');
  });

  it('says when the sitemap seems to stamp all pages', () => {
    expect(checkSummary({ pagesRead: 6, newPages: 0, changedPages: 6, captured: 2, leftOutCount: 4, withLastmod: 6, allStamped: true }, true))
      .toBe('6 pages in the sitemap, 6 changed since their last capture, 2 captures started, 4 left for the next check. The sitemap may stamp all pages with the build time; if so, send the changed URLs in the hook call instead.');
  });
});

describe('sites_markOutOfDate', () => {
  it('marks pages on record that the last check left for later', () => {
    const pages = [
      { url: 'https://example.com/a', state: 'on_record' },
      { url: 'https://example.com/b', state: 'failed' },
      { url: 'https://example.com/c', state: 'on_record' },
    ];
    const lastCheck = { leftOut: [{ url: 'https://example.com/a' }, { url: 'https://example.com/b' }] };
    expect(markOutOfDate(pages, lastCheck).map((p) => p.state)).toEqual(['out_of_date', 'failed', 'on_record']);
    expect(stateLabel({ state: 'out_of_date' }).text).toBe('Out of date');
  });

  // Final pass on staging (2026-11-29): /limits/ was left out by the 17:54
  // check, captured by hand at 17:58, and still read "Out of date".
  it('leaves a page alone that was captured after the check', () => {
    const pages = [
      { url: 'https://example.com/a', state: 'on_record', lastCaptureAt: '2026-11-29T17:58:00.000Z' },
      { url: 'https://example.com/b', state: 'on_record', lastCaptureAt: '2026-11-20T10:00:00.000Z' },
    ];
    const lastCheck = { at: '2026-11-29T17:54:00.000Z', leftOut: [{ url: 'https://example.com/a' }, { url: 'https://example.com/b' }] };
    expect(markOutOfDate(pages, lastCheck).map((p) => p.state)).toEqual(['on_record', 'out_of_date']);
  });

  it('leaves pages alone without a check', () => {
    const pages = [{ url: 'https://example.com/a', state: 'on_record' }];
    expect(markOutOfDate(pages, null)).toEqual(pages);
  });
});
