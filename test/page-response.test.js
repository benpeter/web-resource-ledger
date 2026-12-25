// tva
// Phase 0342: the response headers of a capture are the ones the browser got
// with the page. WRL used to fetch them in a second request, and for three
// German court pages that request failed inside Cloudflare: the signed headers
// said 525 and "server: cloudflare" while the browser had got 200 or 404.
import { env } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { unzipSync } from 'fflate';
import { mayBeFile, responseRecord, headersFetchedSeparately } from '../src/page-response.js';
import { performCapture } from '../src/capture.js';
import { diffHeaders, computeChangeSummary } from '../src/diff.js';
import { createCapture, getCapture } from '../src/db.js';
import { stubRenderer } from './fixtures.js';

const ID = 'cap_0342001234567890abcdef1234560001';
const PAGE = 'https://court.example/press';
const BROWSER_HEADERS = {
  source: 'browser', url: PAGE, status: 404, statusText: 'Not Found',
  headers: { server: 'Apache', 'content-type': 'text/html' },
};

const response = (over = {}) => ({
  url: () => PAGE,
  status: () => 200,
  statusText: () => 'OK',
  headers: () => ({ server: 'Apache' }),
  allHeaders: async () => ({ server: 'Apache', 'set-cookie': 'id=secret; Path=/\nb=secret2', 'x-a': '1, 2' }),
  ...over,
});

describe('responseRecord', () => {
  it('has the address, the status and all headers, without the values of cookies', async () => {
    const record = await responseRecord(response());
    expect(record).toEqual({
      source: 'browser', url: PAGE, status: 200, statusText: 'OK',
      headers: { server: 'Apache', 'set-cookie': '[redacted]', 'x-a': '1, 2' },
    });
    expect(JSON.stringify(record)).not.toContain('secret');
  });

  it('leaves out a user name and password in the address', async () => {
    const record = await responseRecord(response({ url: () => 'https://me:pw@court.example/press' }));
    expect(record.url).toBe(PAGE);
  });

  it('takes the headers the browser reported first when the full list does not come', async () => {
    vi.useFakeTimers();
    try {
      const record = responseRecord(response({ allHeaders: () => new Promise(() => {}) }));
      await vi.advanceTimersByTimeAsync(5000);
      expect((await record).headers).toEqual({ server: 'Apache' });
    } finally {
      vi.useRealTimers();
    }
    expect((await responseRecord(response({ allHeaders: async () => { throw new Error('gone'); } }))).headers).toEqual({ server: 'Apache' });
  });

  it('is null when the browser reported no response', async () => {
    expect(await responseRecord(null)).toBeNull();
  });
});

describe('mayBeFile', () => {
  it('is true for an address that ends like a file', () => {
    for (const path of ['/report.pdf', '/a/data.JSON', '/robots.txt', '/feed.xml?x=1', '/backup.tar.gz', '/x.7z']) {
      expect(mayBeFile(`https://a.example${path}`), path).toBe(true);
    }
  });

  it('is false for pages', () => {
    for (const path of ['/', '/press', '/press/', '/index.html', '/index.php?file=a.pdf', '/a.HTM', '/a.aspx', '/a.jsp', '/v1.2/start', '/2026.12.25', '/a.pdf/']) {
      expect(mayBeFile(`https://a.example${path}`), path).toBe(false);
    }
  });
});

describe('headersFetchedSeparately', () => {
  const headers = { headers: 'captures/x/headers.json' };
  it('is true only for a page whose record does not say that the headers came with it', () => {
    expect(headersFetchedSeparately({ artifacts: headers, captureSettings: { version: 1 } })).toBe(true);
    expect(headersFetchedSeparately({ artifacts: headers, captureSettings: null })).toBe(true);
    expect(headersFetchedSeparately({ artifacts: headers, captureSettings: { version: 1, headersSource: 'browser' } })).toBe(false);
    expect(headersFetchedSeparately({ artifacts: headers, captureSettings: { version: 1, method: 'fetch' } })).toBe(false);
    expect(headersFetchedSeparately({ artifacts: { html: 'x' }, captureSettings: { version: 1 } })).toBe(false);
  });
});

