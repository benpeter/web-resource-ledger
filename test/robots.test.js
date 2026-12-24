// tva
// robots.txt for crawls (spec section 3.5, RFC 9309).
import { describe, it, expect } from 'vitest';
import { parseRobots, robotsAllows, fetchRobots, MAX_ROBOTS_BYTES } from '../src/robots.js';

const rules = (...lines) => parseRobots(lines.join('\n'));
const allows = (parsed, path) => robotsAllows(parsed, `https://example.com${path}`);

describe('parseRobots -- which group counts', () => {
  it('takes the group for WebResourceLedger instead of *', () => {
    const r = rules('User-agent: *', 'Disallow: /', '', 'User-agent: WebResourceLedger', 'Disallow: /private');
    expect(allows(r, '/a')).toBe(true);
    expect(allows(r, '/private/a')).toBe(false);
  });

  it('takes * when no group names WebResourceLedger', () => {
    const r = rules('User-agent: Googlebot', 'Disallow: /', '', 'User-agent: *', 'Disallow: /a');
    expect(allows(r, '/a')).toBe(false);
    expect(allows(r, '/b')).toBe(true);
  });

  it('matches the name in any case and with a version', () => {
    expect(allows(rules('user-agent: webresourceledger/1.0', 'disallow: /'), '/a')).toBe(false);
    expect(allows(rules('User-agent: WebResource', 'Disallow: /'), '/a')).toBe(true);
    expect(allows(rules('User-agent: WebResourceLedgerX', 'Disallow: /'), '/a')).toBe(true);
  });

  it('combines the groups that name it, and shares a group between names', () => {
    const r = rules('User-agent: WebResourceLedger', 'Disallow: /a', 'User-agent: *', 'Disallow: /x', 'User-agent: other', 'User-agent: WebResourceLedger', 'Disallow: /b');
    expect(allows(r, '/a')).toBe(false);
    expect(allows(r, '/b')).toBe(false);
    expect(allows(r, '/x')).toBe(true);
  });

  it('does not end a group at a line it does not know', () => {
    const r = rules('User-agent: WebResourceLedger', 'Crawl-delay: 5', 'User-agent: other', 'Request-rate: 1/10', 'Disallow: /a');
    expect(allows(r, '/a')).toBe(false);
    expect(r.crawlDelay).toBe(5);
  });

  it('reads comments, blank lines, odd spacing, CRLF and a byte order mark', () => {
    const r = parseRobots('\ufeffUser-Agent : *  # all\r\n\r\n# note\r\n  Disallow:/a # why\r\nDisallow:\r\n');
    expect(allows(r, '/a')).toBe(false);
    expect(allows(r, '/b')).toBe(true);
  });

  it('has no rules in an empty file or a web page', () => {
    expect(allows(rules(''), '/a')).toBe(true);
    expect(allows(rules('<!DOCTYPE html>', '<p>User-agent: *</p>', 'Disallow: /'), '/a')).toBe(true);
  });
});

