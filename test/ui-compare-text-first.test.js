// tva
/**
 * Sites PR 43 (UX re-review finding 1): Compare asked for all sections in one
 * request, and the HTML comparison of large pages (www.theguardian.com) ran
 * for over a minute, so the dashboard's 10 second limit ended it with
 * "Connection timed out. Check your network and try again." and nothing else.
 * The text comparison alone answers in about a second. Compare now loads
 * everything but the HTML first, then the HTML with a limit of its own; when
 * that fails, only the HTML section says so.
 */

import { describe, it, expect } from 'vitest';
import { DIFF_VIEW_JS } from '../src/ui/ui-diff.js';
import { AUTH_JS } from '../src/ui/ui-auth.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const summaryParts = evalFromSource(DIFF_VIEW_JS, 'diff_summaryParts');

// Phase 0342: headers from a separate request and headers of the page load
describe('Compare with headers that WRL does not compare', () => {
  it('says so in the banner and in the section, and counts no change', () => {
    const normalise = evalFromSource(DIFF_VIEW_JS, 'normaliseApiResponse');
    const normalised = normalise({ headers: { changed: false, compared: false, added: [], removed: [], modified: [], unchanged: 0 } });
    expect(normalised.headersCompared).toBe(false);
    expect(summaryParts({ ...normalised, htmlLoaded: false }, null)).toEqual(['Screenshot identical', 'Headers not compared']);
    expect(normalise({ headers: { changed: false, added: [], removed: [], modified: [], unchanged: 2 } }).headersCompared).toBe(true);
    expect(DIFF_VIEW_JS).toContain('Not compared, because one of the captures has no headers or WRL recorded them in different ways.');
  });
});

describe('Compare loads the text first', () => {
  it('leaves HTML out of the banner until it is loaded', () => {
    const text = { changed: true, stats: { removedWords: 3, addedWords: 4 } };
    expect(summaryParts({ htmlLoaded: false, screenshotChanged: true, headerChanges: [] }, text))
      .toEqual(['3 words removed, 4 added', 'Screenshot changed']);
    expect(summaryParts({ htmlLoaded: true, htmlChangedLines: 2, screenshotChanged: false, headerChanges: [] }, text))
      .toEqual(['3 words removed, 4 added', '2 HTML changes', 'Screenshot identical']);
  });

  it('asks for the HTML in a request of its own, with a longer limit', () => {
    expect(DIFF_VIEW_JS).toContain('?include=summary,text,screenshot,headers');
    expect(DIFF_VIEW_JS).toContain('?include=html');
    expect(DIFF_VIEW_JS).toContain('timeoutMs: DIFF_HTML_TIMEOUT_MS');
    expect(AUTH_JS).toContain('opts.timeoutMs');
  });

  it('words a failed HTML comparison inside its section, and a timeout without blaming the network', () => {
    expect(DIFF_VIEW_JS).toContain('The HTML comparison of these two captures took too long. The text comparison above is complete.');
    expect(DIFF_VIEW_JS).toContain('This comparison took longer than 10 seconds. Try again in a moment.');
  });
});
