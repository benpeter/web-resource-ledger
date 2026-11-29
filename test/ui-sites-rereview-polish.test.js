// tva
/**
 * Sites PR 49 (UX re-review, P3 polish): an ended verification read
 * "Ownership check failing."; the Sites list said "1 needs attention." with no
 * noun; the date answer's second link was "of the later one"; times used a
 * 12-hour clock; a version with one capture hid it behind "Show 1 capture";
 * back links were 4.28:1; the unknown-site hint link was browser blue; text
 * links had the browser's thin focus ring; Add a site's quote repeated the
 * page count when nothing was captured yet.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { UI_CSS } from '../src/ui/ui-css.js';
import { DETAIL_VIEW_JS } from '../src/ui/ui-detail.js';
import { DIFF_VIEW_JS } from '../src/ui/ui-diff.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const secondLine = evalFromSource(SITES_JS, 'sites_siteSecondLine');
const ownershipNote = evalFromSource(SITES_JS, 'sites_ownershipNote');
const formatDateTime = evalFromSource(SITES_JS, 'sites_formatDateTime');
const sitemapLead = evalFromSource(SITES_JS, 'sites_sitemapLead');

const daily = { onPublish: false, dailyCheck: true };

describe('re-review polish', () => {
  it('says that an ended verification ended', () => {
    expect(secondLine({ keptCurrent: daily, attention: 0, ownership: 'ended' })).toBe('Kept current: by a daily check. Ownership verification ended.');
    expect(secondLine({ keptCurrent: daily, attention: 0, ownership: 'failing' })).toBe('Kept current: by a daily check. Ownership check failing.');
    expect(ownershipNote({ status: 'ended' })).toBe('Ownership verification ended.');
    expect(ownershipNote({ status: 'failing' })).toBe('Ownership check failing.');
  });

  it('names the pages that need attention', () => {
    expect(secondLine({ keptCurrent: daily, attention: 1 })).toBe('Kept current: by a daily check. 1 page needs attention.');
    expect(secondLine({ keptCurrent: daily, attention: 3 })).toBe('Kept current: by a daily check. 3 pages need attention.');
  });

  it('names the later verification link', () => {
    expect(SITES_JS).toContain("'Verification page of the later capture'");
    expect(SITES_JS).not.toContain('of the later one');
  });

  it('writes times on a 24-hour clock', () => {
    expect(formatDateTime('2026-11-26T14:13:34Z')).toContain('14:13');
    expect(formatDateTime('2026-11-26T02:13:34Z')).not.toMatch(/AM|PM/);
    expect(DETAIL_VIEW_JS).toContain("hourCycle: 'h23'");
    expect(DIFF_VIEW_JS).toContain("hourCycle: 'h23'");
  });

  it('shows the single capture of a version in place', () => {
    expect(SITES_JS).toContain('if (i > 0 && v.captures.length > 1)');
  });

  it('gives back links and the unknown-site hint the theme colour', () => {
    expect(UI_CSS).toMatch(/\.detail-back-link \{[^}]*color: var\(--color-accent-hover\)/);
    expect(UI_CSS).toMatch(/\.sites-empty a,?[^{]*\{[^}]*color: var\(--color-accent-hover\)|\.sites-empty a,[\s\S]*?\{\s*color: var\(--color-accent-hover\)/);
  });

  it('gives text links in the Sites views the dashboard focus ring', () => {
    expect(UI_CSS).toMatch(/\.sites-why:focus-visible[^{]*\{[^}]*outline: 2px solid var\(--color-primary\)/);
  });

  it('does not repeat the page count when nothing is captured yet', () => {
    expect(sitemapLead({ pages: 5, newPages: 5, truncated: false }, null)).toBe('The sitemap lists 5 pages.');
    expect(sitemapLead({ pages: 312, newPages: 298, truncated: false }, null)).toBe('The sitemap lists 312 pages, 14 already captured. To capture: 298 pages.');
  });
});
