// tva
// Phase 0321: "Kept current: on publish and by a daily check" stood on a site whose
// pages had not been captured for a month: the publish hook had never been called, and
// the daily check only compares the dates in the sitemap, which never changed. The
// dashboard says what WRL does now, what it misses, and offers a schedule for the rest.

import { describe, it, expect, vi } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { SETTINGS_JS } from '../src/ui/ui-settings.js';
import { miniDocument } from './mini-dom.js';

function ui(source, names, scope = {}) {
  const globals = { document: miniDocument(), window: {}, ...scope };
  // eslint-disable-next-line no-new-func
  return new Function(...Object.keys(globals), `${source}\nreturn { ${names.join(', ')} };`)(...Object.values(globals));
}

const HOOK = { createdAt: '2026-11-29T10:00:00.000Z', lastCallAt: null, lastCall: null };
const site = (fields) => ({ sitemapUrl: 'https://example.com/sitemap.xml', dailyCheck: false, maxCapturesPerCheck: 100, hook: null, ...fields });
const checked = (fields) => site({ dailyCheck: true, lastCheckAt: '2026-12-24T06:00:00.000Z', lastCheck: { pagesRead: 7, newPages: 0, changedPages: 0, withLastmod: 7, ...fields } });

/** The lines above the tree of a site. */
function state(settings, openForm = () => {}) {
  const document = miniDocument();
  const el = document.createElement('p');
  el.id = 'site-current';
  document.body.appendChild(el);
  const { sites_renderCurrent: render } = ui(`${SITES_JS}\n_sitesHost = 'example.com';`, ['sites_renderCurrent'], { document, schedules_openForm: openForm, CRAWLS_MAX_PAGES: 10000 });
  render(settings, null);
  return el;
}

describe('the page of a site', () => {
  it('says what the daily check does, and what it misses', () => {
    const { textContent } = state(checked());
    expect(textContent).toContain('Once a day WRL reads the sitemap and captures new pages and those it dates later than their last capture.');
    expect(textContent).toContain('7 pages in the sitemap, all of them captured before, so nothing was captured.');
    expect(textContent).toContain('A page that changes while its date in the sitemap stays the same is not captured again.');
    expect(textContent).not.toMatch(/kept current/i);
  });

  it('says once that a sitemap has no dates', () => {
    const { textContent } = state(checked({ withLastmod: 0 }));
    expect(textContent).toContain('The sitemap has no last-modified dates, so a check finds new pages but not edited ones.');
    expect(textContent).not.toContain('stays the same');
  });

  it('says that a publish hook was never called, or when it was called last', () => {
    expect(state(site({ hook: HOOK })).textContent).toContain('The publish hook has not been called yet.');
    expect(state(site({ hook: { ...HOOK, lastCallAt: '2026-12-03T08:00:00.000Z' } })).textContent).toContain('The publish hook was last called on Dec 3, 2026.');
  });

  it('offers to capture the site on a schedule, which shows its cost before it is saved', () => {
    const openForm = vi.fn();
    const link = state(checked({ pagesRead: 250 }), openForm).querySelectorAll('a').at(-1);
    expect(link.textContent).toBe('Capture all pages on a schedule');
    link.click();
    expect(openForm).toHaveBeenCalledWith({ urls: ['https://example.com/'], name: 'example.com', crawl: { scope: 'host', maxPages: 250, sitemap: true } });
  });

  it('offers no schedule beside a hook alone: each call captures what was published', () => {
    expect(state(site({ hook: HOOK })).querySelector('a')).toBeNull();
  });
});

describe('the storage of an account', () => {
  const usage = { period: '2026-12', captures: { used: 458, limit: 1000 }, storageBytes: { used: 9800000000, limit: 32200000000 }, resetsAt: '2027-01-01T00:00:00.000Z' };
  const card = (data) => ui(SETTINGS_JS, ['buildUsageSection'], { settingsAnnounce() {} }).buildUsageSection(data).textContent;

  it('is what this month added, and a new month deletes nothing', () => {
    expect(card(usage)).toContain('New storage');
    expect(card(usage)).toContain('9.8 GB of 32.2 GB');
    expect(card(usage)).toMatch(/Counted for this month\. Both start at 0 again on (Jan 1, 2027|Dec 31, 2026)\. That deletes no captures\./);
  });

  it('has no limit for an account that pays', () => {
    expect(card({ ...usage, storageBytes: { used: 9800000000, limit: null } })).not.toContain(' of 32.2');
  });
});