describe('robotsAllows', () => {
  it('lets the longest rule win, and Allow win a tie', () => {
    const r = rules('User-agent: *', 'Disallow: /shop', 'Allow: /shop/open', 'Disallow: /shop/open/x', 'Allow: /tie', 'Disallow: /tie');
    expect(allows(r, '/shop/a')).toBe(false);
    expect(allows(r, '/shop/open')).toBe(true);
    expect(allows(r, '/shop/open/x')).toBe(false);
    expect(allows(r, '/tie')).toBe(true);
    expect(allows(r, '/')).toBe(true);
  });

  it('supports * and $', () => {
    const r = rules('User-agent: *', 'Disallow: /*.pdf$', 'Disallow: /*?sort=', 'Disallow: /a*b*c', 'Disallow: /exact$');
    expect(allows(r, '/x/y.pdf')).toBe(false);
    expect(allows(r, '/x/y.pdf?v=1')).toBe(true);
    expect(allows(r, '/list?sort=asc')).toBe(false);
    expect(allows(r, '/a1b2c3')).toBe(false);
    expect(allows(r, '/a1c2b')).toBe(true);
    expect(allows(r, '/exact')).toBe(false);
    expect(allows(r, '/exact/more')).toBe(true);
  });

  it('compares characters however they are written', () => {
    const r = rules('User-agent: *', 'Disallow: /caf\u00e9', 'Disallow: /%7Euser', 'Disallow: /a%2fb');
    expect(allows(r, '/caf%C3%A9')).toBe(false);
    expect(allows(r, '/~user')).toBe(false);
    expect(allows(r, '/a%2Fb')).toBe(false);
    expect(allows(r, '/a/b')).toBe(true);
  });

  it('answers in bounded time for patterns made to be slow, and then says no', () => {
    const slow = rules('User-agent: *', ...Array.from({ length: 20_000 }, (_, i) => `Disallow: /*a*b${i}`));
    const start = Date.now();
    for (let i = 0; i < 20; i++) expect(allows(slow, `/${'a'.repeat(1900)}${i}`)).toBe(false);
    expect(Date.now() - start).toBeLessThan(3000);
  });

  it('shares its steps between addresses when asked to, and says when they ran out', () => {
    const robots = rules('User-agent: *', 'Disallow: /a', 'Disallow: /*z');
    const shared = { steps: 60 };
    expect(robotsAllows(robots, 'https://example.com/a', shared)).toBe(false);
    expect(shared.steps).toBeLessThan(60);
    expect(robotsAllows(robots, `https://example.com/${'b'.repeat(200)}`, shared)).toBe(null);
    expect(shared.steps).toBe(0);
    expect(robotsAllows(robots, 'https://example.com/b')).toBe(true);
  });

  it('matches a pattern with many stars without trying every combination', () => {
    const stars = rules('User-agent: *', `Disallow: /${'*a'.repeat(900)}b`);
    expect(allows(stars, `/${'a'.repeat(1900)}`)).toBe(true);
    expect(allows(stars, `/${'a'.repeat(1900)}b`)).toBe(false);
  });

  it('is quick with a long but ordinary file', () => {
    const r = rules('User-agent: *', ...Array.from({ length: 5000 }, (_, i) => `Disallow: /*/section-${i}/*.html`));
    const start = Date.now();
    for (let i = 0; i < 200; i++) expect(allows(r, `/news/2026/12/an-ordinary-address-${i}`)).toBe(true);
    expect(Date.now() - start).toBeLessThan(3000);
  });
});

describe('parseRobots -- Crawl-delay and Sitemap', () => {
  it('reads Crawl-delay of its group, up to one hour', () => {
    expect(rules('User-agent: *', 'Crawl-delay: 30').crawlDelay).toBe(30);
    expect(rules('User-agent: *', 'Crawl-delay: 0.5').crawlDelay).toBe(0.5);
    expect(rules('User-agent: *', 'Crawl-delay: 99999').crawlDelay).toBe(3600);
    expect(rules('User-agent: *', 'Crawl-delay: soon').crawlDelay).toBeNull();
    expect(rules('User-agent: *', 'Crawl-delay: 0').crawlDelay).toBeNull();
    expect(rules('User-agent: other', 'Crawl-delay: 30', 'Disallow: /x', 'User-agent: *', 'Disallow: /y').crawlDelay).toBeNull();
  });

  it('reads Sitemap lines anywhere in the file', () => {
    const r = rules('Sitemap: https://example.com/a.xml', 'User-agent: other', 'Disallow: /', 'sitemap:https://example.com/b.xml', 'Sitemap: /relative.xml', 'Sitemap: ftp://example.com/c.xml', 'Sitemap: https://example.com/a.xml');
    expect(r.sitemaps).toEqual(['https://example.com/a.xml', 'https://example.com/b.xml']);
  });
});

// ---------------------------------------------------------------------------

const PUBLIC = { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] };

/** A fetch that answers from a table, and remembers what it was asked. */
function site(table) {
  const asked = [];
  const fetchImpl = async (url, init) => {
    asked.push({ url: String(url), init });
    const answer = table[url];
    if (!answer) return new Response('not found', { status: 404 });
    if (answer instanceof Error) throw answer;
    return typeof answer === 'function' ? answer() : answer;
  };
  return { asked, fetchImpl, resolvers: PUBLIC };
}
const text = (body, status = 200) => () => new Response(body, { status, headers: { 'content-type': 'text/plain' } });
const moved = (location) => () => new Response(null, { status: 301, headers: { location } });

