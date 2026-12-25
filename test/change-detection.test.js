// tva
// Sites, PR 2: change detection for every capture, not only scheduled ones,
// against the previous complete capture of the same URL in the account, with a
// text level: did the words on the page change? The text hash is what the site
// overview counts versions with.

import { env } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture, failCapture, getCapture } from '../src/db.js';
import { pageText, textHash, detectChange } from '../src/change-detection.js';
import { buildWebhookPayload } from '../src/webhook-dispatch.js';
import { cleanDb } from './fixtures.js';

const URL_A = 'https://example.com/pricing';
const id = (n) => 'cap_' + String(n).padStart(32, '0');

async function seed(n, html, { url = URL_A, tenant = 'default', at, headers = { status: 200, headers: { 'content-type': 'text/html' } } } = {}) {
  await createCapture(env.DB, id(n), url, '1.2.3.4', tenant);
  if (at) await env.DB.prepare('UPDATE captures SET created_at = ? WHERE id = ?').bind(at, id(n)).run();
  const prefix = `captures/${id(n)}`;
  await env.BUCKET.put(`${prefix}/rendered.html`, html);
  await env.BUCKET.put(`${prefix}/headers.json`, JSON.stringify(headers));
  await env.BUCKET.put(`${prefix}/screenshot.png`, new Uint8Array([1, 2, 3]));
  await completeCapture(env.DB, id(n), {
    screenshot: `${prefix}/screenshot.png`,
    html: `${prefix}/rendered.html`,
    headers: `${prefix}/headers.json`,
  });
}

async function row(n) {
  return env.DB.prepare('SELECT text_hash, text_changed, change_summary FROM captures WHERE id = ?').bind(id(n)).first();
}

beforeEach(async () => {
  await cleanDb(env.DB);
});

describe('pageText', () => {
  it('takes the text and leaves out scripts, styles, noscript, templates and comments', () => {
    const html = `<html><head><title>Prices</title><style>p{color:red}</style>
      <script>var t = Date.now();</script></head>
      <body><!-- build 4711 --><h1>Plans</h1><noscript>Enable JS</noscript>
      <template><p>hidden</p></template><p>Basic: <b>€10</b></p></body></html>`;
    expect(pageText(html)).toBe('Prices Plans Basic: €10');
  });

  it('decodes common entities and numeric references', () => {
    expect(pageText('<p>A&amp;B &lt;tag&gt; &quot;q&quot; &#39;s&#39; &#x20AC;5&nbsp;off</p>')).toBe('A&B <tag> "q" \'s\' €5 off');
  });

  it('collapses runs of whitespace and treats tags as word breaks', () => {
    expect(pageText('<p>one</p><p>two\n\n   three</p>')).toBe('one two three');
  });

  it('is empty for a page without text', () => {
    expect(pageText('<html><body><img src="a.png"></body></html>')).toBe('');
  });

  it('handles script and style tags in any case and with attributes', () => {
    expect(pageText('<SCRIPT type="module">x()</SCRIPT><Style media="print">a{}</Style>Hi')).toBe('Hi');
  });
});

