// tva
import { env, SELF } from 'cloudflare:test';
import { fetchMock } from './fetch-mock.js';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { performCapture } from '../src/capture.js';
import { createCapture } from '../src/db.js';
import { PNG_BYTES, TEST_HTML, TEST_URL, TEST_IP, stubRenderer } from './fixtures.js';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const TEST_ID     = 'cap_' + 'a'.repeat(32);
const TEST_ORIGIN = 'https://example.com';

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

beforeEach(async () => {
  // Clean D1 capture
  await env.DB.prepare('DELETE FROM captures WHERE id = ?').bind(TEST_ID).run();

  // Clean R2 -- all .wacz objects and anything prefixed with TEST_ID
  const listed = await env.BUCKET.list({ prefix: 'captures/' });
  await Promise.all(
    listed.objects
      .filter(obj => obj.key.endsWith('.wacz') || obj.key.includes(TEST_ID))
      .map(obj => env.BUCKET.delete(obj.key)),
  );

  // Activate fetchMock for header fetch inside performCapture
  fetchMock.activate();
  fetchMock.disableNetConnect();
  fetchMock
    .get(TEST_ORIGIN)
    .intercept({ path: '/', method: 'GET' })
    .reply(200, 'ok', { headers: { 'content-type': 'text/html' } });

  // Create a real capture with a signed WACZ
  await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
  await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stubRenderer);
});

afterEach(() => {
  fetchMock.deactivate();
});

// ---------------------------------------------------------------------------
// Content negotiation -- Accept header routing
// ---------------------------------------------------------------------------

describe('HEAD /v1/verify/{id} and artifacts', () => {
  it('answers the verification page like GET, without a body', async () => {
    const res = await SELF.fetch(
      new Request(`https://worker.test/v1/verify/${TEST_ID}`, { method: 'HEAD', headers: { Accept: 'text/html' } }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/html');
    expect(await res.text()).toBe('');
  });

  it('answers an artifact like GET, without a body', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${TEST_ID}/artifacts/screenshot`, { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/png');
    expect(await res.text()).toBe('');
  });
});

describe('GET /v1/verify/{id} -- content negotiation', () => {
  it('Accept: text/html returns HTML Content-Type', async () => {
    const res = await SELF.fetch(
      new Request(`https://worker.test/v1/verify/${TEST_ID}`, { headers: { Accept: 'text/html' } }),
    );
    expect(res.headers.get('Content-Type')).toContain('text/html');
  });

  it('Accept: application/json returns JSON Content-Type', async () => {
    const res = await SELF.fetch(
      new Request(`https://worker.test/v1/verify/${TEST_ID}`, { headers: { Accept: 'application/json' } }),
    );
    expect(res.headers.get('Content-Type')).toContain('application/json');
  });

  it('no Accept header returns JSON (backward compatibility)', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/verify/${TEST_ID}`);
    expect(res.headers.get('Content-Type')).toContain('application/json');
  });

  it('Accept: */* returns JSON (curl default)', async () => {
    const res = await SELF.fetch(
      new Request(`https://worker.test/v1/verify/${TEST_ID}`, { headers: { Accept: '*/*' } }),
    );
    expect(res.headers.get('Content-Type')).toContain('application/json');
  });

  it('Accept: text/html, application/json returns HTML (browser default)', async () => {
    const res = await SELF.fetch(
      new Request(`https://worker.test/v1/verify/${TEST_ID}`, { headers: { Accept: 'text/html, application/json' } }),
    );
    expect(res.headers.get('Content-Type')).toContain('text/html');
  });
});

// ---------------------------------------------------------------------------
// Preview cards for shared verification links (backlog #94)
// ---------------------------------------------------------------------------

