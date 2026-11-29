// tva
/**
 * Sites PR 39 (UX review P3): when the first run of Add a site captures only
 * part of the sitemap ("Capture the first 200"), the form didn't say what
 * happens to the other pages. Add a site turns the daily check on, and each
 * check captures pages without a capture up to the site's cap.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const firstRun = evalFromSource(SITES_JS, 'sites_firstRun');
const note = evalFromSource(SITES_JS, 'sites_firstRunNote');

function usage({ used = 0, paid = false } = {}) {
  const limit = paid ? null : 200;
  return {
    hasPaymentMethod: paid,
    captures: { used, limit, remaining: limit === null ? null : Math.max(0, limit - used) },
    billing: { tiers: [{ to: 200, unitPrice: 0 }, { to: null, unitPrice: 0.05 }] },
  };
}

describe('Add a site: what happens to the other pages', () => {
  it('says nothing when the first run captures every page', () => {
    expect(note(150, firstRun(150, usage()), usage())).toBe('');
  });

  it('free captures run out: the daily check goes on next month or with a payment method', () => {
    const u = usage();
    expect(note(312, firstRun(312, u), u)).toBe(
      'The daily check captures the other 112 pages, up to 100 per check, once next month\u2019s free captures start or after you add a payment method.');
  });

  it('more pages than one run takes: the daily check goes on', () => {
    const u = usage({ paid: true });
    expect(note(4200, firstRun(4200, u), u)).toBe('The daily check captures the other 3,200 pages, up to 100 per check.');
  });

  it('is shown after the quote', () => {
    expect(SITES_JS).toContain('sites_firstRunNote(total, run, results[1])');
  });
});