describe('textHash', () => {
  it('is sha256: and 64 hex digits of the page text', async () => {
    const hash = await textHash('<p>Hello</p>');
    expect(hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(hash).toBe(await textHash('<div>  Hello </div><script>1</script>'));
    expect(hash).not.toBe(await textHash('<p>Hello!</p>'));
  });
});

describe('detectChange', () => {
  // Phase 0342: headers of a separate request before, of the page load now
  it('sees no change in headers that WRL recorded in another way', async () => {
    await seed(1, '<p>same</p>', { at: '2026-12-24T10:00:00.000Z', headers: { status: 525, headers: { server: 'cloudflare' } } });
    await seed(2, '<p>same</p>', { at: '2026-12-26T10:00:00.000Z', headers: { source: 'browser', url: URL_A, status: 200, headers: { server: 'Apache' } } });
    expect(await detectChange(env, id(2))).toMatchObject({ changed: false, headers: { changed: false, changes: 0, compared: false } });
  });

  it('a first capture gets its text hash and no change summary', async () => {
    await seed(1, '<p>Basic €10</p>');
    await detectChange(env, id(1));
    const r = await row(1);
    expect(r.text_hash).toMatch(/^sha256:/);
    expect(r.text_changed).toBeNull();
    expect(r.change_summary).toBeNull();
  });

  it('compares a capture made without a schedule with the previous one of the same URL', async () => {
    await seed(1, '<p>Basic €10</p>', { at: '2026-11-01T00:00:00.000Z' });
    await seed(2, '<p>Basic €12</p>', { at: '2026-11-02T00:00:00.000Z' });
    await detectChange(env, id(2));
    const r = await row(2);
    expect(r.text_changed).toBe(1);
    const summary = JSON.parse(r.change_summary);
    expect(summary.previousCaptureId).toBe(id(1));
    expect(summary.text).toEqual({ changed: true });
    expect(summary.html.changed).toBe(true);
    // the previous capture got its hash on the way
    expect((await row(1)).text_hash).toMatch(/^sha256:/);
  });

  it('says the text did not change when only scripts or markup differ', async () => {
    await seed(1, '<p>Basic €10</p><script>a=1</script>', { at: '2026-11-01T00:00:00.000Z' });
    await seed(2, '<div class="new"><p>Basic €10</p></div><script>a=2</script>', { at: '2026-11-02T00:00:00.000Z' });
    await detectChange(env, id(2));
    const r = await row(2);
    expect(r.text_changed).toBe(0);
    const summary = JSON.parse(r.change_summary);
    expect(summary.text).toEqual({ changed: false });
    expect(summary.html.changed).toBe(true);
  });

  it('skips failed captures and compares with the last complete one', async () => {
    await seed(1, '<p>v1</p>', { at: '2026-11-01T00:00:00.000Z' });
    await createCapture(env.DB, id(2), URL_A, '1.2.3.4', 'default');
    await env.DB.prepare("UPDATE captures SET created_at = '2026-11-02T00:00:00.000Z' WHERE id = ?").bind(id(2)).run();
    await failCapture(env.DB, id(2), 'timeout', false);
    await seed(3, '<p>v1</p>', { at: '2026-11-03T00:00:00.000Z' });
    await detectChange(env, id(3));
    expect(JSON.parse((await row(3)).change_summary).previousCaptureId).toBe(id(1));
  });

  it("doesn't compare with another account's capture or another URL", async () => {
    await seed(1, '<p>v1</p>', { tenant: 'other-tenant', at: '2026-11-01T00:00:00.000Z' });
    await seed(2, '<p>v1</p>', { url: 'https://example.com/terms', at: '2026-11-02T00:00:00.000Z' });
    await seed(3, '<p>v2</p>', { at: '2026-11-03T00:00:00.000Z' });
    await detectChange(env, id(3));
    const r = await row(3);
    expect(r.change_summary).toBeNull();
    expect(r.text_changed).toBeNull();
  });

  it('hashes the bytes of a file capture', async () => {
    await createCapture(env.DB, id(1), 'https://example.com/a.pdf', '1.2.3.4', 'default');
    await env.BUCKET.put(`captures/${id(1)}/resource`, new Uint8Array([37, 80, 68, 70]));
    await completeCapture(env.DB, id(1), { resource: `captures/${id(1)}/resource` });
    await detectChange(env, id(1));
    const digest = await crypto.subtle.digest('SHA-256', new Uint8Array([37, 80, 68, 70]));
    const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    expect((await row(1)).text_hash).toBe(`sha256:${hex}`);
  });

  it('puts textChanged into the capture.complete webhook payload', async () => {
    await seed(1, '<p>v1</p>', { at: '2026-11-01T00:00:00.000Z' });
    await seed(2, '<p>v2</p>', { at: '2026-11-02T00:00:00.000Z' });
    await detectChange(env, id(2));
    const payload = JSON.parse(buildWebhookPayload('capture.complete', await getCapture(env.DB, id(2)), env));
    expect(payload.data.changeDetection.summary.textChanged).toBe(true);
    expect(payload.data.changeDetection.previousCaptureId).toBe(id(1));
  });
});
