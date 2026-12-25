// tva
/**
 * Sites PR 46 (UX re-review findings 5 and 9): the header said "7 pages in
 * the sitemap · 8 captured" where the eighth page (/pricing) has only failed
 * attempts and is outside the sitemap; the capture page showed local time
 * without a zone while the history links to it with UTC times; the date
 * answer mixed "2026-11-20 (UTC)" with "Nov 15, 2026, 10:55 PM UTC".
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { DETAIL_VIEW_JS } from '../src/ui/ui-detail.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const summaryCounts = evalFromSource(SITES_JS, 'sites_summaryCounts');
const atWhen = evalFromSource(SITES_JS, 'sites_atWhen');
const formatDatetime = evalFromSource(DETAIL_VIEW_JS, 'formatDatetime');

describe('header counts: captured pages', () => {
  it('counts pages with a complete capture and names pages outside the sitemap', () => {
    const site = { pages: 8, captures: 7, attention: 1 };
    expect(summaryCounts(site, { pagesRead: 7, notInSitemapCount: 1 }, 7, 0))
      .toBe('7 pages in the sitemap \u00b7 7 captured \u00b7 1 not in the sitemap \u00b7 1 needs attention');
  });

  it('passes the count from the page list', () => {
    expect(SITES_JS).toContain('sites_capturedPages(result[1].data');
  });
});

describe('times', () => {
  it('the capture page shows UTC with the zone', () => {
    expect(formatDatetime('2026-11-29T10:36:39.000Z')).toMatch(/10:36:39.* UTC$/);
  });

  it('the date answer writes the day like the rest of the page', () => {
    expect(atWhen('2026-11-20', '')).toEqual({ before: 'the end of Nov 20, 2026 (UTC)', by: 'the end of Nov 20, 2026 (UTC)' });
    expect(atWhen('2026-11-20', '12:30')).toEqual({ before: 'Nov 20, 2026, 12:30 UTC', by: 'Nov 20, 2026, 12:30 UTC' });
  });
});
