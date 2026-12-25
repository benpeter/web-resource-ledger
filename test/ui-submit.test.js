// Unit tests for ui-submit.js -- safeUrl() URL normalization.
// Tests extract the safeUrl function from the SUBMIT_VIEW_JS string constant
// via the evalFromSource pattern. No DOM, no fetch, no document.

import { describe, it, expect } from 'vitest';
import { SUBMIT_VIEW_JS } from '../src/ui/ui-submit.js';

// ---------------------------------------------------------------------------
// evalFromSource -- extract and return a named function from a JS source string
// ---------------------------------------------------------------------------

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const safeUrl = evalFromSource(SUBMIT_VIEW_JS, 'safeUrl');

// ---------------------------------------------------------------------------
// Partition A -- safeUrl URL normalization
// ---------------------------------------------------------------------------

describe('safeUrl -- URL normalization', () => {
  it('A1: full https URL is returned with trailing slash unchanged', () => {
    expect(safeUrl('https://example.com')).toBe('https://example.com/');
  });

  it('A2: full http URL is returned with trailing slash unchanged', () => {
    expect(safeUrl('http://example.com')).toBe('http://example.com/');
  });

  it('A3: bare hostname gets https prepended and trailing slash added', () => {
    expect(safeUrl('example.com')).toBe('https://example.com/');
  });

  it('A4: bare hostname with path and query string gets https prepended', () => {
    expect(safeUrl('example.com/page?q=1')).toBe('https://example.com/page?q=1');
  });

  it('A5: URL with unrecognized scheme ("htt://") returns null -- has "://" so prepend is skipped', () => {
    expect(safeUrl('htt://example.com')).toBeNull();
  });

  it('A6: ftp:// URL returns null -- wrong scheme', () => {
    expect(safeUrl('ftp://example.com')).toBeNull();
  });

  it('A7: javascript: URL returns null -- dangerous scheme', () => {
    expect(safeUrl('javascript:alert(1)')).toBeNull();
  });

  it('A8: empty string returns null', () => {
    expect(safeUrl('')).toBeNull();
  });

  it('A9: gibberish with spaces returns null -- URL constructor rejects even after https prepend', () => {
    expect(safeUrl('not a url at all')).toBeNull();
  });

  it('A10: protocol-relative URL ("//example.com") gets https prepended -- no "://" present', () => {
    expect(safeUrl('//example.com')).toBe('https://example.com/');
  });

  it('A11: "example.com:8080" returns null -- URL constructor parses scheme as "example.com:" without throwing, so prepend path is never reached', () => {
    // new URL('example.com:8080') succeeds but yields protocol 'example.com:',
    // which is not http: or https:. The catch block is not entered, so the
    // prepend path is skipped and the function returns null.
    expect(safeUrl('example.com:8080')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// submit_quotaMessage -- text shown when a capture is refused with a quota 429
// ---------------------------------------------------------------------------

describe('submit_quotaMessage', () => {
  const submit_quotaMessage = (data) => evalFromSource(SUBMIT_VIEW_JS, 'submit_quotaMessage')(data);
  const resetsAt = '2026-11-01T00:00:00.000Z';
  const resetDate = new Date(resetsAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

  it('names the storage limit and tells a free tenant to add a payment method', () => {
    const msg = submit_quotaMessage({
      limitType: 'quota',
      detail: `Storage quota reached (10.0 GB of 10.0 GB). Add a payment method to continue capturing. Resets ${resetsAt}.`,
      quota: { resource: 'storage', limit: 10737418240, used: 10737418240, resetsAt },
    });
    expect(msg).toContain('Monthly storage limit reached');
    expect(msg).not.toContain('capture limit');
    expect(msg).toContain('Add a payment method in Settings');
  });

  it('tells a free tenant at the capture limit to add a payment method', () => {
    const msg = submit_quotaMessage({
      limitType: 'quota',
      detail: `Free tier limit reached (200/200). Add a payment method to continue capturing. Resets ${resetsAt}.`,
      quota: { resource: 'captures', limit: 200, used: 200, resetsAt },
    });
    expect(msg).toContain('Monthly capture limit reached');
    expect(msg).toContain('Add a payment method in Settings');
  });

  it('reads the reset date from quota.resetsAt', () => {
    const msg = submit_quotaMessage({
      limitType: 'quota',
      detail: `Free tier limit reached (200/200). Add a payment method to continue capturing. Resets ${resetsAt}.`,
      quota: { resource: 'captures', limit: 200, used: 200, resetsAt },
    });
    expect(msg).toContain(resetDate);
  });

  it('passes on what the API says about the monthly limit', () => {
    const detail = 'One more capture would cost more than your monthly limit of EUR 20.00 (EUR 20.00 used). Raise the limit on the Billing page of the dashboard, or wait for the new month.';
    const msg = submit_quotaMessage({
      limitType: 'quota',
      detail: `${detail} Resets ${resetsAt}.`,
      quota: { resource: 'cost', limit: 20, used: 20, resetsAt },
    });
    expect(msg).toBe(`${detail} It starts on ${resetDate}.`);
  });

  it('points a tenant with a payment method to Settings without asking for one', () => {
    const msg = submit_quotaMessage({
      limitType: 'quota',
      detail: `Monthly capture quota reached (5/5). Resets ${resetsAt}. View usage in Settings.`,
      quota: { resource: 'captures', limit: 5, used: 5, resetsAt },
    });
    expect(msg).toContain('View usage in Settings');
    expect(msg).not.toContain('Add a payment method');
  });
});


// ---------------------------------------------------------------------------
// Bulk capture helpers (phase 0130)
// ---------------------------------------------------------------------------

describe('bulk_parseList -- pasted URL list', () => {
  const bulk_parseList = (text) => evalFromSource(SUBMIT_VIEW_JS, 'bulk_parseList')(text);

  it('normalises each line, drops blanks and duplicates', () => {
    const r = bulk_parseList('https://example.com/a\n\nexample.com/b\nhttps://example.com/a\n  https://example.com/c  ');
    expect(r.urls).toEqual(['https://example.com/a', 'https://example.com/b', 'https://example.com/c']);
    expect(r.invalid).toEqual([]);
    expect(r.capped).toBe(false);
  });

  it('reports lines that are not URLs', () => {
    const r = bulk_parseList('https://example.com/a\nnot a url\nftp://example.com/x');
    expect(r.urls).toEqual(['https://example.com/a']);
    expect(r.invalid).toEqual(['not a url', 'ftp://example.com/x']);
  });

  it('keeps at most 200 URLs', () => {
    const text = Array.from({ length: 250 }, (_, i) => `https://example.com/p${i}`).join('\n');
    const r = bulk_parseList(text);
    expect(r.urls).toHaveLength(200);
    expect(r.capped).toBe(true);
  });
});

describe('bulk_parseList -- rows pasted from a spreadsheet', () => {
  const run = (name) => (...args) => evalFromSource(SUBMIT_VIEW_JS, name)(...args);
  const parse = run('bulk_parseList');

  it('takes the cell that is an address and keeps the others as the note', () => {
    const r = parse('https://www.bellingcat.com/about/\tBellingcat about page\ten\n\thttps://example.com/b\t\t \r\n3\tShop X\texample.org/item?id=1\tasked twice');
    expect(r.urls).toEqual(['https://www.bellingcat.com/about/', 'https://example.com/b', 'https://example.org/item?id=1']);
    expect(r.notes).toEqual({
      'https://www.bellingcat.com/about/': 'Bellingcat about page\nen',
      'https://example.org/item?id=1': '3\nShop X\nasked twice',
    });
    expect(r.invalid).toEqual([]);
    expect(r.spaced).toEqual([]);
  });

  it('prefers an address with https to a cell that only looks like a host name', () => {
    expect(parse('report.pdf\thttps://example.com/a').urls).toEqual(['https://example.com/a']);
    expect(parse('me@example.com\tpr\u00fcfung.de/seite').urls).toEqual(['https://xn--prfung-4ya.de/seite']);
  });

  it('reads a cell in quotes as one cell', () => {
    const r = parse('https://example.com/a\t"first line\nsecond ""line"""\ten\nhttps://example.com/b\tx');
    expect(r.urls).toEqual(['https://example.com/a', 'https://example.com/b']);
    expect(r.notes['https://example.com/a']).toBe('first line second "line"\nen');
  });

  it('names a row without an address, such as the column titles', () => {
    expect(parse('Address\tNote\nhttps://example.com/a\tx').invalid).toEqual(['Address | Note']);
  });

  it('puts the notes of the same address together', () => {
    const r = parse('https://example.com/a\tone\nhttps://example.com/a\ttwo\nhttps://example.com/a\ttwo');
    expect(r.urls).toEqual(['https://example.com/a']);
    expect(r.notes).toEqual({ 'https://example.com/a': 'one\ntwo' });
  });

  it('sets an address with a space in it apart', () => {
    const r = parse('https://example.com/about/ About page\nhttps://example.com/my file.pdf\ta note\nhttps://example.com/b ');
    expect(r.urls).toEqual(['https://example.com/b']);
    expect(r.spaced).toEqual(['https://example.com/about/ About page', 'https://example.com/my file.pdf']);
    const taken = parse('https://example.com/my file.pdf\ta note', true);
    expect(taken.urls).toEqual(['https://example.com/my%20file.pdf']);
    expect(taken.spaced).toEqual([]);
    expect(taken.notes).toEqual({ 'https://example.com/my%20file.pdf': 'a note' });
  });

  it('gives the forms for crawls and schedules the address of each line', () => {
    expect(run('bulk_lines')('https://example.com/a\tnote\n\nexample.com/b\nAddress\tNote')).toEqual(['https://example.com/a', 'example.com/b', 'Address | Note']);
  });

  it('puts another address in the place of one, and leaves the rest of the list', () => {
    const list = 'https://t.me/s/durov/1\tfirst\nhttps://t.me/durov/12\nhttps://example.com/a\tsee https://t.me/durov/1';
    expect(run('bulk_withInstead')(list)).toBe('https://t.me/durov/1?embed=1&mode=tme\tfirst\nhttps://t.me/durov/12?embed=1&mode=tme\nhttps://example.com/a\tsee https://t.me/durov/1');
  });
});

describe('bulk_nextStep -- pacing batches by the rate-limit headers', () => {
  const bulk_nextStep = (headers) => evalFromSource(SUBMIT_VIEW_JS, 'bulk_nextStep')(headers);
  const h = (obj) => ({ get: (name) => (name in obj ? String(obj[name]) : null) });

  it('sends the next batch at once while the minute has room', () => {
    expect(bulk_nextStep(h({ 'X-RateLimit-Limit': 10, 'X-RateLimit-Remaining': 4, 'X-RateLimit-Reset': 30 })))
      .toEqual({ chunk: 4, waitSeconds: 0 });
  });

  it('waits for the reset when the minute is used up, then sends a full batch', () => {
    expect(bulk_nextStep(h({ 'X-RateLimit-Limit': 10, 'X-RateLimit-Remaining': 0, 'X-RateLimit-Reset': 42 })))
      .toEqual({ chunk: 10, waitSeconds: 42 });
  });

  it('never sends more than 20, the batch maximum', () => {
    expect(bulk_nextStep(h({ 'X-RateLimit-Limit': 50, 'X-RateLimit-Remaining': 50, 'X-RateLimit-Reset': 60 })))
      .toEqual({ chunk: 20, waitSeconds: 0 });
  });

  it('falls back to 10 a minute when the headers are missing', () => {
    expect(bulk_nextStep(h({}))).toEqual({ chunk: 10, waitSeconds: 0 });
  });
});

// ---------------------------------------------------------------------------
// Empty captures list: new accounts reached it and left without a capture
// (wrl-backlog#90). It says what a capture gives, offers an example URL to
// fill in, and links the API and MCP guides for those who came to build.
// ---------------------------------------------------------------------------

describe('empty captures list -- what a capture gives and where to start', () => {
  const submit_emptyState = evalFromSource(SUBMIT_VIEW_JS, 'submit_emptyState');

  it('says what a capture produces and that anyone can check it', () => {
    const { text } = submit_emptyState('');
    for (const word of ['screenshot', 'HTML', 'WACZ', 'signed', 'timestamped', 'anyone']) {
      expect(text).toContain(word);
    }
  });

  it('offers an example URL to fill in, the article the landing page shows', () => {
    expect(submit_emptyState('').example).toEqual({
      url: 'https://en.wikipedia.org/wiki/Link_rot',
      label: 'Try it with Wikipedia\u2019s \u201cLink rot\u201d article',
    });
  });

  it('links the API quick start and the MCP guide', () => {
    expect(submit_emptyState('').links).toEqual([
      { href: 'https://docs.webresourceledger.com/', text: 'API quick start' },
      { href: 'https://docs.webresourceledger.com/mcp/', text: 'MCP setup for AI assistants' },
    ]);
  });

  it('keeps a list filtered to one schedule to its own text, without example or links', () => {
    expect(submit_emptyState('schedule')).toEqual({
      text: 'This schedule has not made any captures yet. Its first one runs at the next scheduled time.',
      example: null,
      links: [],
    });
  });
});

// ---------------------------------------------------------------------------
// Sites PR 2: the Changed and Unchanged badges follow the page's text when the
// change summary has a text level, and the old overall flag otherwise
// ---------------------------------------------------------------------------

describe('pageChanged -- what the change badge says', () => {
  const pageChanged = evalFromSource(SUBMIT_VIEW_JS, 'pageChanged');

  it('follows the text level when there is one', () => {
    expect(pageChanged({ changed: true, text: { changed: false } })).toBe(false);
    expect(pageChanged({ changed: true, text: { changed: true } })).toBe(true);
  });

  it('falls back to the overall flag for summaries made before the text level', () => {
    expect(pageChanged({ changed: true })).toBe(true);
    expect(pageChanged({ changed: false })).toBe(false);
  });

  it('is null without a summary', () => {
    expect(pageChanged(null)).toBeNull();
  });
});
