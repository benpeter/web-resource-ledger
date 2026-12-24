// tva
// A stand-in for the WRL API and for the web, on local ports. Chromium maps the
// real host names to them, so the extension runs exactly as it ships.
import https from 'node:https';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const KEY_HASH = 'b'.repeat(64);
const COOKIE = '__Host-wrl_session=ada.0';

function certificate(host) {
  const dir = mkdtempSync(join(tmpdir(), 'wrl-stub-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', `/CN=${host}`,
    '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' });
  return { key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) };
}

const listen = (server) => new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve(server.address().port)); });

export async function startStub() {
  const stub = { requests: [], keys: new Set(), captures: new Map(), batches: [], doneAfter: 0, limit: 10, window: 60_000, used: 37, blocked: 'bot-check', titles: {}, busy: false };
  let windowStart = 0;
  let counted = 0;

  function answer(request, body) {
    const { pathname } = new URL(request.url, 'https://stub');
    const signedIn = request.headers.cookie === COOKIE;
    const key = request.headers.authorization?.replace('Bearer ', '');
    const route = `${request.method} ${pathname}`;
    const problem = (status, detail, headers = {}, extra = {}) => ({ status, headers, body: { status, detail, ...extra } });

    if (stub.busy && signedIn) {
      stub.busy = false;
      return problem(429, 'Rate limit exceeded. Try again later.', { 'Retry-After': 60 });
    }
    if (route === 'GET /auth/session') {
      return { body: signedIn ? { authenticated: true, user: { displayName: 'ada', tosAcceptedAt: '2026-01-01T00:00:00Z' } } : { authenticated: false } };
    }
    if (route === 'POST /v1/account/keys') {
      if (!signedIn) return problem(401, 'Session cookie required');
      if (!request.headers['x-wrl-csrf']) return problem(403, 'CSRF header X-WRL-CSRF is required for mutations');
      const created = `wrl_live_${'k'.repeat(42)}${stub.keys.size}`;
      stub.keys.add(created);
      stub.created = created;
      return { status: 201, body: { key: created, keyHash: KEY_HASH, name: body.name } };
    }
    if (route === `DELETE /v1/account/keys/${KEY_HASH}`) {
      if (!signedIn) return problem(401, 'Session cookie required');
      if (stub.keys.size === 1) return problem(409, 'Cannot revoke your only API key. Create a replacement key first.');
      stub.keys.delete(stub.created);
      return { body: { revoked: true } };
    }

    const status = /^GET \/v1\/captures\/(cap_[a-f0-9]{32})\/status$/.exec(route);
    if (status) {
      const capture = stub.captures.get(status[1]);
      if (!capture) return problem(404, 'Capture not found');
      if (Date.now() - capture.at < stub.doneAfter) return { body: { id: status[1], status: 'pending' } };
      if (capture.url.includes(stub.blocked)) {
        return { body: { id: status[1], status: 'failed', retryable: false, error: 'The site showed a Cloudflare bot check instead of the page, so WRL did not capture it.' } };
      }
      return { body: { id: status[1], status: 'complete' } };
    }

    if (!stub.keys.has(key)) return problem(401, 'Invalid API key');
    if (route === 'GET /v1/account/usage') {
      return { body: { hasPaymentMethod: false, captures: { used: stub.used, limit: 200, remaining: 200 - stub.used } } };
    }
    if (route === 'POST /v1/captures/batch') {
      if (!Array.isArray(body.urls)) return problem(400, "Field 'urls' is required and must be an array");
      if (Date.now() - windowStart >= stub.window) { windowStart = Date.now(); counted = 0; }
      const reset = Math.ceil((windowStart + stub.window - Date.now()) / 1000);
      if (counted + body.urls.length > stub.limit) {
        return problem(429, 'Per-tenant rate limit exceeded.', { 'Retry-After': reset, 'X-RateLimit-Limit': stub.limit, 'X-RateLimit-Remaining': 0 }, { limitType: 'tenant' });
      }
      counted += body.urls.length;
      stub.batches.push(body);
      const items = body.urls.map(({ url }) => {
        if (url.includes('no-such-site')) return { status: 422, url, error: { status: 422, detail: 'Could not resolve hostname' } };
        const id = `cap_${String(stub.captures.size + 1).padStart(32, '0')}`;
        stub.captures.set(id, { url, at: Date.now() });
        return { status: 202, url, id };
      });
      return { status: 207, body: { items }, headers: { 'X-RateLimit-Limit': stub.limit, 'X-RateLimit-Remaining': stub.limit - counted, 'X-RateLimit-Reset': reset } };
    }
    return problem(404, 'The requested resource does not exist.');
  }

  const api = https.createServer(certificate('api.webresourceledger.com'), async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    if (request.url === '/favicon.ico') { response.writeHead(204).end(); return; }
    stub.requests.push({ method: request.method, path: request.url, cookie: request.headers.cookie, authorization: request.headers.authorization });

    if (request.url.startsWith('/ui')) {
      response.writeHead(200, { 'Content-Type': 'text/html' });
      response.end('<!doctype html><title>WRL</title><h1>Web Resource Ledger</h1><form method="post" action="/sign-in"><button>Sign in with GitHub</button></form>');
      return;
    }
    if (request.url === '/sign-in') {
      response.writeHead(302, { Location: '/ui', 'Set-Cookie': `${COOKIE}; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800` }).end();
      return;
    }
    const { status = 200, headers = {}, body } = answer(request, text ? JSON.parse(text) : null);
    response.writeHead(status, { 'Content-Type': 'application/json', ...headers });
    response.end(JSON.stringify(body));
  });

  const web = http.createServer((request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html' });
    const title = stub.titles[request.headers.host + request.url] ?? `Page ${request.url}`;
    response.end(`<!doctype html><title>${title}</title><h1>${request.headers.host}</h1><a href="/linked">a link</a>`);
  });

  const [apiPort, webPort] = await Promise.all([listen(api), listen(web)]);
  stub.rules = `MAP api.webresourceledger.com:443 127.0.0.1:${apiPort}, MAP *:80 127.0.0.1:${webPort}, MAP * ~NOTFOUND , EXCLUDE 127.0.0.1`;
  stub.close = () => { api.closeAllConnections(); api.close(); web.closeAllConnections(); web.close(); };
  return stub;
}
