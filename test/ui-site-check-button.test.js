// tva
/**
 * UX review on staging, findings 2 and 4: "Check for changes now" on a site
 * without settings set it up with a cap of 100 and captured without showing a
 * number; after Add a site the page showed "0 pages" with no word of the
 * queued check. The site page now offers "Set up this site" (Add a site with
 * the host filled in) for hosts without settings, "Check the sitemap now"
 * with the cap for hosts with settings, and a line while a check is queued.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const checkControls = evalFromSource(SITES_JS, 'sites_checkControls');
const queuedLine = evalFromSource(SITES_JS, 'sites_queuedLine');

describe('sites_checkControls', () => {
  it('sends a host without settings to Add a site, which shows the number and the cost first', () => {
    expect(checkControls(null, 'example.com')).toEqual({
      mode: 'setup',
      label: 'Set up this site',
      href: '#/sites?add=example.com',
      hint: 'WRL reads the sitemap and shows how many pages it lists and what capturing them costs before it captures anything.',
    });
  });

  it('names the cap for a site with settings', () => {
    expect(checkControls({ maxCapturesPerCheck: 40 }, 'example.com')).toEqual({
      mode: 'check',
      label: 'Check the sitemap now',
      href: null,
      hint: 'Captures new pages and those the sitemap dates later than their last capture, at most 40 per check.',
    });
  });
});

describe('sites_queuedLine', () => {
  it('says a check is queued until it has run', () => {
    expect(queuedLine({ checkRequestedAt: '2026-11-29T10:00:00.000Z', lastCheckAt: null, maxCapturesPerCheck: 100, checkRequestMax: 312 }))
      .toBe('A check is queued. WRL reads the sitemap within about a minute and then captures up to 312 pages, about 10 a minute. This page updates by itself.');
    expect(queuedLine({ checkRequestedAt: '2026-11-29T10:00:00.000Z', lastCheckAt: '2026-11-29T09:00:00.000Z', maxCapturesPerCheck: 100, checkRequestMax: null }))
      .toContain('up to 100 pages');
    expect(queuedLine({ checkRequestedAt: '2026-11-29T10:00:00.000Z', lastCheckAt: '2026-11-29T10:01:00.000Z', maxCapturesPerCheck: 100 })).toBe('');
    expect(queuedLine(null)).toBe('');
  });
});
