// tva
// Phase 0336: is this text in the captured page? On the public page, as JSON,
// for a model, and from the note of a case.
import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { fetchMock } from './fetch-mock.js';
import { seedApiKey, cleanDb } from './fixtures.js';
import { createCapture } from '../src/db.js';
import { performCapture } from '../src/capture.js';
import { handleMcp } from '../src/mcp.js';
import { findQuote, quoteInNote } from '../src/quote.js';

const KEY = 'wrl_live_' + 'q'.repeat(43);
const OTHER_KEY = 'wrl_live_' + 'o'.repeat(43);
const TENANT = 'quote-check';
const ID = 'cap_' + '51'.repeat(16);
const HTML = '<html><head><title>AI Act</title></head><body><h1>Article 50</h1><p>Providers shall ensure that <a href="/x">AI systems</a>, including those &#8220;general-purpose&#8221; ones,\n are designed &amp; marked. Fines reach €35 000 000.</p></body></html>';

describe('findQuote', () => {
  const text = 'Rates Rates The “starter” plan costs €24.50 a month , billed yearly. It is illegal to resell.';
  it('finds the words and gives them as the page has them, with some around them', () => {
    expect(findQuote(text, 'plan costs')).toEqual({ before: 'Rates Rates The “starter” ', match: 'plan costs', after: ' €24.50 a month , billed yearly. It is illegal to resell.' });
  });
  it('ignores white space, line breaks, invisible characters and quotation marks', () => {
    for (const quote of ['"The \'starter\' plan\n costs"', '  «The starter\u00a0plan costs»', 'a month, billed', 'The star\u00adter plan', 'costs€24.50']) {
      expect(findQuote(text, quote), quote).not.toBeNull();
    }
  });
  it('does not find other words, other letters, or a part of a word', () => {
    for (const quote of ['the starter', 'plan cost', 'legal to resell', 'costs €24.5', 'costs €25']) expect(findQuote(text, quote), quote).toBeNull();
  });
  it('finds a later place when the first is inside a word', () => {
    expect(findQuote('They are illegal here but legal there', 'legal').before).toBe('They are illegal here but ');
  });
  it('finds a part of a sentence in a script without spaces', () => {
    expect(findQuote('提供者应确保人工智能系统的设计', '人工智能')).toMatchObject({ match: '人工智能' });
  });
  it('cuts the words around it, between words', () => {
    const { before, match, after } = findQuote(`${'lorem '.repeat(100)}needle${' ipsum'.repeat(100)}`, 'needle');
    expect(match).toBe('needle');
    expect(before).toMatch(/^… lorem (lorem )+$/);
    expect(before.length).toBeLessThan(180);
    expect(after).toMatch(/^( ipsum)+ …$/);
  });
  it('is fast on a long page', () => {
    const long = 'a b '.repeat(1_000_000);
    const start = Date.now();
    expect(findQuote(long, 'a b '.repeat(200) + 'c')).toBeNull();
    expect(Date.now() - start).toBeLessThan(3000);
  });
});

describe('quoteInNote', () => {
  it('takes the first longer passage in quotation marks', () => {
    expect(quoteInNote('He says "It works" but "we guarantee delivery in a day".')).toBe('we guarantee delivery in a day');
    expect(quoteInNote('Zitat: „Lieferung in einem Tag garantiert“, dann weg')).toBe('Lieferung in einem Tag garantiert');
    expect(quoteInNote('« Livraison garantie en un jour »')).toBe('Livraison garantie en un jour');
    expect(quoteInNote('No quote here, 5" wide and 6" high')).toBeNull();
    expect(quoteInNote('')).toBeNull();
  });
});

const get = (query, headers = { Accept: 'application/json' }, path = `/v1/verify/${ID}`) =>
  SELF.fetch(`https://verify.webresourceledger.com${path}${query === null ? '' : `?quote=${encodeURIComponent(query)}`}`, { headers: { 'CF-Connecting-IP': '10.3.3.6', ...headers } });
