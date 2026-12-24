// tva
// Where a redirect ended (spec section 3.3, phase 0291): the capture keeps the
// requested URL, and the address of the page it shows was recorded nowhere.
// The crawler needs it to resolve relative links.
import { env } from 'cloudflare:test';
import { fetchMock } from './fetch-mock.js';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { unzipSync } from 'fflate';
import { performCapture, finalAddress } from '../src/capture.js';
import { createCapture, getCapture } from '../src/db.js';
import { consentNotDetectedRenderer } from './fixtures.js';

const ID = 'cap_f1a10000000000000000000000000001';
const ORIGIN = 'https://redirect.example';
const URL_ASKED = `${ORIGIN}/blog`;

describe('finalAddress', () => {
  it('is the address the page ended at', () => {
    expect(finalAddress('https://example.com/blog', 'https://example.com/blog/')).toBe('https://example.com/blog/');
    expect(finalAddress('http://example.com/', 'https://example.com/')).toBe('https://example.com/');
    expect(finalAddress('https://example.com/', 'https://www.example.org/de?x=1')).toBe('https://www.example.org/de?x=1');
  });

  it('is null when the page is at the requested URL', () => {
    expect(finalAddress('https://example.com/a?b=1', 'https://example.com/a?b=1')).toBeNull();
    expect(finalAddress('https://EXAMPLE.com', 'https://example.com/')).toBeNull();
  });

  it('is null when only the fragment differs', () => {
    expect(finalAddress('https://example.com/a', 'https://example.com/a#top')).toBeNull();
    expect(finalAddress('https://example.com/a#top', 'https://example.com/a')).toBeNull();
  });

  it('is null when the browser only writes the same characters another way', () => {
    expect(finalAddress('https://example.com/a^b?c=d|e', 'https://example.com/a%5Eb?c=d%7Ce')).toBeNull();
    expect(finalAddress('https://example.com/a%2Fb', 'https://example.com/a/b')).toBe('https://example.com/a/b');
  });

  it('is null for an address that is not a web page', () => {
    expect(finalAddress('https://example.com/', 'about:blank')).toBeNull();
    expect(finalAddress('https://example.com/', 'chrome-error://chromewebdata/')).toBeNull();
    expect(finalAddress('https://example.com/', '')).toBeNull();
  });

  it('drops a user name and a password from the address', () => {
    expect(finalAddress('https://example.com/', 'https://user:secret@example.com/in')).toBe('https://example.com/in');
  });

  it('is null for an address longer than a capture URL may be', () => {
    expect(finalAddress('https://example.com/', `https://example.com/?x=${'a'.repeat(2048)}`)).toBeNull();
  });
});

async function signedQuality() {
  const record = await getCapture(env.DB, ID);
  const files = unzipSync(new Uint8Array(await (await env.BUCKET.get(record.wacz.key)).arrayBuffer()));
  return JSON.parse(new TextDecoder().decode(files['datapackage.json'])).captureQuality;
}

describe('performCapture -- where a redirect ended', () => {
  beforeEach(async () => {
    fetchMock.activate();
    fetchMock.disableNetConnect();
    fetchMock.get(ORIGIN).intercept({ path: () => true, method: 'GET' })
      .reply(301, '', { headers: { location: `${ORIGIN}/blog/`, 'content-type': 'text/html' } }).persist();
    await env.DB.prepare('DELETE FROM captures WHERE id = ?').bind(ID).run();
    await createCapture(env.DB, ID, URL_ASKED, '93.184.216.34', 'default');
  });
  afterEach(() => { fetchMock.deactivate(); });

  it('records the final address on the capture and signs it into the bundle', async () => {
    const renderer = async (...args) => {
      const result = await consentNotDetectedRenderer(...args);
      return { ...result, render: { ...result.render, finalUrl: `${ORIGIN}/blog/` } };
    };
    await performCapture(env, URL_ASKED, '93.184.216.34', ID, 'default', undefined, renderer);

    const record = await getCapture(env.DB, ID);
    expect(record.url).toBe(URL_ASKED);
    expect(record.render.finalUrl).toBe(`${ORIGIN}/blog/`);
    expect((await signedQuality()).finalUrl).toBe(`${ORIGIN}/blog/`);
  });

  it('records nothing without a redirect', async () => {
    await performCapture(env, URL_ASKED, '93.184.216.34', ID, 'default', undefined, consentNotDetectedRenderer);

    expect((await getCapture(env.DB, ID)).render).not.toHaveProperty('finalUrl');
    expect(await signedQuality()).not.toHaveProperty('finalUrl');
  });

  it('records it for a file the browser was redirected to', async () => {
    const fileRenderer = async () => ({
      file: {
        status: 200, statusText: 'OK', headers: { 'content-type': 'application/pdf' },
        contentType: 'application/pdf', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]), finalUrl: `${ORIGIN}/files/report.pdf`,
      },
    });
    await performCapture(env, URL_ASKED, '93.184.216.34', ID, 'default', undefined, fileRenderer);

    expect((await getCapture(env.DB, ID)).render.finalUrl).toBe(`${ORIGIN}/files/report.pdf`);
    expect(await signedQuality()).toEqual({ renderQuality: 'full', httpStatus: 200, finalUrl: `${ORIGIN}/files/report.pdf` });
  });
});
