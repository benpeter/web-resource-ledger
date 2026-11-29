// tva
// Sites, PR 12: a text diff in the comparison. include=text compares the
// text of the two pages (the text the change detection hashes) word by word,
// and shortens long unchanged stretches to their ends.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture } from '../src/db.js';
import { diffText } from '../src/diff.js';
import { cleanDb } from './fixtures.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const A = 'cap_' + 'a'.repeat(32);
const B = 'cap_' + 'b'.repeat(32);

describe('diffText', () => {
  it('reports no change for equal texts', () => {
    expect(diffText('Price 29 EUR a month', 'Price 29 EUR a month')).toEqual({
      changed: false, stats: { addedWords: 0, removedWords: 0 }, segments: [{ op: 'equal', text: 'Price 29 EUR a month' }], truncated: false,
    });
  });

  it('marks the changed words', () => {
    const d = diffText('Price 29 EUR a month', 'Price 39 EUR a month');
    expect(d.changed).toBe(true);
    expect(d.stats).toEqual({ addedWords: 1, removedWords: 1 });
    expect(d.segments.map((s) => s.op)).toEqual(['equal', 'delete', 'insert', 'equal']);
    expect(d.segments.filter((s) => s.op === 'delete')[0].text).toContain('29');
    expect(d.segments.filter((s) => s.op === 'insert')[0].text).toContain('39');
  });

  it('shortens long unchanged stretches to their ends', () => {
    const long = 'lorem ipsum dolor sit amet '.repeat(40).trim();
    const d = diffText(`${long} old ending`, `${long} new ending`);
    const first = d.segments[0];
    expect(first.op).toBe('skip');
    expect(d.segments[1].op).toBe('equal');
    expect(d.segments[1].text.length).toBeLessThanOrEqual(120);
    const kept = d.segments.filter((s) => s.op !== 'skip').map((s) => s.text).join('');
    expect(kept.length).toBeLessThan(400);
    expect(first.chars + d.segments.filter((s) => s.op !== 'skip' && s.op !== 'insert').map((s) => s.text).join('').length).toBe(`${long} old ending`.length);
  });

  it('keeps a short unchanged stretch between two changes whole', () => {
    const d = diffText('one two three four', 'uno two three cuatro');
    expect(d.segments.some((s) => s.op === 'skip')).toBe(false);
  });
});

describe('GET /v1/captures/{a}/diff/{b}?include=text', () => {
  beforeEach(async () => {
    await cleanDb(env.DB);
    for (const [id, html] of [[A, '<html><body><h1>Pricing</h1><p>Basic: 29 EUR a month</p><script>var t=1</script></body></html>'], [B, '<html><body><h1>Pricing</h1><p>Basic: 39 EUR a month</p><script>var t=2</script></body></html>']]) {
      await createCapture(env.DB, id, 'https://example.com/pricing', '1.2.3.4', 'default');
      await completeCapture(env.DB, id, { html: `captures/${id}/rendered.html` });
      await env.BUCKET.put(`captures/${id}/rendered.html`, html);
    }
  });

  it('adds the text section and its line in the summary', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${A}/diff/${B}?include=text`, { headers: { Authorization: AUTH } });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.text.changed).toBe(true);
    expect(body.text.stats).toEqual({ addedWords: 1, removedWords: 1 });
    expect(body.text.segments.map((s) => s.text).join('')).not.toContain('var t');
    expect(body.summary.sections.text).toEqual({ changed: true });
    expect(body.html).toBeUndefined();
  });

  it('is not part of the default sections', async () => {
    const body = await (await SELF.fetch(`https://worker.test/v1/captures/${A}/diff/${B}`, { headers: { Authorization: AUTH } })).json();
    expect(body.text).toBeUndefined();
    expect(body.html).toBeDefined();
  });
});
