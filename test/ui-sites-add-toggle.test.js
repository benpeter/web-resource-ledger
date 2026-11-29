// tva
/**
 * Sites PR 51 (UX re-review, P3): "Add a site" kept its label while the form
 * was open, with no sign that pressing it again closes the form, and the
 * intro paragraph touched the "Website address" label.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { UI_CSS } from '../src/ui/ui-css.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const toggleLabel = evalFromSource(SITES_JS, 'sites_addToggleLabel');

describe('Add a site toggle', () => {
  it('says what pressing it does', () => {
    expect(toggleLabel(false)).toBe('Add a site');
    expect(toggleLabel(true)).toBe('Close the form');
  });

  it('follows the open state of the form', () => {
    expect(SITES_JS).toContain("details.addEventListener('toggle'");
    expect(SITES_JS).toContain('summary.textContent = sites_addToggleLabel(details.open);');
  });

  it('keeps a gap between the intro and the first field', () => {
    expect(UI_CSS).toMatch(/\.sites-add__intro \{[^}]*margin: 0 0 var\(--space-3\)/);
    expect(SITES_JS).toContain("intro.className = 'sites-add__intro';");
  });
});
