// tva
// The "Show older changes" button on the site page is a .btn, and .btn sets
// display, which beats the hidden attribute. Staging showed the button with
// no older changes (sites PR 18); the Recent changes section needs the same
// hidden rule as the filters, Add a site and the Settings page.

import { describe, it, expect } from 'vitest';
import { UI_CSS } from '../src/ui/ui-css.js';

describe('hidden elements on the site page', () => {
  it('stay hidden in the Recent changes section', () => {
    const rule = UI_CSS.match(/([^{}]*)\{\s*display:\s*none\s*!important;?\s*\}/g) ?? [];
    expect(rule.some((r) => r.includes('#site-changes [hidden]'))).toBe(true);
  });
});
