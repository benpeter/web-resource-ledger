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
    const line = (over) => checkSummary({ pagesRead: 330, newPages: 0, changedPages: 0, captured: 11, leftOutCount: 0, withLastmod: 330, stampedPages: 329, ...over }, true);
    expect(line()).toBe('330 pages in the sitemap, 11 captures started. The sitemap gives 329 pages the same date, so it does not say which of them changed. WRL captures 11 of them a day, each about once a month. To record an edit at once, send its address to the publish hook.');
    expect(line({ changedPages: 2, captured: 13 })).toContain('330 pages in the sitemap, 2 changed since their last capture, 13 captures started. The sitemap gives');
    // Today's share is done
    expect(line({ captured: 0 })).toContain('330 pages in the sitemap, nothing to capture now. The sitemap gives');
    expect(line({ stampedPages: 5, captured: 1 })).toContain('WRL captures 1 of them a day, each about every 5 days.');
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
