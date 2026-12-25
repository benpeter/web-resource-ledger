// tva
/**
 * Site settings in the dashboard (sites PR 6): the pure helpers behind
 * "Add a site", the header line of a site and its settings view, pulled out
 * of the view string the way test/ui-sites.test.js does.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { htmlDashboard } from '../src/ui/ui-shell.js';
import { VOLUME_TIERS } from '../src/pricing.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const costLine = evalFromSource(SITES_JS, 'sites_costLine');
const firstRun = evalFromSource(SITES_JS, 'sites_firstRun');
const normalizeHost = evalFromSource(SITES_JS, 'sites_normalizeHost');
const keptCurrent = evalFromSource(SITES_JS, 'sites_keptCurrent');
const checkSummary = evalFromSource(SITES_JS, 'sites_checkSummary');
const notCaptured = evalFromSource(SITES_JS, 'sites_notCapturedPages');
const stateLabel = evalFromSource(SITES_JS, 'sites_stateLabel');

function usage({ used = 0, paid = false } = {}) {
  const limit = paid ? null : 200;
  return {
    hasPaymentMethod: paid,
    captures: { used, limit, remaining: limit === null ? null : Math.max(0, limit - used) },
    billing: { tiers: VOLUME_TIERS },
  };
}

describe('sites_costLine', () => {
  it('free tier: pages within the free captures', () => {
    expect(costLine(150, usage())).toBe('150 pages. All 150 are free this month.');
    expect(costLine(200, usage())).toBe('200 pages. All 200 are free this month.');
  });

  it('free tier: more pages than free captures names the cost with a payment method', () => {
    expect(costLine(312, usage())).toBe('312 pages. 200 are free this month. With a payment method the other 112 cost \u20ac5.60.');
    expect(costLine(200, usage({ used: 50 }))).toBe('200 pages. 150 are free this month. With a payment method the other 50 cost \u20ac2.50.');
  });

  it('free tier: no free captures left', () => {
    expect(costLine(312, usage({ used: 200 }))).toBe('312 pages. The free captures of this month are used up. With a payment method they cost \u20ac15.60.');
  });

  it('with a payment method', () => {
    expect(costLine(150, usage({ paid: true }))).toBe('150 pages. All 150 are free this month.');
    expect(costLine(312, usage({ paid: true }))).toBe('312 pages. 200 are free this month, the other 112 cost \u20ac5.60.');
    expect(costLine(312, usage({ used: 500, paid: true }))).toBe('312 pages. They cost \u20ac15.60 this month.');
  });

  it('one page reads as one page', () => {
    expect(costLine(1, usage())).toBe('1 page. It is free this month.');
  });

  it('without usage data it gives the number of pages only', () => {
    expect(costLine(312, null)).toBe('312 pages.');
  });
});

describe('sites_firstRun', () => {
  it('captures all pages when they fit', () => {
    expect(firstRun(150, usage())).toEqual({ count: 150, label: 'Capture all 150 pages' });
    expect(firstRun(312, usage({ paid: true }))).toEqual({ count: 312, label: 'Capture all 312 pages' });
  });

  it('free tier: the free captures only', () => {
    expect(firstRun(312, usage())).toEqual({ count: 200, label: 'Capture the first 200' });
    expect(firstRun(312, usage({ used: 200 }))).toEqual({ count: 0, label: null });
  });

  it('never more than the 1,000 captures one check may start', () => {
    expect(firstRun(4200, usage({ paid: true }))).toEqual({ count: 1000, label: 'Capture the first 1,000' });
  });
});

describe('sites_normalizeHost', () => {
  it('takes a host or a URL and returns the lowercase host', () => {
    expect(normalizeHost('example.com')).toBe('example.com');
    expect(normalizeHost(' https://WWW.Example.com/blog?x=1 ')).toBe('www.example.com');
    expect(normalizeHost('http://example.com:8443/')).toBe('example.com:8443');
  });

  it('rejects what is not a host name', () => {
    expect(normalizeHost('')).toBe(null);
    expect(normalizeHost('not a host')).toBe(null);
    expect(normalizeHost('localhost')).toBe(null);
    expect(normalizeHost('ftp://example.com')).toBe(null);
  });
});

describe('sites_keptCurrent', () => {
  const base = { sitemapUrl: 'https://example.com/sitemap.xml', dailyCheck: false, hook: null };

  it('says when a site is not kept current', () => {
    expect(keptCurrent(null)).toBe('This record is not kept current. Set up a daily check or capture on publish.');
    expect(keptCurrent(base)).toBe('This record is not kept current. Set up a daily check or capture on publish.');
  });

  it('names the hook and the daily check', () => {
    const hook = { createdAt: '2026-11-29T10:00:00.000Z', lastCallAt: null, lastCall: null };
    expect(keptCurrent({ ...base, hook })).toBe('The publish hook has not been called yet.');
    expect(keptCurrent({ ...base, dailyCheck: true })).toBe('Once a day WRL reads the sitemap and captures new pages and those it dates later than their last capture.');
    expect(keptCurrent({ ...base, hook, dailyCheck: true })).toBe('Once a day WRL reads the sitemap and captures new pages and those it dates later than their last capture. The publish hook has not been called yet.');
  });
});

describe('sites_checkSummary', () => {
  it('sums up a check', () => {
    expect(checkSummary({ pagesRead: 7, newPages: 6, captured: 3, leftOutCount: 3, maxCaptures: 3 }, true))
      .toBe('7 pages in the sitemap, 6 without a capture, 3 captures started, 3 left for the next check.');
    expect(checkSummary({ pagesRead: 7, newPages: 0, captured: 0, leftOutCount: 0 }))
      .toBe('7 pages in the sitemap, all of them captured before, so nothing was captured.');
  });

  it('says when the sitemap could not be read', () => {
    expect(checkSummary({ error: 'Sitemap answered HTTP 404' })).toBe('The sitemap could not be read: Sitemap answered HTTP 404');
  });

  it('nothing when there was no check', () => {
    expect(checkSummary(null)).toBe('');
  });
});

describe('sites_notCapturedPages', () => {
  const lastCheck = {
    leftOut: [
      { url: 'https://example.com/new', reason: 'over the limit of 3 captures per check' },
      { url: 'https://example.com/old', reason: 'over the limit of 3 captures per check' },
      { url: 'https://other.example/x', reason: 'over the limit of 3 captures per check' },
    ],
  };

  it('turns pages a check left out into rows of state not_captured, without pages that have a capture since', () => {
    const rows = notCaptured(lastCheck, [{ url: 'https://example.com/old', path: '/old' }], 'example.com');
    expect(rows).toEqual([{ url: 'https://example.com/new', path: '/new', state: 'not_captured', captures: 0, versions: 0, lastCaptureAt: null, lastChangeAt: null, last: null }]);
  });

  it('nothing without a check', () => {
    expect(notCaptured(null, [], 'example.com')).toEqual([]);
  });

  it('labels the state', () => {
    expect(stateLabel({ state: 'not_captured' }).text).toBe('Not captured');
  });
});

describe('dashboard shell', () => {
  it('routes #/sites/{host}/settings to the settings view', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('function renderSiteSettings(');
    expect(html).toContain('renderSiteSettings(');
    // eslint-disable-next-line no-new-func
    const route = new Function(`return ${/path\.match\((\/.*settings.*\/)\)/.exec(html)[1]}`)();
    expect('/sites/example.com/settings').toMatch(route);
    expect('/sites/example.com/settings?section=changes').toMatch(route);
    expect('/sites/example.com/settings/more').not.toMatch(route);
  });

  it('has Add a site, Check the sitemap now and Settings', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('Add a site');
    expect(html).toContain('Check the sitemap now');
    expect(html).toContain("'/hook'");
    expect(html).toContain("'/check'");
  });
});
