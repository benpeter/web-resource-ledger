// tva
/**
 * Sites PR 59 (live test on staging, P3-11): Settings of a site without
 * settings gained "Check the sitemap now" and the "Stop keeping this site
 * current" section only after a reload, because both are added only when
 * the page is built with settings. The first save now rebuilds the page from
 * the saved settings and keeps the save message.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

describe('Settings after the first save', () => {
  it('rebuilds the page from the saved settings', () => {
    expect(SITES_JS).toContain('if (!settings && saved) {');
    expect(SITES_JS).toContain('sites_buildSettings(host, saved, ownership);');
  });

  it('keeps the save message on the rebuilt page', () => {
    expect(SITES_JS).toContain("var rebuiltStatus = document.querySelector('#site-settings form [role=\"status\"]');");
  });
});
