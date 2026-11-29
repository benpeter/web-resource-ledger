// tva
/**
 * UX review on staging, findings 11 to 13: buttons without a variant read as
 * text (1.07:1 against the page), the pressed filter was invisible (1.04:1),
 * the navigation overflowed at phone width, focus stayed on body after moving
 * to a Sites view, "Show N captures" removed itself, capture links had a name
 * other than their visible text, Sites links missed 4.5:1, new-tab links did
 * not say so, and removed and added words in the text comparison ran together.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { DIFF_VIEW_JS } from '../src/ui/ui-diff.js';
import { UI_CSS } from '../src/ui/ui-css.js';

/** The CSS block of one selector (first match). */
function cssBlock(selector) {
  const at = UI_CSS.indexOf(selector + ' {');
  if (at < 0) return '';
  return UI_CSS.slice(at, UI_CSS.indexOf('}', at));
}

/** The source of one function in SITES_JS. */
function fnSource(name) {
  const at = SITES_JS.indexOf('function ' + name + '(');
  const next = SITES_JS.indexOf('\nfunction ', at + 1);
  return SITES_JS.slice(at, next < 0 ? undefined : next);
}

describe('Sites buttons and filters', () => {
  it('gives every button a variant', () => {
    expect(SITES_JS).not.toContain("className = 'btn btn--sm'");
    expect(SITES_JS).not.toContain("className = 'btn btn--sm ");
  });

  it('shows the pressed filter in the primary colour', () => {
    expect(cssBlock('.sites-filter[aria-pressed="true"]')).toContain('var(--color-primary)');
  });

  it('wraps the navigation and the filters at phone width', () => {
    expect(cssBlock('.nav-links')).toContain('flex-wrap: wrap');
    expect(cssBlock('.sites-filters')).toContain('flex-wrap: wrap');
  });
});

describe('Sites keyboard and screen reader', () => {
  it('moves focus to the h1 of each Sites view', () => {
    for (const name of ['renderSites', 'renderSite', 'renderPageHistory']) {
      expect(fnSource(name), name).toContain('h1.focus()');
    }
  });

  it('keeps Show N captures as a toggle', () => {
    expect(SITES_JS).not.toContain('more.remove()');
    expect(SITES_JS).toContain("'Hide ' + sites_plural(");
  });

  it('names capture links by their visible text', () => {
    expect(SITES_JS).not.toContain("'Capture of ' + c.createdAt");
  });

  it('says that a link opens a new tab', () => {
    const blank = SITES_JS.split("target = '_blank'").length - 1;
    const hints = SITES_JS.split('sites_newTabHint(').length - 2; // minus the definition
    expect(blank).toBeGreaterThan(0);
    expect(hints).toBe(blank);
    expect(fnSource('sites_newTabHint')).toContain('(opens in new tab)');
  });

  it('uses the darker accent for Sites links on the page background', () => {
    expect(cssBlock('.sites-page-link')).toContain('var(--color-accent-hover)');
  });

  it('labels removed and added words in the text comparison', () => {
    expect(DIFF_VIEW_JS).toContain("'removed: '");
    expect(DIFF_VIEW_JS).toContain("'added: '");
  });
});
