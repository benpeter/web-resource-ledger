// tva
/**
 * Sites PR 32: Add a site reads the sitemap through POST /v1/sites/{host}/sitemap,
 * which reads it as a check does, and quotes the pages without a capture.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const lead = evalFromSource(SITES_JS, 'sites_sitemapLead');

describe('Add a site quote', () => {
  it('names the pages in the sitemap and the ones to capture', () => {
    expect(lead({ pages: 312, newPages: 298, truncated: false }, null))
      .toBe('The sitemap lists 312 pages, 14 already captured. To capture: 298 pages.');
    expect(lead({ pages: 5, newPages: 5, truncated: false }, null)).toBe('The sitemap lists 5 pages. To capture: 5 pages.');
  });

  it('says when every page is captured already', () => {
    expect(lead({ pages: 7, newPages: 0, truncated: false }, null)).toBe('The sitemap lists 7 pages, all of them captured already.');
  });

  it('says when the sitemap was cut', () => {
    expect(lead({ pages: 5000, newPages: 5000, truncated: true }, null)).toContain('A check reads the first 5,000 URLs.');
  });

  it('reads the sitemap through the site endpoint', () => {
    expect(SITES_JS).toContain("sites_send('/v1/sites/' + encodeURIComponent(host) + '/sitemap', 'POST', { sitemapUrl: sitemapUrl })");
  });
});