const page = async (query) => (await get(query, { Accept: 'text/html' })).text();

async function call(name, args, key = KEY) {
  const ctx = createExecutionContext();
  const res = await handleMcp(new Request('https://api.test/mcp', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  }), env, ctx);
  await waitOnExecutionContext(ctx);
  const { result } = await res.json();
  return { error: result.isError === true, text: result.content[0].text, data: result.structuredContent };
}

describe('with a captured page', () => {
  beforeEach(async () => {
    await cleanDb(env.DB);
    await seedApiKey(env.DB, KEY, { tenantId: TENANT, scopes: ['capture', 'read'] });
    await seedApiKey(env.DB, OTHER_KEY, { tenantId: 'someone-else', scopes: ['capture', 'read'] });
    fetchMock.activate();
    fetchMock.disableNetConnect();
    fetchMock.get('https://example.com').intercept({ path: '/', method: 'GET' }).reply(200, 'ok', { headers: { 'content-type': 'text/html' } });
    await createCapture(env.DB, ID, 'https://example.com/', '1.2.3.4', TENANT);
    await performCapture(env, 'https://example.com/', '1.2.3.4', ID, TENANT, undefined, async () => ({ screenshot: new Uint8Array([1]), html: HTML, partial: false, render: { httpStatus: 200 }, consent: null }));
  });
  afterEach(() => fetchMock.deactivate());

  it('JSON says that the quote is there, and where', async () => {
    const res = await get('ensure that AI systems, including those "general-purpose" ones, are');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = await res.json();
    expect(body.verified).toBe(true);
    expect(body.quote).toEqual({
      text: 'ensure that AI systems, including those "general-purpose" ones, are',
      found: true,
      before: expect.stringMatching(/Providers shall $/),
      match: 'ensure that AI systems , including those “general-purpose” ones, are',
      after: expect.stringMatching(/^ designed & marked/),
    });
  });

  it('JSON says that the quote is not there', async () => {
    expect((await (await get('ensure that no AI systems')).json()).quote).toEqual({ text: 'ensure that no AI systems', found: false });
  });

  it('has no quote and the same caching when nobody asks', async () => {
    const res = await get(null);
    expect(res.headers.get('Cache-Control')).toContain('max-age=86400');
    expect(await res.json()).not.toHaveProperty('quote');
  });

  it('the page says it without a script, and how it compares', async () => {
    const html = (await page('systems, including those')).split('<script>')[0];
    expect(html).toContain('This text is in the captured page.');
    expect(html).toContain('<mark>systems , including those</mark>');
    expect(html).toContain('Providers shall ensure that AI ');
    expect(html).toMatch(/without regard to white space, line breaks and quotation marks/);
    const missing = (await page('systems, excluding those')).split('<script>')[0];
    expect(missing).toContain('This text was not found in the captured page.');
    expect(missing).toContain('systems, excluding those');
    expect(missing).not.toContain('This text is in the captured page');
  });

  it('escapes the quote and the words of the page', async () => {
    const evil = '"><script>alert(1)</script><img src=x onerror=alert(2)>';
    const html = await page(evil);
    expect(html).not.toContain('<script>alert(1)');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(await page('designed & marked')).toContain('<mark>designed &amp; marked</mark>');
  });

  it('has a form for a quote that works without a script, and lets the page send only to itself', async () => {
    const res = await get(null, { Accept: 'text/html' });
    expect(res.headers.get('Content-Security-Policy')).toContain("form-action 'self'");
    const html = await res.text();
    expect(html).toMatch(/<form method="get" action="\/v1\/verify\/cap_[a-f0-9]{32}">/);
    expect(html).toMatch(/<label for="quote-field">/);
    expect(html).toMatch(/<textarea id="quote-field" name="quote" maxlength="1000"[^>]*required/);
  });

  it('refuses a quote that is too long, and treats an empty one as none', async () => {
    const res = await get('x'.repeat(1001));
    expect(res.status).toBe(400);
    expect((await res.json()).detail).toContain('1,000 characters');
    expect(await (await get('  ')).json()).not.toHaveProperty('quote');
    expect((await get('" "')).status).toBe(400);
  });

  it('shows no words of a capture that is withheld', async () => {
    await env.DB.prepare('UPDATE captures SET quarantined = 1, quarantined_at = ? WHERE id = ?').bind(new Date().toISOString(), ID).run();
    const res = await get('Providers shall');
    expect(res.status).toBe(451);
    expect(await res.text()).not.toContain('Providers');
  });

  it('says that a file has no text to compare', async () => {
    await env.DB.prepare('UPDATE captures SET artifacts = ? WHERE id = ?').bind(JSON.stringify({ resource: 'captures/x/resource' }), ID).run();
    expect((await (await get('Providers shall')).json()).quote).toEqual({ text: 'Providers shall', found: null });
    expect(await page('Providers shall')).toContain('This capture is a file, so there is no page text to compare.');
  });

  it('check_quote answers a model with the place and a link to cite', async () => {
    const quote = 'Providers shall ensure that AI systems';
    const { error, text, data } = await call('check_quote', { capture_id: ID, quote });
    expect(error).toBe(false);
    const link = `https://api.test/v1/verify/${ID}?quote=${encodeURIComponent(quote)}`;
    expect(data).toEqual({ id: ID, url: 'https://example.com/', quote, found: true, before: expect.any(String), match: quote, after: expect.any(String), citeUrl: link });
    expect(text).toMatch(/^Found\./);
    expect(text).toContain(link);
    const missing = await call('check_quote', { capture_id: ID, quote: 'Providers may' });
    expect(missing.error).toBe(false);
    expect(missing.data).toEqual({ id: ID, url: 'https://example.com/', quote: 'Providers may', found: false });
    expect(missing.text).toMatch(/^Not found\./);
  });

  it('check_quote knows only captures of the account', async () => {
    const { error, text } = await call('check_quote', { capture_id: ID, quote: 'Providers shall' }, OTHER_KEY);
    expect(error).toBe(true);
    expect(text).toBe(`Capture not found: ${ID}`);
  });

  it('a note with a quote links the page with that quote, for the owner and in the shared case', async () => {
    const api = async (method, path, body) => (await SELF.fetch(`https://api.test${path}`, { method, headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
    const { id } = await api('POST', '/v1/cases', { name: 'AI Act' });
    await api('POST', `/v1/cases/${id}/captures`, { captureIds: [ID], note: 'They say "Providers shall ensure that AI systems" here.' });
    const query = `?quote=${encodeURIComponent('Providers shall ensure that AI systems')}`;
    expect((await api('GET', `/v1/cases/${id}`)).captures[0].quoteUrl).toBe(`https://api.test/v1/verify/${ID}${query}`);
    const share = await api('PUT', `/v1/cases/${id}/share`, { notes: true });
    const open = async () => (await SELF.fetch(share.url, { headers: { Accept: 'text/html' } })).text();
    expect(await open()).toContain(`/v1/verify/${ID}${query}">Check the quote in the note`);
    await api('PUT', `/v1/cases/${id}/share`, { notes: false });
    expect(await open()).not.toContain('quote=');
    const patched = await api('PATCH', `/v1/cases/${id}/captures/${ID}`, { note: 'No quote.' });
    expect(patched).not.toHaveProperty('quoteUrl');
    // A file has no text to compare a quote with
    await env.DB.prepare("UPDATE captures SET artifacts = json_set(artifacts, '$.resource', 'x.pdf') WHERE id = ?").bind(ID).run();
    expect(await api('PATCH', `/v1/cases/${id}/captures/${ID}`, { note: 'They say "Providers shall ensure" here.' })).not.toHaveProperty('quoteUrl');
  });
});
