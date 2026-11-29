// tva
// Sites PR 45 (UX re-review finding 1): the HTML comparison of two
// www.theguardian.com captures (1.5 MB each, 566 lines) ran for over a minute
// on Workers. diffMain's diffTimeout of 5 seconds never fires there, because
// the clock does not advance while a Worker computes; in Node the same call
// stops after 5 s with a poor result, and with no limit it ran over 150 s.
// A line-by-line diff of the same pair takes milliseconds. Large inputs now
// go through it.

import { describe, it, expect } from 'vitest';
import { diffHtml, HTML_LINE_MODE_BYTES } from '../src/diff.js';

function page(n, changeEvery) {
  const lines = [];
  for (let i = 0; i < n; i++) {
    const changed = changeEvery && i % changeEvery === 0;
    lines.push(`<div class="card" data-i="${i}"><a href="/story/${i}">Story ${i}${changed ? ' updated at 10:41' : ''}</a></div>`);
  }
  return '<html><body>\n' + lines.join('\n') + '\n</body></html>';
}

describe('diffHtml on large pages', () => {
  it('switches to a line diff above a size that does not depend on the clock', () => {
    expect(HTML_LINE_MODE_BYTES).toBe(200 * 1024);
  });

  it('compares two large pages with many changes line by line', () => {
    const a = page(8000, 0);
    const b = page(8000, 7);
    expect(a.length + b.length).toBeGreaterThan(HTML_LINE_MODE_BYTES);
    const r = diffHtml(a, b);
    expect(r.changed).toBe(true);
    // 8000 / 7 rounded up: each changed line is one deletion and one addition.
    expect(r.stats).toEqual({ additions: 1143, deletions: 1143 });
    expect(r.hunks.length).toBeGreaterThan(0);
    expect(r.hunks[0].lines.some((l) => l.type === 'addition' && l.content.includes('Story 0 updated at 10:41'))).toBe(true);
  });

  it('keeps the character diff for small pages', () => {
    const r = diffHtml('<p>Price: 10</p>\n<p>Same</p>\n', '<p>Price: 12</p>\n<p>Same</p>\n');
    expect(r.stats).toEqual({ additions: 1, deletions: 1 });
  });

  it('cuts very long lines in the hunks, so the answer stays small', () => {
    const long = 'x'.repeat(300 * 1024);
    const r = diffHtml(`<p>a</p>\n<script>${long}</script>\n`, `<p>b</p>\n<script>${long}y</script>\n`);
    const contents = r.hunks.flatMap((h) => h.lines.map((l) => l.content));
    expect(Math.max(...contents.map((c) => c.length))).toBeLessThanOrEqual(2002);
    expect(contents.some((c) => c.endsWith('\u2026'))).toBe(true);
  });
});
