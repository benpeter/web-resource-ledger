// tva
/**
 * Sites PR 62 (final pass on staging, P2-4): for sitemaps.org Add a site said
 * "That URL is not a sitemap" (the bare host redirects to the www home page),
 * while www.sitemaps.org has a sitemap with 84 pages. When the default sitemap
 * of a bare host can't be read, the form now offers the www name.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const wwwTwin = evalFromSource(SITES_JS, 'sites_wwwTwin');

describe('Add a site: the www name when the bare host has no sitemap', () => {
  it('names the www twin of a bare host only', () => {
    expect(wwwTwin('sitemaps.org')).toBe('www.sitemaps.org');
    expect(wwwTwin('www.sitemaps.org')).toBeNull();
    expect(wwwTwin('docs.example.com')).toBeNull();
    expect(wwwTwin('localhost')).toBeNull();
  });

  it('offers it after a failed read of the default sitemap', () => {
    expect(SITES_JS).toContain("var twin = sites_wwwTwin(host);");
    expect(SITES_JS).toContain("sitemapUrl === 'https://' + host + '/sitemap.xml'");
  });

  it('forgets the old sitemap address when the button sets the host', () => {
    expect(SITES_JS).toMatch(/useOther\.addEventListener\('click', function\(\) \{[^}]*sitemapField\.row\.hidden = true;/);
  });
});
