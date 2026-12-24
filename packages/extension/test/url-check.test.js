// tva
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkUrl } from '../extension/lib/url-check.js';
import { isPrivateIP } from '../../../src/url-validation.js';

const refused = (url) => checkUrl(url).reason;

test('a public page can be captured and has nothing to ask about', () => {
  assert.deepEqual(checkUrl('https://example.com/a?page=2#top'), { ok: true, url: 'https://example.com/a?page=2#top', suspect: null });
  assert.equal(checkUrl('http://93.184.216.34/').ok, true);
  assert.equal(checkUrl('https://[2606:4700::1111]/').ok, true);
});

test('pages of the browser itself are refused', () => {
  for (const url of ['chrome://settings/', 'chrome-extension://abc/p.html', 'about:blank', 'edge://version', 'devtools://x/', 'view-source:https://example.com/', 'data:text/html,hi', 'blob:https://example.com/1', 'javascript:alert(1)']) {
    assert.equal(refused(url), 'urlBrowserPage', url);
  }
});

test('files, broken addresses and missing ones are refused', () => {
  assert.equal(refused('file:///Users/me/report.pdf'), 'urlFile');
  assert.equal(refused('not a url'), 'urlInvalid');
  assert.equal(refused(''), 'urlInvalid');
  assert.equal(refused(undefined), 'urlInvalid');
});

test('names that only exist in a local network are refused', () => {
  for (const url of ['http://localhost:3000/', 'http://app.localhost/', 'http://nas.local/', 'http://intranet/', 'https://wiki.internal/', 'http://router.home.arpa/', 'http://printer.lan/', 'http://localhost./']) {
    assert.equal(refused(url), 'urlLocal', url);
  }
});

test('private and reserved IP addresses are refused exactly where the API refuses them', () => {
  const addresses = [
    '0.0.0.0', '10.1.2.3', '100.64.0.1', '100.127.255.255', '100.128.0.1', '127.0.0.1', '169.254.169.254',
    '172.16.0.1', '172.31.255.255', '172.32.0.1', '192.0.0.1', '192.0.2.5', '192.168.178.1', '198.18.0.1',
    '198.19.255.255', '198.20.0.1', '198.51.100.7', '203.0.113.9', '240.0.0.1', '255.255.255.255', '8.8.8.8', '1.1.1.1',
    '::1', '::', '::ffff:127.0.0.1', '::ffff:8.8.8.8', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'febf::1', 'ff02::1',
    '2001:db8::1', '100::1', '2606:4700::1111', '2a00:1450:4001:82a::200e',
  ];
  for (const address of addresses) {
    const url = `http://${address.includes(':') ? `[${address}]` : address}/`;
    assert.equal(refused(url) === 'urlPrivate', isPrivateIP(address), address);
  }
  assert.equal(refused('http://0x7f000001/'), 'urlPrivate');
  assert.equal(refused('http://2130706433/'), 'urlPrivate');
});

test('what the API refuses in an address is refused before sending', () => {
  assert.equal(refused('https://user:secret@example.com/'), 'urlCredentials');
  assert.equal(refused('https://example.com/a%252Fb'), 'urlEncoding');
  assert.equal(refused(`https://example.com/${'a'.repeat(2048)}`), 'urlTooLong');
});

test('an address that carries a token or key is asked about, and the part is named', () => {
  const cases = {
    'https://example.com/?token=abc': 'token',
    'https://example.com/?a=1&Access_Token=abc': 'Access_Token',
    'https://example.com/cb#access_token=abc&expires=1': 'access_token',
    'https://example.com/#/inbox?session_id=9': 'session_id',
    'https://example.com/?PHPSESSID=77aa': 'PHPSESSID',
    'https://bucket.s3.amazonaws.com/f.pdf?X-Amz-Signature=ff&X-Amz-Expires=3600': 'X-Amz-Signature',
    'https://acc.blob.core.windows.net/c/f?sv=2024&sig=abc': 'sig',
    'https://www.dropbox.com/scl/fi/x/file.pdf?rlkey=abc&dl=0': 'rlkey',
    'https://docs.google.com/document/d/1/edit?resourcekey=0-abc': 'resourcekey',
    'https://zoom.us/rec/share/x?pwd=abc': 'pwd',
    'https://example.com/login?code=4/abc&state=xyz': 'code',
    'https://example.com/a;jsessionid=1A2B?x=1': 'jsessionid',
    'https://example.com/?t=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.dBjftJeZ4CVP': 't',
    'https://example.com/reset-password/9f8e7d6c5b4a39281706f5e4d3c2b1a0': 'reset-password',
    'https://example.com/invite/Zk3v9QpL2mX8sT4bR7wY1cN6': 'invite',
  };
  for (const [url, part] of Object.entries(cases)) {
    const result = checkUrl(url);
    assert.equal(result.ok, true, url);
    assert.equal(result.suspect, part, url);
  }
});

test('ordinary parameters, tracking ids and articles about tokens are not asked about', () => {
  for (const url of [
    'https://example.com/?utm_source=x&fbclid=IwAR2F4dV9kq8hT3xY7zLm1nPq5rS6tU8vWxYz0123456789&gclid=Cj0KCQiA',
    'https://example.com/?code=DE',
    'https://example.com/?key=',
    'https://example.com/blog/how-to-reset-a-session-token',
    'https://example.com/invite/friends',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf',
    'https://example.com/9f8e7d6c5b4a39281706f5e4d3c2b1a0',
    'https://github.com/a/b/commit/9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c',
  ]) assert.equal(checkUrl(url).suspect, null, url);
});
