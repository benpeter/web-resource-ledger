// tva
// Phase 0344: the first lines of the verification page say what the check shows
// and what it can't, and the page compares a file somebody was given.
import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { fetchMock } from './fetch-mock.js';
import { cleanDb } from './fixtures.js';
import { createCapture, getCapture } from '../src/db.js';
import { performCapture } from '../src/capture.js';
import { htmlVerifyResponse } from '../src/verify-page.js';

const ID = 'cap_' + '44'.repeat(16);
const HASH = 'sha256:' + 'ab'.repeat(32);
const CARD = {
  url: 'https://example.com/', completedAt: '2026-10-23T07:57:02.055Z', verified: true,
  since: '2026-10-23T07:57:00.000Z', timeConfirmed: true, httpStatus: 200, fileHash: HASH, keyId: 'ab487612',
};
const pageOf = (card, quote) => htmlVerifyResponse(ID, 'https://verify.test', 'no-store', { ...CARD, ...card }, quote).text();
/** What is on the page without its script */
const staticPart = async (card, quote) => (await pageOf(card, quote)).split('<script>')[0];

describe('the first lines of the verification page', () => {
  it('say since when the record is unchanged, before anything else', async () => {
    const html = await staticPart();
    const main = html.slice(html.indexOf('<main>'));
    expect(main).toContain('<p class="status-heading">Verified: unchanged since 23 October 2026, 07:57 UTC</p>');
    expect(main.indexOf('status-heading')).toBeLessThan(main.indexOf('id="loading"'));
  });

  it("say what the record can't show, who runs WRL, and to save the file", async () => {
    const html = await staticPart();
    expect(html).toContain("doesn't show who runs the site, whether the page is true, or that other visitors saw the same");
    expect(html).toContain('The person who ordered the record chose the address and the time.');
    expect(html).toContain('href="https://docs.webresourceledger.com/what-a-record-cant-show/"');
    expect(html).toContain('Gerhard Benjamin Peter, Marburg, Germany');
    expect(html).toContain('Records can be deleted');
    expect(html).toContain(`href="/v1/captures/${ID}/artifacts/wacz"`);
    expect(html).toContain('href="https://docs.webresourceledger.com/verification/#check-without-wrl"');
  });

  it('say so when the site answered with an error', async () => {
    expect(await staticPart({ httpStatus: 404 })).toContain('The site answered with an error (HTTP 404).');
    for (const httpStatus of [200, null, undefined, '404<script>']) {
      expect(await staticPart({ httpStatus }), String(httpStatus)).not.toContain('answered with an error');
    }
  });

  it('say so when no independent authority confirmed the time', async () => {
    expect(await staticPart()).not.toContain('own clock');
    expect(await staticPart({ timeConfirmed: false })).toContain("The time is from WRL's own clock. No independent authority confirmed it.");
  });

  it('say that a record that failed the check is not to be relied on', async () => {
    const html = await staticPart({ verified: false });
    expect(html).toContain('<p class="status-heading">Verification Failed</p>');
    expect(html).toContain("don't rely on it");
    expect(html).not.toContain('unchanged since');
  });

  it('have the address without a script, escaped', async () => {
    const html = await staticPart({ url: 'https://example.com/"><script>alert(1)</script>' });
    expect(html).toContain('Address: https://example.com/&quot;&gt;&lt;script&gt;alert(1)');
  });

  it('turn to failed when the data the page loads says so', async () => {
    const script = (await pageOf()).split('<script>')[1];
    expect(script).toMatch(/if \(!verifyData\.verified\)/);
    expect(script).toContain('Verification Failed');
  });
});

describe('a file somebody was given', () => {
  it('shows the hash and the commands without a script', async () => {
    const html = await staticPart();
    expect(html).toContain('Check the file you were given');
    expect(html).toContain('ab'.repeat(32));
    expect(html).toContain('shasum -a 256');
    expect(html).toContain('certutil -hashfile');
  });

  it('has a labeled file field that only appears with a script, outside of any form', async () => {
    const html = await staticPart();
    expect(html).toMatch(/<div id="file-check"[^>]* hidden>/);
    expect(html).toContain('<label for="file-check-input">');
    expect(html).toContain('<input type="file" id="file-check-input">');
    expect(html).toMatch(/<p id="file-check-says" role="status"/);
    expect(html).toContain('Nothing is uploaded.');
    expect(html.match(/<form[\s\S]*?<\/form>/)[0]).not.toContain('type="file"');
  });

  it('is left out when the hash is not known, or the record failed the check', async () => {
    expect(await staticPart({ fileHash: null })).not.toContain('Check the file you were given');
    expect(await staticPart({ verified: false })).not.toContain('Check the file you were given');
  });

  it('keeps the policy as strict as it was', () => {
    expect(htmlVerifyResponse(ID, 'https://verify.test', 'no-store', CARD).headers.get('Content-Security-Policy')).toBe(
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  });
});

describe('GET /v1/verify/{id} as a page', () => {
  beforeEach(async () => {
    await cleanDb(env.DB);
    fetchMock.activate();
    fetchMock.disableNetConnect();
    fetchMock.get('https://example.com').intercept({ path: '/gone', method: 'GET' }).reply(404, 'gone', { headers: { 'content-type': 'text/html' } });
    await createCapture(env.DB, ID, 'https://example.com/gone', '1.2.3.4', 'limits');
    await performCapture(env, 'https://example.com/gone', '1.2.3.4', ID, 'limits', undefined, async () => ({ screenshot: new Uint8Array([1]), html: '<h1>Not found</h1>', partial: false, render: { httpStatus: 404 }, consent: null }));
  });
  afterEach(() => fetchMock.deactivate());

  it('is true for a page that answered 404, and has the hash and the key of the record', async () => {
    const res = await SELF.fetch(`https://verify.webresourceledger.com/v1/verify/${ID}`, { headers: { Accept: 'text/html', 'CF-Connecting-IP': '10.3.4.4' } });
    const html = await res.text();
    const { wacz } = await getCapture(env.DB, ID);
    const [first] = html.split('<script>');
    expect(first).toMatch(/Verified: unchanged since \d{1,2} [A-Z][a-z]+ \d{4}, \d\d:\d\d UTC/);
    expect(first).toContain('The site answered with an error (HTTP 404).');
    // No timestamp authority answers in this test
    expect(first).toContain("The time is from WRL's own clock.");
    expect(first).toContain(wacz.key.match(/sha256:([a-f0-9]{64})/)[1]);
    expect(html).toContain(`"${wacz.keyId}"`);
  });
});
