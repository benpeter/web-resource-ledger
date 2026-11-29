// tva
/**
 * Sites PR 44 (UX re-review findings 6, 7, 8): the link to the home page was
 * "/" and 4 px wide; "It shows up here when it completes." and, on Settings,
 * "This page updates by itself." promised an update that does not come, and
 * one text said "within the next minutes"; long addresses in the headings of
 * a page history and of Compare pushed the page sideways at 390 px.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { UI_CSS } from '../src/ui/ui-css.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const pathLabel = evalFromSource(SITES_JS, 'sites_pathLabel');
const checkStarted = evalFromSource(SITES_JS, 'sites_checkStartedText');

describe('re-review small fixes', () => {
  it('names the home page', () => {
    expect(pathLabel('/')).toBe('/ (home page)');
    expect(pathLabel('/pricing')).toBe('/pricing');
    expect(SITES_JS).toContain('page.textContent = sites_pathLabel(item.path)');
  });

  it('promises no update that does not come', () => {
    expect(SITES_JS).not.toContain('It shows up here when it completes.');
    expect(SITES_JS).not.toContain('within the next minutes');
    expect(checkStarted(false)).toBe('Check started. WRL reads the sitemap within about a minute and captures pages that have no capture yet or changed since. This page updates by itself.');
    expect(checkStarted(true)).toBe('Check started. WRL reads the sitemap within about a minute and captures pages that have no capture yet or changed since. Open the site\u2019s page to follow it.');
    expect(SITES_JS).toContain('1 capture started. Reload the page in about a minute to see it.');
  });

  it('wraps long addresses in headings', () => {
    expect(UI_CSS).toMatch(/\.captures-heading[^}]*overflow-wrap: anywhere/);
    expect(UI_CSS).toMatch(/\.diff-h1[^}]*overflow-wrap: anywhere/);
  });
});
