/**
 * global-setup.js -- Vitest globalSetup for integration tests
 *
 * Runs in Node.js (not the Workers runtime). Starts a local HTTP server
 * that serves fixture HTML pages from test/integration/fixtures/.
 * The server port is published via provide() so tests can inject it.
 *
 * Integration tests point the real defaultRenderer at 127.0.0.1 to avoid
 * hitting the public internet, while still exercising the full capture
 * pipeline (browser, WACZ bundling, KV/R2 writes).
 */

import { createServer } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { X509Certificate } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = join(__dirname, 'fixtures');

/** A key and a certificate of its own for the https test server, made anew for each run. */
function testCertificate() {
  const dir = mkdtempSync(join(tmpdir(), 'wrl-tls-'));
  try {
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem'),
      '-subj', '/O=WRL Test, Inc./CN=wrl-test.example', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost',
    ], { stdio: 'pipe' });
    return { key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) };
  } finally {
    rmSync(dir, { recursive: true });
  }
}

export async function setup({ provide }) {
  let price = '$49';
  const hits = []; // requests to /hit/..., in order
  let edition = 1; // of the site under /weekly/
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');

    // A page with a price that ?set= changes, and a clock that differs on each request
    if (url.pathname === '/price.html') {
      price = url.searchParams.get('set') ?? price;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!DOCTYPE html><html><head><title>Prices</title></head><body><p>Team plan ${price} per month</p><p class="clock">${process.hrtime.bigint()}</p></body></html>`);
      return;
    }

    // Text files whose address doesn't end like one, in bytes a browser would
    // change when it reads them as text (phase 0342)
    if (url.pathname === '/latin1-text' || url.pathname === '/bom-json') {
      hits.push(url.pathname.slice(1));
      const json = url.pathname === '/bom-json';
      res.writeHead(200, { 'Content-Type': json ? 'application/json' : 'text/plain; charset=iso-8859-1' });
      res.end(json ? Buffer.from('\uFEFF{"price":"5 €"}', 'utf8') : Buffer.from('Gebühr\r\n', 'latin1'));
      return;
    }

    if (url.pathname === '/ping') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('pong');
      return;
    }

    // A page whose server answers only a browser; any other request gets what
    // Cloudflare answers when it can't reach a site (phase 0342)
    if (url.pathname === '/court.html') {
      hits.push('court.html');
      if (!/Mozilla/.test(req.headers['user-agent'] ?? '')) {
        res.writeHead(525, { Server: 'cloudflare' });
        res.end('error code: 525');
        return;
      }
      res.writeHead(404, [
        'Server', 'Apache', 'Content-Type', 'text/html; charset=utf-8',
        'Set-Cookie', 'id=secret1; Path=/', 'Set-Cookie', 'b=secret2; HttpOnly', 'X-Part', 'one', 'X-Part', 'two',
      ]);
      res.end('<!DOCTYPE html><html><head><title>Court</title></head><body><h1>This page does not exist</h1><script>document.title = "Court, script ran"</script></body></html>');
      return;
    }

    // A file that only a browser gets, as on a site with a bot check (phase 0309)
    if (url.pathname === '/browser-only-file') {
      if (!/Mozilla/.test(req.headers['user-agent'] ?? '')) {
        res.writeHead(403, { 'Content-Type': 'text/html' });
        res.end('blocked');
        return;
      }
      const file = Buffer.alloc(Number(url.searchParams.get('mb')) * 1024 * 1024, 'WRL-');
      file.write(url.searchParams.get('type') === 'image/png' ? '\x89PNG\r\n\x1a\n' : '%PDF-1.7\n', 'latin1');
      file.write('end', file.length - 3);
      res.writeHead(200, { 'Content-Type': url.searchParams.get('type'), 'Content-Length': file.length });
      res.end(file);
      return;
    }

    // Says which of the /hit/ addresses were asked for, to show that something loads nothing
    if (url.pathname.startsWith('/hit/')) {
      hits.push(url.pathname.slice('/hit/'.length));
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('hit');
      return;
    }
    if (url.pathname === '/hits') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(hits));
      return;
    }

    // 1x1 transparent PNG for lazy-image tests
    if (url.pathname === '/lazy-pixel.png') {
      const pixel = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64',
      );
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': pixel.length });
      res.end(pixel);
      return;
    }

    // A page with ?n= images, for either side of the 2000-request cap (backlog #98)
    if (url.pathname === '/many-resources.html') {
      const count = Number(url.searchParams.get('n'));
      const imgs = Array.from({ length: count }, (_, i) => `<img src="/lazy-pixel.png?n=${i}" width="1" height="1" alt="">`).join('\n');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!DOCTYPE html><html><head><title>Many Resources Test</title></head><body><h1 id="many-resources-marker">Many resources</h1>\n${imgs}\n</body></html>`);
      return;
    }

    // A page that loads 60 MB and finishes loading (backlog #99)
    if (url.pathname === '/huge-loaded.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!DOCTYPE html><html><head><title>Huge Loaded Test</title><script src="/huge.js"></script></head><body><h1 id="huge-loaded-marker">Huge but loaded</h1></body></html>');
      return;
    }
    if (url.pathname === '/huge-blank.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!DOCTYPE html><html><head><title></title><script src="/huge.js"></script></head><body></body></html>');
      return;
    }
    // A small page whose script writes 16 million characters into the
    // document, hidden so the browser doesn't lay them out: the rendered HTML
    // is too large to hold in the Worker (backlog #99)
    if (url.pathname === '/huge-html.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!DOCTYPE html><html><head><title>Huge HTML Test</title></head><body><h1>Huge HTML</h1><div id="filler" hidden></div><script>document.getElementById("filler").textContent = "x".repeat(16000000);</script></body></html>');
      return;
    }
    if (url.pathname === '/huge.js') {
      const body = Buffer.alloc(60 * 1024 * 1024, ' ');
      res.writeHead(200, { 'Content-Type': 'text/javascript', 'Content-Length': body.length });
      res.end(body);
      return;
    }

    // Pages whose load event comes after the 20 s navigation timeout: a script
    // that answers after 22 s holds it back. One has content, one is blank.
    if (url.pathname === '/slow-load.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!DOCTYPE html><html><head><title>Slow Load Test</title></head><body><h1 id="slow-load-marker">Slow load</h1><div style="height:3000px"></div><img loading="lazy" src="/lazy-pixel.png?slow=1" width="1" height="1" alt=""><script async src="/slow.js"></script></body></html>');
      return;
    }
    if (url.pathname === '/slow-blank.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!DOCTYPE html><html><head><title></title></head><body><script async src="/slow.js"></script></body></html>');
      return;
    }
    if (url.pathname === '/slow.js') {
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'text/javascript' });
        res.end('// slow');
      }, 22000);
      return;
    }

    // Content of /consent-reload.html, which asks for it on every load
    // Stands in for the log endpoint. In production a log call is a request
    // that takes a while; this one takes 1.5 seconds for the event WRL logs
    // between the wait after a declined banner and the second screenshot, and
    // with ?each=N it takes N ms for every other event.
    if (url.pathname === '/log-sink') {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end('{}');
        }, body.includes('render.default.post_consent') ? 1500 : Number(url.searchParams.get('each') ?? 0));
      });
      return;
    }
    if (url.pathname === '/slow-fragment') {
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<p id="fragment-marker">Content that came with the request</p>');
      }, 2000);
      return;
    }

    // An error page with content, and an error answer with an empty page (backlog #101)
    if (url.pathname === '/gone.html') {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!DOCTYPE html><html><head><title>Not found</title></head><body><h1 id="gone-marker">This page is gone</h1></body></html>');
      return;
    }
    if (url.pathname === '/blocked-blank.html') {
      res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!DOCTYPE html><html><head><title></title></head><body></body></html>');
      return;
    }

    // A small site to crawl (phase 0292), under a host name of its own: see crawl.test.js
    const site = `http://crawl.localhost:${req.socket.localPort}/site`;
    const crawlSite = {
      '/robots.txt': ['text/plain', `User-agent: *\nDisallow: /site/private/\nSitemap: ${site}/sitemap.xml\n`],
      '/site/sitemap.xml': ['application/xml', `<urlset><url><loc>${site}/about</loc></url><url><loc>${site}/from-sitemap</loc></url></urlset>`],
      '/site/': ['text/html', `<a href="about">About</a> <a href="old">Moved</a> <a href="missing">Missing</a> <a href="private/a">Private</a>
        <a href="logo.png">Logo</a> <a href="https://elsewhere.example/">Elsewhere</a> <a href="export.csv">CSV</a> <p id="menu"></p>
        <script>document.getElementById('menu').innerHTML = '<a href="from-script?a=1&amp;b=2">Menu</a>';</script>`],
      '/site/about': ['text/html', '<a href="./">Start</a> <a href="about#team">Team</a>'],
      '/site/new/': ['text/html', '<a href="child">Child</a>'],
      '/site/new/child': ['text/html', '<a href="/site/">Start</a>'],
      '/site/export.csv': ['text/csv', 'name,phone\r\nReception,100\r\n'],
      '/site/from-script': ['text/html', '<a href="about">About</a>'],
      '/site/from-sitemap': ['text/html', '<a href="about">About</a>'],
    };
    if (crawlSite[url.pathname]) {
      const [type, content] = crawlSite[url.pathname];
      res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8` });
      res.end(type === 'text/html' ? `<!DOCTYPE html><html><head><title>Site</title></head><body><h1>${url.pathname}</h1>${content}</body></html>` : content);
      return;
    }
    // A site that a schedule crawls twice (phase 0312). ?edition=2 on any address
    // publishes the second edition: a page has other text, one is new, one answers
    // 404 and one has no link any more
    if (url.pathname.startsWith('/weekly/')) {
      edition = Number(url.searchParams.get('edition') ?? edition);
      const pages = {
        '/weekly/': '<ul><li><a href="news">News</a><li><a href="staff">Staff</a><li><a href="old">Old</a></ul>',
        '/weekly/news': edition === 1 ? 'The harbour opens in May. <a href="lost">Tickets</a>' : 'The harbour opened yesterday. <a href="launch">Photos</a>',
        '/weekly/staff': 'Reception 100',
        ...(edition === 1 ? { '/weekly/old': 'An old page', '/weekly/lost': 'Tickets' } : { '/weekly/lost': 'Tickets', '/weekly/launch': 'Photos' }),
      };
      const content = pages[url.pathname];
      res.writeHead(content ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!DOCTYPE html><html><head><title>Weekly</title></head><body><h1>Harbour</h1><p>${content ?? 'Page not found'}</p></body></html>`);
      return;
    }
    // An error answer with nothing in it, as x.com gives WRL's browser (phase 0306)
    if (url.pathname === '/refused.html') {
      res.writeHead(Number(url.searchParams.get('status') ?? 403), { 'Content-Length': 0 });
      res.end();
      return;
    }
    // Cloudflare's block page, and its page for an origin that doesn't answer:
    // the same markup, only the titles differ
    if (url.pathname === '/cloudflare-blocked.html' || url.pathname === '/cloudflare-522.html') {
      const blocked = url.pathname === '/cloudflare-blocked.html';
      res.writeHead(blocked ? 403 : 522, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!DOCTYPE html><html><head><title>${blocked ? 'Attention Required! | Cloudflare' : 'example.com | 522: Connection timed out'}</title></head>
<body><div id="cf-wrapper"><div id="cf-error-details" class="cf-error-details-wrapper">
<h1 id="cf-marker">${blocked ? 'Sorry, you have been blocked' : 'Connection timed out'}</h1><p>Cloudflare Ray ID: 0123456789abcdef</p></div></div></body></html>`);
      return;
    }
    // What the browser says about itself
    if (url.pathname === '/request-echo.html') {
      const shown = (name) => String(req.headers[name] ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!DOCTYPE html><html><head><title>Echo</title></head><body>
<p id="ua">${shown('user-agent')}</p><p id="hints">${shown('sec-ch-ua')}</p><p id="platform">${shown('sec-ch-ua-platform')}</p></body></html>`);
      return;
    }

    // Redirects, to see where a capture ended up (phase 0291): on this host, to
    // another host name of this server, and to a file
    const redirects = {
      '/moved': '/fast.html?from=moved',
      '/moved-to-court': '/court.html',
      '/moved-to-other-host': `http://localhost:${req.socket.localPort}/fast.html`,
      '/moved-to-file': '/ping',
      '/site/old': '/site/new/',
    };
    if (redirects[url.pathname]) {
      res.writeHead(301, { Location: redirects[url.pathname], 'Content-Type': 'text/html; charset=utf-8' });
      res.end();
      return;
    }

    const fixtureMap = {
      '/fast.html': 'fast.html',
      '/never-settle.html': 'never-settle.html',
      '/cookie-banner.html': 'cookie-banner.html',
      '/consent-reload.html': 'consent-reload.html',
      '/consent-cookiehub.html': 'consent-cookiehub.html',
      '/consent-closes-late.html': 'consent-closes-late.html',
      '/consent-wall.html': 'consent-wall.html',
      '/consent-wall-settings.html': 'consent-wall-settings.html',
      '/consent-wall-dialog.html': 'consent-wall-dialog.html',
      '/with-iframe.html': 'with-iframe.html',
      '/error-page.html': 'error-page.html',
      '/lazy-images.html': 'lazy-images.html',
      '/lazy-placeholders.html': 'lazy-placeholders.html',
      '/overlay-paywall.html': 'overlay-paywall.html',
      '/login-wall.html': 'login-wall.html',
      '/drawn-in-view.html': 'drawn-in-view.html',
      '/scrolls-in-box.html': 'scrolls-in-box.html',
      '/long-page.html': 'long-page.html',
      '/popup-escape.html': 'popup-escape.html',
      '/hangs-after-agree.html': 'hangs-after-agree.html',
      '/refetches.html': 'refetches.html',
      '/script-to-other-host.html': 'script-to-other-host.html',
      '/script-to-same-host.html': 'script-to-same-host.html',
    };

    const filename = fixtureMap[url.pathname];
    if (!filename) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }

    try {
      const content = readFileSync(join(FIXTURES_DIR, filename), 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(content);
    } catch {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Internal server error');
    }
  });

  await new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', (err) => {
      if (err) reject(err);
      else resolve();
    });
  });

  const { port } = server.address();
  provide('testServerPort', port);

  const tls = testCertificate();
  const tlsServer = createTlsServer(tls, (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<!DOCTYPE html><title>TLS</title><h1>TLS</h1>');
  });
  await new Promise((resolve) => { tlsServer.listen(0, '127.0.0.1', resolve); });
  provide('testTlsPort', tlsServer.address().port);
  provide('testTlsFingerprint', `sha256:${new X509Certificate(tls.cert).fingerprint256.replaceAll(':', '').toLowerCase()}`);

  return () => {
    tlsServer.close();
    return new Promise((resolve, reject) => {
      server.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  };
}
