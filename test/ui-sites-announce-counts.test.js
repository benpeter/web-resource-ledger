// tva
/**
 * Sites PR 34: the live region on a site page said "2 pages, 0 need
 * attention." while the header above it said "36 pages in the sitemap · 2
 * captured · 0 need attention" (#544). Screen reader users now hear the
 * header's counts.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const announceCounts = evalFromSource(SITES_JS, 'sites_announceCounts');

describe('site page live region', () => {
  it('announces the sitemap counts once a check has read the sitemap', () => {
    expect(announceCounts({ pages: 2, captures: 2, attention: 0 }, { pagesRead: 36 }))
      .toBe('36 pages in the sitemap, 2 captured, 34 not captured, 0 need attention.');
  });

  it('announces pages and captures before any check', () => {
    expect(announceCounts({ pages: 1, captures: 3, attention: 1 }, null))
      .toBe('1 page, 3 captures, 1 needs attention.');
  });

  it('is what the page announces after loading', () => {
    expect(SITES_JS).toContain('sites_announce(sites_announceCounts(');
  });
});
