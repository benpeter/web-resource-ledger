// tva
/**
 * Sites PR 55 (live test on staging, P2-10): Add a site treated a site that
 * already had settings like a new one. For docs.webresourceledger.com (cap 2,
 * daily check off) it offered "Capture all 40 pages", promised "at most 100
 * per check" and would have turned the daily check on. It now says that the
 * site is set up, how, and links to its page.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const alreadySetUp = evalFromSource(SITES_JS, 'sites_alreadySetUpText');

describe('Add a site for a site that is set up already', () => {
  it('says how the site is set up', () => {
    expect(alreadySetUp({ dailyCheck: false, hook: null, maxCapturesPerCheck: 2 }))
      .toBe('This site is set up already, without a daily check or a publish hook, at most 2 captures per check. Its page checks the sitemap; its Settings change this.');
    expect(alreadySetUp({ dailyCheck: true, hook: { createdAt: 'x' }, maxCapturesPerCheck: 100 }))
      .toBe('This site is set up already, with a daily check and a publish hook, at most 100 captures per check. Its page checks the sitemap; its Settings change this.');
    expect(alreadySetUp({ dailyCheck: true, hook: null, maxCapturesPerCheck: 1 }))
      .toContain('with a daily check, at most 1 capture per check.');
  });

  it('reads the site before offering a first run and links to it', () => {
    expect(SITES_JS).toContain("apiFetch('/v1/sites/' + encodeURIComponent(host))");
    expect(SITES_JS).toContain("openSite.textContent = 'Open the site';");
    expect(SITES_JS).toContain('if (existing) {');
  });
});