describe('GET /v1/verify/{id} -- link previews', () => {
  const PREVIEW_AGENTS = [
    'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
    'Twitterbot/1.0',
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)',
    'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
    'WhatsApp/2.23.20.0',
    'TelegramBot (like TwitterBot)',
    'Mozilla/5.0 (Windows NT 6.1; WOW64) SkypeUriPreview Preview/0.5 skype-url-preview@microsoft.com',
    'Mastodon/4.3.0 (http.rb/5.2.0; +https://mastodon.example/)',
    'Mozilla/5.0 (compatible; Bluesky Cardyb/1.1; +mailto:support@bsky.app)',
  ];

  it.each(PREVIEW_AGENTS)('serves the page with a card to %s, which accepts anything', async (userAgent) => {
    const res = await SELF.fetch(
      new Request(`https://worker.test/v1/verify/${TEST_ID}`, { headers: { Accept: '*/*', 'User-Agent': userAgent } }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/html');
    const html = await res.text();
    expect(html).toContain('<meta property="og:title" content="Verified capture of example.com">');
    expect(html).toContain(`<meta property="og:url" content="https://worker.test/v1/verify/${TEST_ID}">`);
  });

  it('gives a browser the same card', async () => {
    const res = await SELF.fetch(
      new Request(`https://worker.test/v1/verify/${TEST_ID}`, { headers: { Accept: 'text/html' } }),
    );
    expect(await res.text()).toContain('<meta property="og:title" content="Verified capture of example.com">');
  });

  it('keeps JSON for other clients that accept anything', async () => {
    const res = await SELF.fetch(
      new Request(`https://worker.test/v1/verify/${TEST_ID}`, { headers: { Accept: '*/*', 'User-Agent': 'curl/8.7.1' } }),
    );
    expect(res.headers.get('Content-Type')).toContain('application/json');
  });

  it('keeps JSON for a preview client that asks for JSON', async () => {
    const res = await SELF.fetch(
      new Request(`https://worker.test/v1/verify/${TEST_ID}`, { headers: { Accept: 'application/json', 'User-Agent': 'Twitterbot/1.0' } }),
    );
    expect(res.headers.get('Content-Type')).toContain('application/json');
  });
});

// ---------------------------------------------------------------------------
// HTML response correctness
// ---------------------------------------------------------------------------

describe('GET /v1/verify/{id} -- HTML response headers', () => {
  it('HTML response status is 200', async () => {
    const res = await SELF.fetch(
      new Request(`https://worker.test/v1/verify/${TEST_ID}`, { headers: { Accept: 'text/html' } }),
    );
    expect(res.status).toBe(200);
  });

  it('HTML response has Content-Security-Policy with default-src \'none\'', async () => {
    const res = await SELF.fetch(
      new Request(`https://worker.test/v1/verify/${TEST_ID}`, { headers: { Accept: 'text/html' } }),
    );
    const csp = res.headers.get('Content-Security-Policy');
    expect(csp).toContain("default-src 'none'");
  });

  it('HTML response has Vary: Accept', async () => {
    const res = await SELF.fetch(
      new Request(`https://worker.test/v1/verify/${TEST_ID}`, { headers: { Accept: 'text/html' } }),
    );
    expect(res.headers.get('Vary')).toBe('Accept');
  });
});

// ---------------------------------------------------------------------------
// Vary header on JSON responses
// ---------------------------------------------------------------------------

describe('GET /v1/verify/{id} -- Vary header on JSON', () => {
  it('JSON response (default Accept) has Vary: Accept', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/verify/${TEST_ID}`);
    expect(res.headers.get('Vary')).toBe('Accept');
  });
});

// ---------------------------------------------------------------------------
// Cache-Control parity
// ---------------------------------------------------------------------------

describe('GET /v1/verify/{id} -- Cache-Control parity', () => {
  it('HTML and JSON responses for same capture have same Cache-Control value', async () => {
    const htmlRes = await SELF.fetch(
      new Request(`https://worker.test/v1/verify/${TEST_ID}`, { headers: { Accept: 'text/html' } }),
    );
    const jsonRes = await SELF.fetch(`https://worker.test/v1/verify/${TEST_ID}`);

    const htmlCc = htmlRes.headers.get('Cache-Control');
    const jsonCc = jsonRes.headers.get('Cache-Control');

    expect(htmlCc).toBe(jsonCc);
  });
});

// ---------------------------------------------------------------------------
// JSON API regression guard
// ---------------------------------------------------------------------------

describe('GET /v1/verify/{id} -- JSON API regression guard', () => {
  it('JSON response shape is unchanged (has verified, capture, signing, checks)', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/verify/${TEST_ID}`);
    const body = await res.json();

    expect(body).toHaveProperty('verified');
    expect(body).toHaveProperty('capture');
    expect(body).toHaveProperty('signing');
    expect(body).toHaveProperty('checks');
  });

  it('capture.url is present in JSON verify response', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/verify/${TEST_ID}`);
    const body = await res.json();
    expect(typeof body.capture?.url).toBe('string');
  });
});

// ---------------------------------------------------------------------------
// HTML template content verification
// ---------------------------------------------------------------------------

describe('GET /v1/verify/{id} -- HTML template content', () => {
  it('HTML body contains Accept: application/json in fetch context (prevents content negotiation loop)', async () => {
    const res = await SELF.fetch(
      new Request(`https://worker.test/v1/verify/${TEST_ID}`, { headers: { Accept: 'text/html' } }),
    );
    const text = await res.text();
    expect(text).toContain("'Accept': 'application/json'");
  });
});

// ---------------------------------------------------------------------------
// Error paths stay JSON
// ---------------------------------------------------------------------------

describe('GET /v1/verify/{id} -- error paths', () => {
  it('says in a browser that a wrong, cut off or unknown link does not work', async () => {
    const wrong = [`/v1/verify/cap_${'f'.repeat(32)}`, `/v1/verify/crl_${'f'.repeat(32)}`, `/v1/verify/${TEST_ID.slice(0, -1)}`, `/v1/verify/${TEST_ID}).`, `/v1/verify/${TEST_ID}/x`, '/v1/verify/', '/v1/verify/%3Cimg%20src=x%3E'];
    for (const origin of ['https://worker.test', 'https://verify.webresourceledger.com']) {
      for (const path of wrong) {
        const page = await SELF.fetch(origin + path, { headers: { Accept: 'text/html' } });
        expect([path, page.status, page.headers.get('Content-Type'), page.headers.get('Cache-Control')]).toEqual([path, 404, 'text/html; charset=utf-8', 'private, no-store']);
        expect(page.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
        const text = await page.text();
        expect(text).toContain('<h1>This link does not work</h1>');
        expect(text).toContain('WRL has no finished record at this address. The address may be incomplete, the capture may still be running, or it may have been deleted. Ask the person who sent it to you.');
        expect(text).not.toContain('<img');
        const data = await SELF.fetch(origin + path);
        expect([path, data.status, data.headers.get('Content-Type')]).toEqual([path, 404, 'application/problem+json']);
      }
    }
  });

  it('unverified capture HTML response Cache-Control is not public long-cache', async () => {
    // Overwrite WACZ with garbage so verification fails -- verified: false -> no-store
    const { getCapture } = await import('../src/db.js');
    const record = await getCapture(env.DB, TEST_ID);
    await env.BUCKET.put(record.wacz.key, new Uint8Array(16).fill(0xab));

    const res = await SELF.fetch(
      new Request(`https://worker.test/v1/verify/${TEST_ID}`, { headers: { Accept: 'text/html' } }),
    );
    expect(res.status).toBe(200);
    const cc = res.headers.get('Cache-Control');
    expect(cc).not.toContain('public');
  });
});
