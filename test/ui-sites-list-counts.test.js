// tva
/**
 * Sites PR 50 (UX re-review, finding 5 and P3): the Sites list row says what
 * the site page says; "Changed" gets a count like "Needs attention"; after
 * "Show older changes" focus moves to the first new line instead of falling
 * back to the page when the button hides itself.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const siteCounts = evalFromSource(SITES_JS, 'sites_siteCounts');
const changedLabel = evalFromSource(SITES_JS, 'sites_changedLabel');

describe('Sites list counts', () => {
  it('writes the sitemap count for a site with a check', () => {
    expect(siteCounts({ pages: 2, captures: 2, capturedPages: 2, sitemapPages: 36 })).toBe('36 pages in the sitemap \u00b7 2 captured');
  });

  it('writes the captured pages for the others', () => {
    expect(siteCounts({ pages: 8, captures: 7, capturedPages: 7, sitemapPages: null })).toBe('7 pages captured \u00b7 7 captures');
    expect(siteCounts({ pages: 1, captures: 1, capturedPages: 1, sitemapPages: null })).toBe('1 page captured \u00b7 1 capture');
  });

  it('falls back to pages when the API has no capturedPages', () => {
    expect(siteCounts({ pages: 3, captures: 4 })).toBe('3 pages captured \u00b7 4 captures');
  });

  it('uses the counts in the list row', () => {
    expect(SITES_JS).toContain('sites_siteCounts(site)');
  });
});

describe('Changed filter count', () => {
  it('counts pages with more than one version', () => {
    expect(changedLabel([{ versions: 1 }, { versions: 3 }, { versions: 2 }, {}])).toBe('Changed (2)');
    expect(changedLabel([])).toBe('Changed (0)');
    expect(SITES_JS).toContain('sites_changedLabel(_sitesPages)');
  });
});

describe('Show older changes', () => {
  it('moves focus to the first new line', () => {
    expect(SITES_JS).toContain('if (before && firstNew) firstNew.focus();');
  });
});