describe('fetchRobots', () => {
  it('reads robots.txt of the origin, names WRL and does not follow redirects by itself', async () => {
    const s = site({ 'https://example.com/robots.txt': text('User-agent: *\nDisallow: /a') });
    const r = await fetchRobots('https://example.com', s);
    expect(r).toMatchObject({ ok: true, status: 200, text: 'User-agent: *\nDisallow: /a' });
    expect(r.sha256).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(s.asked[0].init.redirect).toBe('manual');
    expect(s.asked[0].init.headers['User-Agent']).toMatch(/^WebResourceLedger\//);
    expect(s.asked[0].init.signal).toBeInstanceOf(AbortSignal);
  });

  it('has no rules when the site answers 4xx', async () => {
    for (const status of [404, 401, 403, 410]) {
      const r = await fetchRobots('https://example.com', site({ 'https://example.com/robots.txt': text('User-agent: *\nDisallow: /', status) }));
      expect(r).toMatchObject({ ok: true, status, text: '' });
    }
  });

  it('gives no answer for 5xx, a network error and a host that does not resolve', async () => {
    expect(await fetchRobots('https://example.com', site({ 'https://example.com/robots.txt': text('x', 500) }))).toMatchObject({ ok: false, status: 500 });
    expect(await fetchRobots('https://example.com', site({ 'https://example.com/robots.txt': new Error('connection refused') }))).toMatchObject({ ok: false, status: null });
    const gone = { ...site({}), resolvers: { resolve4: async () => { throw new Error('ENOTFOUND'); }, resolve6: async () => { throw new Error('ENOTFOUND'); } } };
    expect(await fetchRobots('https://gone.example', gone)).toMatchObject({ ok: false, status: null });
    expect(gone.asked).toEqual([]);
  });

  it('follows up to five redirects', async () => {
    const table = { 'https://example.com/robots.txt': moved('https://www.example.com/robots.txt'), 'https://www.example.com/robots.txt': moved('/r/1') };
    for (let i = 1; i < 4; i++) table[`https://www.example.com/r/${i}`] = moved(`/r/${i + 1}`);
    table['https://www.example.com/r/4'] = text('User-agent: *\nDisallow: /a');
    const s = site(table);
    expect(await fetchRobots('https://example.com', s)).toMatchObject({ ok: true, status: 200, text: 'User-agent: *\nDisallow: /a' });
    expect(s.asked).toHaveLength(6);

    table['https://www.example.com/r/4'] = moved('/r/5');
    table['https://www.example.com/r/5'] = text('User-agent: *\nDisallow: /a');
    expect(await fetchRobots('https://example.com', site(table))).toMatchObject({ ok: true, status: 301, text: '' });
  });

  it('refuses a redirect to a private address without fetching it, and gives no answer', async () => {
    for (const target of ['http://127.0.0.1/robots.txt', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]/', 'file:///etc/passwd', 'http://10.0.0.1:8080/x']) {
      const s = site({ 'https://example.com/robots.txt': moved(target), [target]: text('User-agent: *\nAllow: /') });
      expect(await fetchRobots('https://example.com', s), target).toMatchObject({ ok: false, status: null });
      expect(s.asked.map((a) => a.url)).toEqual(['https://example.com/robots.txt']);
    }
  });

  it('refuses a redirect to a name that resolves to a private address', async () => {
    const s = site({ 'https://example.com/robots.txt': moved('https://intranet.example/robots.txt'), 'https://intranet.example/robots.txt': text('') });
    s.resolvers = { resolve4: async (h) => (h === 'intranet.example' ? ['192.168.1.5'] : ['93.184.216.34']), resolve6: async () => [] };
    expect(await fetchRobots('https://example.com', s)).toMatchObject({ ok: false, status: null });
    expect(s.asked).toHaveLength(1);
  });

  it('reads 500 KB at most and drops the line that was cut', async () => {
    const line = 'Disallow: /xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\n';
    let sent = 0;
    const endless = () => new Response(new ReadableStream({
      pull(c) {
        sent += 1;
        c.enqueue(new TextEncoder().encode(sent === 1 ? `User-agent: *\n${line}` : line.repeat(1000)));
      },
    }), { status: 200 });
    const r = await fetchRobots('https://example.com', site({ 'https://example.com/robots.txt': endless }));
    expect(MAX_ROBOTS_BYTES).toBe(500 * 1024);
    expect(r.ok).toBe(true);
    expect(r.text.length).toBeLessThanOrEqual(MAX_ROBOTS_BYTES);
    expect(r.text.endsWith('x')).toBe(true);
    expect(r.text.split('\n').at(-1)).toBe(line.trim());
    expect(sent).toBeLessThan(40);
  });

  it('gives no answer when the body breaks off', async () => {
    const broken = () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('User-agent: *\n')); c.error(new Error('reset')); } }), { status: 200 });
    expect(await fetchRobots('https://example.com', site({ 'https://example.com/robots.txt': broken }))).toMatchObject({ ok: false, status: 200 });
  });
});
