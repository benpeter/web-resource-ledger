// tva
/**
 * UX review on staging, finding 10: Compare was laid out for developers. The
 * only way out was "Back to capture", the banner led with HTML changes and
 * left out the text result, "Text Changes" sat under two screenshots, the
 * columns were "Base" and "Target", and the view had no h1. For two captures
 * of one page it now links back to that page's history and leads with words.
 */

import { describe, it, expect } from 'vitest';
import { DIFF_VIEW_JS } from '../src/ui/ui-diff.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const labels = evalFromSource(DIFF_VIEW_JS, 'diff_labels');
const heading = evalFromSource(DIFF_VIEW_JS, 'diff_heading');
const summaryParts = evalFromSource(DIFF_VIEW_JS, 'diff_summaryParts');

const EARLY = { id: 'cap_1', url: 'https://example.com/terms?v=2', completedAt: '2026-11-29T10:35:00.000Z' };
const LATE = { id: 'cap_2', url: 'https://example.com/terms?v=2', completedAt: '2026-11-29T10:36:00.000Z' };
const OTHER = { id: 'cap_3', url: 'https://example.com/privacy', completedAt: '2026-11-29T10:37:00.000Z' };

describe('Compare for site owners', () => {
  it('names the columns by time', () => {
    expect(labels(EARLY, LATE)).toEqual(['Earlier capture', 'Later capture']);
    expect(labels(LATE, EARLY)).toEqual(['First capture', 'Second capture']);
  });

  it('links two captures of one page to its history', () => {
    const h = heading(EARLY, LATE);
    expect(h.h1).toBe('Changes to https://example.com/terms?v=2');
    expect(h.title).toBe('Changes to https://example.com/terms?v=2 \u2014 Web Resource Ledger');
    expect(h.historyHash).toBe('#/sites/example.com/history?url=' + encodeURIComponent('https://example.com/terms?v=2'));
    expect(h.historyLabel).toBe('History of /terms?v=2');
  });

  it('has no history link for captures of two pages', () => {
    const h = heading(EARLY, OTHER);
    expect(h.h1).toBe('Comparison of two captures');
    expect(h.historyHash).toBeNull();
  });

  it('leads the summary with the text result', () => {
    const norm = { htmlChangedLines: 457, screenshotChanged: true, headerChanges: [{}, {}, {}] };
    expect(summaryParts(norm, { changed: true, stats: { removedWords: 152, addedWords: 3 } }))
      .toEqual(['152 words removed, 3 added', '457 HTML changes', 'Screenshot changed', '3 header changes']);
    expect(summaryParts(norm, { changed: false })[0]).toBe('Text unchanged');
    expect(summaryParts(norm, null)[0]).toBe('457 HTML changes');
  });

  it('shows the text changes above the screenshots', () => {
    const textAt = DIFF_VIEW_JS.indexOf('c.appendChild(buildTextDiffSection(');
    const shotAt = DIFF_VIEW_JS.indexOf('c.appendChild(buildScreenshotSection(');
    expect(textAt).toBeGreaterThan(0);
    expect(textAt).toBeLessThan(shotAt);
  });

  it('has an h1 and no Base or Target labels', () => {
    expect(DIFF_VIEW_JS).toContain("createElement('h1')");
    expect(DIFF_VIEW_JS).not.toMatch(/'(Base|Target)'/);
  });
});
