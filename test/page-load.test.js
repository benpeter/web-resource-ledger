// tva
// Phase 0343: by which way WRL's browser came to the page, and which browser it
// was. The IP address, the certificate and the protocol are not in the record:
// Cloudflare's browser doesn't tell them.
import { env } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { unzipSync } from 'fflate';
import { watchPageLoad, pageLoadRows, PAGE_LOAD_ROWS_JS } from '../src/page-load.js';
import { performCapture } from '../src/capture.js';
import { createCapture, getCapture } from '../src/db.js';
import { stubRenderer } from './fixtures.js';

const HOST = 'www.court.example';

/** A page as the watcher uses it: the answers its main frame got. */
function fakePage() {
  const mainFrame = {};
  const listeners = [];
  const page = { mainFrame: () => mainFrame, on: (event, listener) => { if (event === 'response') listeners.push(listener); } };
  const answer = (url, status, { headers = {}, frame = () => mainFrame } = {}) => {
    const response = {
      url: () => url, status: () => status, headers: () => headers,
      request: () => ({ isNavigationRequest: () => true, frame }),
    };
    listeners.forEach((listener) => listener(response));
    return response;
  };
  return { page, answer };
}

describe('watchPageLoad', () => {
  it('records each address with the status of its answer, and nothing else', () => {
    const { page, answer } = fakePage();
    const load = watchPageLoad(page);
    answer('http://court.example/#top', 301);
    expect(load.record(answer(`https://${HOST}/`, 200))).toEqual({
      steps: [{ url: 'http://court.example/', status: 301 }, { url: `https://${HOST}/`, status: 200 }],
    });
  });

  it('gives a step the browser made itself no status, because no server answered', () => {
    const { page, answer } = fakePage();
    const load = watchPageLoad(page);
    answer('http://court.example/', 307, { headers: { location: 'https://court.example/', 'non-authoritative-reason': 'HSTS' } });
    answer('https://court.example/', 307, { headers: { location: `https://${HOST}/` } });
    expect(load.record(answer(`https://${HOST}/`, 200)).steps).toEqual([
      { url: 'http://court.example/', status: null }, { url: 'https://court.example/', status: 307 }, { url: `https://${HOST}/`, status: 200 },
    ]);
  });

  it('keeps the status of an answer over https, whatever header the server sends', () => {
    const { page, answer } = fakePage();
    const load = watchPageLoad(page);
    answer('https://court.example/', 302, { headers: { 'non-authoritative-reason': 'HSTS' } });
    expect(load.record(answer(`https://${HOST}/`, 200)).steps[0].status).toBe(302);
  });

  it('ends at the page the capture has, and counts a reload with the same answer once', () => {
    const { page, answer } = fakePage();
    const load = watchPageLoad(page);
    answer(`https://${HOST}/`, 200);
    const kept = answer(`https://${HOST}/`, 200);
    answer(`https://${HOST}/later`, 200);
    answer(`https://${HOST}/frame`, 200, { frame: () => ({}) });
    answer(`https://${HOST}/gone`, 200, { frame: () => { throw new Error('detached'); } });
    expect(load.record(kept).steps).toEqual([{ url: `https://${HOST}/`, status: 200 }]);
  });

  it('is null without an answer', () => {
    expect(watchPageLoad(fakePage().page).record(null)).toBeNull();
  });

  it('drops passwords from addresses and leaves out one that is too long', () => {
    const { page, answer } = fakePage();
    const load = watchPageLoad(page);
    answer('https://me:pw@court.example/', 302);
    answer(`https://court.example/${'a'.repeat(3000)}`, 302);
    const { steps } = load.record(answer(`https://${HOST}/`, 200));
    expect(steps).toEqual([{ url: 'https://court.example/', status: 302 }, { url: null, status: 302 }, { url: `https://${HOST}/`, status: 200 }]);
  });
});

const PAGE_LOAD = { steps: [{ url: 'http://court.example/', status: 301 }, { url: `https://${HOST}/`, status: 200 }] };

describe('performCapture -- the way to the page', () => {
  const ID = 'cap_0343001234567890abcdef1234560001';
  beforeEach(() => env.DB.prepare('DELETE FROM captures WHERE id = ?').bind(ID).run());

  async function capture(extra) {
    const url = 'http://court.example/';
    await createCapture(env.DB, ID, url, '93.184.216.34', 'default');
    await performCapture(env, url, '93.184.216.34', ID, 'default', undefined, async () => ({ ...await stubRenderer(), ...extra }));
    const record = await getCapture(env.DB, ID);
    const files = unzipSync(new Uint8Array(await (await env.BUCKET.get(record.wacz.key)).arrayBuffer()));
    return { record, signed: JSON.parse(new TextDecoder().decode(files['datapackage.json'])).captureSettings };
  }

  it('stores it and signs it into the bundle', async () => {
    const { record, signed } = await capture({ pageLoad: PAGE_LOAD, browserVersion: '159.0.8154.112' });
    for (const settings of [record.captureSettings, signed]) {
      expect(settings.pageLoad).toEqual(PAGE_LOAD);
      expect(settings.browserVersion).toBe('159.0.8154.112');
    }
  });

  it('does the same for a file the browser received', async () => {
    const file = { status: 200, statusText: 'OK', headers: {}, contentType: 'application/pdf', bytes: new Uint8Array([1]) };
    const { signed } = await capture({ file, pageLoad: PAGE_LOAD, browserVersion: '159.0.8154.112' });
    expect(signed).toMatchObject({ method: 'fetch', fetchedBy: 'browser', pageLoad: PAGE_LOAD, browserVersion: '159.0.8154.112' });
  });

  it('leaves the fields out when the browser said nothing', async () => {
    const { record } = await capture({});
    expect(record.captureSettings).not.toHaveProperty('pageLoad');
    expect(record.captureSettings).not.toHaveProperty('browserVersion');
  });
});

describe('pageLoadRows', () => {
  // The verification page and the dashboard run the same rows as a script
  const inPage = new Function(`${PAGE_LOAD_ROWS_JS}\nreturn pageLoad_rows;`)();
  const both = (settings) => {
    const rows = pageLoadRows(settings);
    expect(inPage(settings)).toEqual(rows);
    return Object.fromEntries(rows);
  };

  it('says by which way the browser came and which one it was', () => {
    expect(both({ pageLoad: PAGE_LOAD, browserVersion: '159.0.8154.112' })).toEqual({
      Redirects: 'HTTP 301 from http://court.example/, then HTTP 200 from https://www.court.example/',
      Browser: 'Chromium 159.0.8154.112',
    });
  });

  it('says it when the browser itself went to https', () => {
    const own = { url: 'http://court.example/', status: null };
    const page = { url: `https://${HOST}/`, status: 200 };
    expect(both({ pageLoad: { steps: [own, page] } }).Redirects)
      .toBe('The browser itself went from http://court.example/ to https, then HTTP 200 from https://www.court.example/');
    expect(both({ pageLoad: { steps: [{ url: 'http://a.example/', status: 301 }, own, page] } }).Redirects)
      .toBe('HTTP 301 from http://a.example/, then the browser itself went from http://court.example/ to https, then HTTP 200 from https://www.court.example/');
  });

  it('leaves out what is missing', () => {
    expect(both({ pageLoad: { steps: [{ url: 'https://a.example/', status: 200 }] } })).toEqual({});
    expect(both({ version: 1 })).toEqual({});
    expect(both(null)).toEqual({});
  });
});
