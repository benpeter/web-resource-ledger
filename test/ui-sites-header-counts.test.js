// tva
/**
 * UX review on staging, finding 6: the site header said "2 pages" above "36
 * pages in the sitemap" and a tree of 36 rows, "left for the next check" was
 * said of a site with no next check, and "Not captured (100)" stood next to
 * "112 left for the next check" because the server keeps 100 of the list.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const summaryCounts = evalFromSource(SITES_JS, 'sites_summaryCounts');
const checkSummary = evalFromSource(SITES_JS, 'sites_checkSummary');
const notCapturedLabel = evalFromSource(SITES_JS, 'sites_notCapturedLabel');

const SITE = { pages: 2, captures: 2, attention: 0 };
const LC = { pagesRead: 36, newPages: 36, changedPages: 0, captured: 2, leftOutCount: 34, leftOut: [] };

describe('site header counts', () => {
  it('counts from the sitemap once a check has read it', () => {
    expect(summaryCounts(SITE, LC)).toBe('36 pages in the sitemap \u00b7 2 captured \u00b7 34 not captured \u00b7 0 need attention');
    // A page outside the sitemap doesn't make another one captured
    expect(summaryCounts({ ...SITE, pages: 3 }, { ...LC, notInSitemapCount: 1 })).toBe('36 pages in the sitemap \u00b7 3 captured \u00b7 34 not captured \u00b7 1 not in the sitemap \u00b7 0 need attention');
    expect(summaryCounts({ ...SITE, pages: 36, captures: 40 }, LC)).toBe('36 pages in the sitemap \u00b7 36 captured \u00b7 0 need attention');
  });

  it('counts captures without a sitemap read', () => {
    expect(summaryCounts(SITE, null)).toBe('2 pages \u00b7 2 captures \u00b7 0 need attention');
    expect(summaryCounts(SITE, { error: 'HTTP 404' })).toBe('2 pages \u00b7 2 captures \u00b7 0 need attention');
  });

  it('says "left for the next check" only when a next check comes', () => {
    expect(checkSummary(LC, true)).toContain('34 left for the next check');
    expect(checkSummary(LC, false)).toContain('34 not captured');
    expect(checkSummary(LC, false)).not.toContain('next check');
  });

  it('marks a cut list of pages not captured', () => {
    expect(notCapturedLabel(34, { leftOutCount: 34, leftOut: new Array(34) })).toBe('Not captured (34)');
    expect(notCapturedLabel(100, { leftOutCount: 112, leftOut: new Array(100) })).toBe('Not captured (100+)');
  });
});