describe('performCapture -- headers of the page load', () => {
  let asked;
  let realFetch;
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM captures WHERE id = ?').bind(ID).run();
    asked = [];
    realFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const address = new Request(input, init).url;
      asked.push(address);
      // What Cloudflare answered in place of the court's server
      return new Response('error code: 525', { status: 525, headers: { server: 'cloudflare' } });
    };
  });
  afterEach(() => { globalThis.fetch = realFetch; });

  async function capture(url, headers) {
    await createCapture(env.DB, ID, url, '93.184.216.34', 'default');
    const renderer = async (...args) => ({ ...await stubRenderer(...args), render: { httpStatus: 404, durationMs: 1 }, headers });
    expect((await performCapture(env, url, '93.184.216.34', ID, 'default', undefined, renderer)).ok).toBe(true);
    const record = await getCapture(env.DB, ID);
    const files = unzipSync(new Uint8Array(await (await env.BUCKET.get(record.wacz.key)).arrayBuffer()));
    return { record, text: (name) => new TextDecoder('latin1').decode(files[name]) };
  }

  it('stores and signs what the browser got, and sends the site no request of its own', async () => {
    const { record, text } = await capture(PAGE, BROWSER_HEADERS);

    expect(await (await env.BUCKET.get(record.artifacts.headers)).json()).toEqual(BROWSER_HEADERS);
    expect(record.captureSettings.headersSource).toBe('browser');
    expect(JSON.parse(text('datapackage.json')).captureSettings.headersSource).toBe('browser');
    expect(text('archive/data.warc')).toContain(JSON.stringify(BROWSER_HEADERS));
    expect(text('archive/data.warc')).not.toContain('cloudflare');
    expect(asked.filter((address) => address.startsWith('https://court.example/'))).toEqual([]);
  });

  it('gives the page the same status in the index of the bundle', async () => {
    const { text } = await capture(PAGE, BROWSER_HEADERS);
    const entry = text('indexes/index.cdxj').split('\n').find((line) => line.includes('"text/html"'));
    expect(JSON.parse(entry.slice(entry.indexOf('{'))).status).toBe('404');
  });

  it('completes without headers when the browser reported none', async () => {
    const { record } = await capture(PAGE, null);
    expect(record.artifacts.headers).toBeUndefined();
    expect(record.captureSettings).not.toHaveProperty('headersSource');
  });

  it('asks first what an address that ends like a file is, and still records the browser\'s headers', async () => {
    const url = 'https://court.example/ruling.pdf';
    const { record } = await capture(url, { ...BROWSER_HEADERS, url });
    expect(asked.filter((address) => address === url)).toHaveLength(1);
    expect((await (await env.BUCKET.get(record.artifacts.headers)).json()).status).toBe(404);
  });
});

describe('diffHeaders -- headers from different sources', () => {
  const separate = { status: 525, statusText: '', headers: { server: 'cloudflare' } };

  it('does not compare a separate request with the page load', () => {
    for (const [a, b] of [[separate, BROWSER_HEADERS], [BROWSER_HEADERS, separate]]) {
      const diff = diffHeaders(a, b);
      expect(diff).toEqual({ changed: false, compared: false, added: [], removed: [], modified: [], unchanged: 0, statusChanged: false });
      expect(computeChangeSummary({ changed: false }, diff, { changed: false })).toMatchObject({ changed: false, headers: { changed: false, changes: 0, compared: false } });
    }
  });

  it('compares two of the same kind as before', () => {
    const now = { ...BROWSER_HEADERS, status: 200, headers: { ...BROWSER_HEADERS.headers, server: 'nginx' } };
    const diff = diffHeaders(BROWSER_HEADERS, now);
    expect(diff).toMatchObject({ changed: true, statusChanged: true, modified: [{ name: 'server' }] });
    expect(diff).not.toHaveProperty('compared');
    expect(diffHeaders(separate, separate).unchanged).toBe(1);
  });
});
