// tva
/**
 * Sites PR 52 (live test of the state-changing flows on staging):
 * - the site page stopped refreshing once the check had read the sitemap,
 *   so pages stayed on "Capturing" (P1-1);
 * - saving Settings with the daily check on started a check within minutes
 *   and the page only said "Saved." (P1-2);
 * - "Set up this site" offered no button when every page was captured
 *   already (P1-3);
 * - "within about a minute" when the last check was under 5 minutes old
 *   (P2-5); Add a site kept the sitemap address of another host (P2-7);
 *   "2 captured" meant two captures started (P2-8); Settings kept the old
 *   "Kept current" line after the hook changed (P2-9).
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const shouldPoll = evalFromSource(SITES_JS, 'sites_shouldPoll');
const savedText = evalFromSource(SITES_JS, 'sites_savedText');
const queuedLine = evalFromSource(SITES_JS, 'sites_queuedLine');
const checkSummary = evalFromSource(SITES_JS, 'sites_checkSummary');

describe('site page refresh while pages are capturing', () => {
  it('keeps polling while captures are pending, for up to an hour', () => {
    const done = { checkRequestedAt: '2026-11-29T17:49:29Z', lastCheckAt: '2026-11-29T17:49:45Z', maxCapturesPerCheck: 100 };
    expect(shouldPoll(done, { capturing: 4 }, 0)).toBe(true);
    expect(shouldPoll(done, { capturing: 0 }, 0)).toBe(false);
    expect(shouldPoll(done, null, 0)).toBe(false);
    expect(shouldPoll({ checkRequestedAt: '2026-11-29T17:49:29Z', lastCheckAt: null, maxCapturesPerCheck: 4 }, null, 0)).toBe(true);
    expect(shouldPoll(done, { capturing: 4 }, 239)).toBe(true);
    expect(shouldPoll(done, { capturing: 4 }, 240)).toBe(false);
    expect(SITES_JS).toContain('sites_pollWhileQueued(host, result[0].settings, tries || 0, result[0].states);');
  });
});

describe('saving the daily check', () => {
  it('says that the first daily check runs within minutes', () => {
    const before = { dailyCheck: false, lastCheckAt: null };
    expect(savedText(before, { dailyCheck: true, lastCheckAt: null, maxCapturesPerCheck: 2 }))
      .toBe('Saved. The first daily check reads the sitemap within a few minutes and captures up to 2 pages that have no capture yet or changed since.');
    expect(savedText(null, { dailyCheck: true, lastCheckAt: null, maxCapturesPerCheck: 100 }))
      .toContain('captures up to 100 pages');
    expect(savedText({ dailyCheck: true, lastCheckAt: null }, { dailyCheck: true, lastCheckAt: null, maxCapturesPerCheck: 2 })).toBe('Saved.');
    expect(savedText(before, { dailyCheck: true, lastCheckAt: '2026-11-29T10:00:00Z', maxCapturesPerCheck: 2 })).toBe('Saved.');
    expect(savedText(before, { dailyCheck: false, lastCheckAt: null, maxCapturesPerCheck: 2 })).toBe('Saved.');
  });
});

describe('Add a site when every page is captured already', () => {
  it('offers to turn on the daily check without a first run', () => {
    expect(SITES_JS).toContain("go.textContent = 'Turn on the daily check';");
    expect(SITES_JS).toContain('p.count > 0');
  });

  it('forgets the sitemap address when the host changes', () => {
    expect(SITES_JS).toContain("hostField.input.addEventListener('input'");
  });
});

describe('queued line after a recent check', () => {
  it('names the time the next check can start', () => {
    expect(queuedLine({ checkRequestedAt: '2026-11-29T18:07:53Z', lastCheckAt: '2026-11-29T18:07:45Z', maxCapturesPerCheck: 7 }))
      .toBe('A check is queued. A site gets one check every 5 minutes, so WRL reads the sitemap at about 18:12 UTC and then captures up to 7 pages, about 10 a minute. This page updates by itself.');
    expect(queuedLine({ checkRequestedAt: '2026-11-29T18:20:00Z', lastCheckAt: '2026-11-29T18:07:45Z', maxCapturesPerCheck: 7 }))
      .toBe('A check is queued. WRL reads the sitemap within about a minute and then captures up to 7 pages, about 10 a minute. This page updates by itself.');
  });
});

describe('last check line', () => {
  it('says captures started, not captured', () => {
    expect(checkSummary({ pagesRead: 5, newPages: 5, captured: 2, leftOutCount: 3 }, true))
      .toBe('5 pages in the sitemap, 5 without a capture, 2 captures started, 3 left for the next check.');
    expect(checkSummary({ pagesRead: 5, newPages: 1, captured: 1 }, true))
      .toBe('5 pages in the sitemap, 1 without a capture, 1 capture started.');
  });
});

describe('Settings after a hook change', () => {
  it('updates the kept-current line', () => {
    expect(SITES_JS).toContain("state.id = 'sites-settings-current';");
    expect(SITES_JS.match(/sites_refreshKeptCurrent\(/g).length).toBeGreaterThanOrEqual(3);
  });
});
