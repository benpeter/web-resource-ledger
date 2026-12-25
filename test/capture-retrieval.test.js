// tva
// Tests for capture retrieval auth gate and tenant isolation.
//
// Security invariants verified:
//   - Individual capture endpoints are public (no auth required) (#169)
//   - List endpoint (GET /v1/captures) requires authentication
//   - Authenticated cross-tenant access returns 404 (NOT 403) with identical response body
//   - The verify endpoint (/v1/verify/) must remain unauthenticated (in verify-integration.test.js)

import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture, failCapture } from '../src/db.js';
import worker from '../src/index.js';
import {
  cleanDb,
  seedApiKey,
  seedCapture,
  seedSchedule,
  createTestSession,
  TEST_TENANT_KEY,
  TEST_TENANT_KEY_B,
} from './fixtures.js';

// ---------------------------------------------------------------------------
// Fixture IDs
// ---------------------------------------------------------------------------

const TENANT_A_ID = 'tenant-a';
const TENANT_B_ID = 'tenant-b';

const CAP_A = 'cap_' + 'a'.repeat(32);
const CAP_B = 'cap_' + 'b'.repeat(32);
const CAP_FAILED = 'cap_' + 'f'.repeat(32);
const CAP_A_ARTIFACTS = {
  screenshot: `captures/${CAP_A}/screenshot.png`,
  html: `captures/${CAP_A}/rendered.html`,
  headers: `captures/${CAP_A}/headers.json`,
};
const CAP_A_WACZ = {
  key: `captures/${CAP_A}/bundle.wacz`,
  bundleHash: 'sha256:' + 'a'.repeat(64),
  size: 42000,
};

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(async () => {
  await cleanDb(env.DB);

  // Seed API keys for both tenants
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: TENANT_A_ID, scopes: ['capture', 'read'] });
  await seedApiKey(env.DB, TEST_TENANT_KEY_B, { tenantId: TENANT_B_ID, scopes: ['capture', 'read'] });

  // Seed tenant A's capture (complete with artifacts and wacz)
  await createCapture(env.DB, CAP_A, 'https://example.com', '1.2.3.4', TENANT_A_ID);
  await completeCapture(env.DB, CAP_A, CAP_A_ARTIFACTS, CAP_A_WACZ);

  // Seed R2 artifacts for tenant A's capture
  await env.BUCKET.put(CAP_A_ARTIFACTS.screenshot, new Uint8Array([137, 80, 78, 71]));
  await env.BUCKET.put(CAP_A_ARTIFACTS.html, '<html>test</html>');
  await env.BUCKET.put(CAP_A_ARTIFACTS.headers, JSON.stringify({ 'content-type': 'text/html' }));
  await env.BUCKET.put(CAP_A_WACZ.key, new Uint8Array([80, 75, 3, 4]));

  // Seed tenant B's capture (complete)
  const capBArtifacts = {
    screenshot: `captures/${CAP_B}/screenshot.png`,
    html: `captures/${CAP_B}/rendered.html`,
  };
  await createCapture(env.DB, CAP_B, 'https://example.com/b', '1.2.3.5', TENANT_B_ID);
  await completeCapture(env.DB, CAP_B, capBArtifacts);
  await env.BUCKET.put(capBArtifacts.screenshot, new Uint8Array([137, 80, 78, 71]));
  await env.BUCKET.put(capBArtifacts.html, '<html>b</html>');
});

// ---------------------------------------------------------------------------
// GET /v1/captures/{id} -- public access (#169)
// ---------------------------------------------------------------------------

describe('GET /v1/captures/{id} -- public access', () => {
  it('unauthenticated request returns 200 (public endpoint)', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe(CAP_A);
    expect(body.status).toBe('complete');
  });

  it('authenticated owner with API key returns 200', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY}` },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe(CAP_A);
    expect(body.status).toBe('complete');
  });

  it('authenticated owner with session cookie returns 200', async () => {
    const { cookie } = await createTestSession(env.DB, env, { tenantId: TENANT_A_ID });
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}`, {
      headers: { Cookie: cookie },
    });
    expect(res.status).toBe(200);
  });

  it('non-existent capture returns 404 unauthenticated', async () => {
    const unknownId = 'cap_' + '9'.repeat(32);
    const res = await SELF.fetch(`https://worker.test/v1/captures/${unknownId}`);
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body).toHaveProperty('detail');
  });
});

// ---------------------------------------------------------------------------
// GET /v1/captures/{id} -- tenant isolation (authenticated requests only)
// ---------------------------------------------------------------------------

describe('GET /v1/captures/{id} -- tenant isolation', () => {
  it('authenticated cross-tenant access returns 404', async () => {
    // Tenant B authenticates and tries to access tenant A's capture -- should be hidden
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY_B}` },
    });
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body).toHaveProperty('detail');
  });

  it('authenticated cross-tenant 404 is identical to non-existent capture 404', async () => {
    const unknownId = 'cap_' + '9'.repeat(32);

    const crossTenantRes = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY_B}` },
    });
    const notFoundRes = await SELF.fetch(`https://worker.test/v1/captures/${unknownId}`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY}` },
    });

    expect(crossTenantRes.status).toBe(404);
    expect(notFoundRes.status).toBe(404);

    const crossTenantBody = await crossTenantRes.json();
    const notFoundBody = await notFoundRes.json();
    // Both must have identical detail messages (no enumeration)
    expect(crossTenantBody.detail).toBe(notFoundBody.detail);
  });

  it('unauthenticated request can access any tenant capture (public)', async () => {
    // Public access -- capture ID is the access key, no tenant check
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe(CAP_A);
  });

  it('response body does not include ip field', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}`);
    const body = await res.json();
    expect(body.ip).toBeUndefined();
  });

  it('response includes changeSummary when present', async () => {
    const schedId = 'sch_' + 'e'.repeat(32);
    const capId = 'cap_' + 'c'.repeat(32);
    const prevId = 'cap_' + 'd'.repeat(32);
    const cs = { changed: true, previousCaptureId: prevId, html: { changed: true }, screenshot: { changed: false }, headers: { changed: false } };
    await seedSchedule(env.DB, schedId, { tenantId: TENANT_A_ID });
    await seedCapture(env.DB, capId, {
      tenantId: TENANT_A_ID,
      status: 'complete',
      completedAt: new Date().toISOString(),
      artifacts: { screenshot: `captures/${capId}/screenshot.png`, html: `captures/${capId}/rendered.html` },
      changeSummary: cs,
      scheduleId: schedId,
    });
    const res = await SELF.fetch(`https://worker.test/v1/captures/${capId}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.changeSummary).toEqual(cs);
    expect(body.scheduleId).toBe(schedId);
  });

  it('response omits changeSummary and scheduleId when absent', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}`);
    const body = await res.json();
    expect(body.changeSummary).toBeUndefined();
    expect(body.scheduleId).toBeUndefined();
  });

  it('security headers present on 200', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}`);
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('Cache-Control: no-store on 200 (not private since responses are public)', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}`);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });
});

// ---------------------------------------------------------------------------
// Auth stays with its request. The fetch handler kept the caller's tenant on
// the env object, which Workers share between requests in an isolate, so a
// keyless request after an authenticated one ran as that tenant.
// ---------------------------------------------------------------------------

describe('auth does not carry over to the next request', () => {
  it('a keyless request after tenant B\'s request still sees tenant A\'s public capture', async () => {
    const keyed = await SELF.fetch(`https://worker.test/v1/captures/${CAP_B}`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY_B}` },
    });
    expect(keyed.status).toBe(200);
    const keyless = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/status`);
    expect(keyless.status).toBe(200);
  });

  it('a keyless diff after an authenticated request still answers 401', async () => {
    await SELF.fetch(`https://worker.test/v1/captures/${CAP_B}`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY_B}` },
    });
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_B}/diff/${CAP_A}`);
    expect(res.status).toBe(401);
  });

  it('leaves no request state on env', async () => {
    for (const path of [`/v1/captures/${CAP_A}`, '/v1/account/usage']) {
      const ctx = createExecutionContext();
      const res = await worker.fetch(new Request(`https://worker.test${path}`, {
        headers: { Authorization: `Bearer ${TEST_TENANT_KEY}`, 'CF-Connecting-IP': '10.0.8.1' },
      }), env, ctx);
      await waitOnExecutionContext(ctx);
      expect(res.status).toBe(200);
    }
    expect(env._captureAuth).toBeUndefined();
    expect(env._session).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// GET /v1/captures/{id}/status -- public access and tenant isolation
// ---------------------------------------------------------------------------

describe('GET /v1/captures/{id}/status -- public access and tenant isolation', () => {
  it('unauthenticated returns 200 (public endpoint)', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/status`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('complete');
  });

  it('authenticated owner returns 200', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/status`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY}` },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('complete');
  });

  it('authenticated cross-tenant access returns 404', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/status`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY_B}` },
    });
    expect(res.status).toBe(404);
  });

  it('captureUrl in complete status does not include ?token=', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/status`);
    const body = await res.json();
    expect(body.captureUrl).toBeDefined();
    expect(body.captureUrl).not.toContain('token=');
    expect(body.captureUrl).toContain(CAP_A);
  });
});

// Phase 0332: the page of a failed capture had an empty URL line
describe('GET /v1/captures/{id}/status -- what the owner asked for', () => {
  const REASON = "The site refused WRL's browser (HTTP 403)";
  const status = async (key) => (await SELF.fetch(`https://worker.test/v1/captures/${CAP_FAILED}/status`, {
    headers: key ? { Authorization: `Bearer ${key}` } : {},
  }));

  beforeEach(async () => {
    await createCapture(env.DB, CAP_FAILED, 'https://x.com/NASA', '1.2.3.4', TENANT_A_ID);
  });

  it('has the address and the times of a pending and of a failed capture', async () => {
    expect(await (await status(TEST_TENANT_KEY)).json()).toEqual({
      id: CAP_FAILED, status: 'pending', url: 'https://x.com/NASA', createdAt: expect.stringMatching(/^2/),
    });
    await failCapture(env.DB, CAP_FAILED, REASON);
    expect(await (await status(TEST_TENANT_KEY)).json()).toEqual({
      id: CAP_FAILED, status: 'failed', error: REASON, retryable: false,
      url: 'https://x.com/NASA', createdAt: expect.stringMatching(/^2/), failedAt: expect.stringMatching(/^2/),
    });
  });

  it('keeps them from everyone else', async () => {
    await failCapture(env.DB, CAP_FAILED, REASON);
    expect(await (await status()).json()).toEqual({ id: CAP_FAILED, status: 'failed', error: REASON, retryable: false });
    expect((await status(TEST_TENANT_KEY_B)).status).toBe(404);
  });
});

describe('GET /v1/captures/{id}/status -- status of the site\'s answer (phase 0306)', () => {
  it('names it once the capture is complete', async () => {
    await completeCapture(env.DB, CAP_A, { screenshot: 'x', html: 'y' }, null, 'full', { httpStatus: 403, durationMs: 1 });
    const body = await (await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/status`)).json();
    expect(body.status).toBe('complete');
    expect(body.httpStatus).toBe(403);
    // Phase 0322: with the words for it, here and in the whole record
    const warnings = [{ code: 'http_error', label: 'HTTP 403', text: 'The site answered with HTTP 403, so the capture can show an error page or a block page.' }];
    expect(body.warnings).toEqual(warnings);
    expect((await (await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}`)).json()).warnings).toEqual(warnings);
  });

  it('leaves it out when it is not on record', async () => {
    const body = await (await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/status`)).json();
    expect(body.status).toBe('complete');
    expect(body).not.toHaveProperty('httpStatus');
  });
});

// ---------------------------------------------------------------------------
// GET /v1/captures/{id}/artifacts -- public access and tenant isolation (#169)
// ---------------------------------------------------------------------------

describe('GET /v1/captures/{id}/artifacts -- public access and tenant isolation', () => {
  it('unauthenticated screenshot returns 200 (public endpoint)', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/artifacts/screenshot`);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('image/png');
  });

  it('unauthenticated html returns 200 (public endpoint)', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/artifacts/html`);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/plain');
  });

  it('unauthenticated wacz returns 200 (public endpoint)', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/artifacts/wacz`);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/wacz+zip');
  });

  it('unauthenticated headers returns 200 (public endpoint)', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/artifacts/headers`);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('application/json');
  });

  it('authenticated owner can access screenshot', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/artifacts/screenshot`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY}` },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('image/png');
  });

  it('authenticated owner can access html', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/artifacts/html`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY}` },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/plain');
  });

  it('authenticated owner can access wacz', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/artifacts/wacz`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY}` },
    });
    expect(res.status).toBe(200);
  });

  it('authenticated cross-tenant screenshot access returns 404', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/artifacts/screenshot`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY_B}` },
    });
    expect(res.status).toBe(404);
  });

  it('authenticated cross-tenant html access returns 404', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/artifacts/html`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY_B}` },
    });
    expect(res.status).toBe(404);
  });

  it('authenticated cross-tenant wacz access returns 404', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/artifacts/wacz`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY_B}` },
    });
    expect(res.status).toBe(404);
  });

  it('unauthenticated screenshot for non-existent capture returns 404', async () => {
    const unknownId = 'cap_' + '9'.repeat(32);
    const res = await SELF.fetch(`https://worker.test/v1/captures/${unknownId}/artifacts/screenshot`);
    expect(res.status).toBe(404);
  });

  it('unauthenticated artifact for incomplete capture returns 404', async () => {
    const pendingId = 'cap_' + 'f'.repeat(32);
    await createCapture(env.DB, pendingId, 'https://example.com/pending', '1.2.3.4', TENANT_A_ID);
    const res = await SELF.fetch(`https://worker.test/v1/captures/${pendingId}/artifacts/screenshot`);
    expect(res.status).toBe(404);
  });

  it('authenticated cross-tenant 404 is identical to non-existent capture 404 for artifacts', async () => {
    const unknownId = 'cap_' + '9'.repeat(32);

    const crossTenantRes = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/artifacts/screenshot`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY_B}` },
    });
    const notFoundRes = await SELF.fetch(`https://worker.test/v1/captures/${unknownId}/artifacts/screenshot`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY}` },
    });

    expect(crossTenantRes.status).toBe(404);
    expect(notFoundRes.status).toBe(404);

    const crossBody = await crossTenantRes.json();
    const notFoundBody = await notFoundRes.json();
    expect(crossBody.detail).toBe(notFoundBody.detail);
  });
});

// ---------------------------------------------------------------------------
// GET /v1/captures/{id} -- artifact URLs are plain (no token suffix)
// ---------------------------------------------------------------------------

describe('GET /v1/captures/{id} -- artifact URLs', () => {
  it('artifact URLs do not include ?token= (public access, no token needed)', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.artifacts.screenshot).not.toContain('token=');
    expect(body.artifacts.html).not.toContain('token=');
    expect(body.artifacts.headers).not.toContain('token=');
    expect(body.wacz.url).not.toContain('token=');
  });

  it('artifact URLs are clean when accessed via API key', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY}` },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.artifacts.screenshot).not.toContain('token=');
    expect(body.artifacts.html).not.toContain('token=');
  });
});

// ---------------------------------------------------------------------------
// GET /v1/captures/{id}/artifacts -- Content-Disposition filenames (#181)
// ---------------------------------------------------------------------------

describe('GET /v1/captures/{id}/artifacts -- Content-Disposition filenames', () => {
  it('screenshot Content-Disposition includes domain and date', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/artifacts/screenshot`);
    expect(res.status).toBe(200);
    const cd = res.headers.get('Content-Disposition');
    expect(cd).toMatch(/^attachment; filename="capture-example\.com-\d{4}-\d{2}-\d{2}\.png"$/);
  });

  it('wacz Content-Disposition includes domain and date', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/artifacts/wacz`);
    expect(res.status).toBe(200);
    const cd = res.headers.get('Content-Disposition');
    expect(cd).toMatch(/^attachment; filename="capture-example\.com-\d{4}-\d{2}-\d{2}\.wacz"$/);
  });

  it('html Content-Disposition includes domain and date', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/artifacts/html`);
    expect(res.status).toBe(200);
    const cd = res.headers.get('Content-Disposition');
    expect(cd).toMatch(/^attachment; filename="capture-example\.com-\d{4}-\d{2}-\d{2}\.html"$/);
  });

  it('screenshot-before Content-Disposition includes domain, date, and -before suffix', async () => {
    // Seed screenshotBefore artifact (unique code path for -before suffix)
    const beforeKey = `captures/${CAP_A}/screenshot-before.png`;
    await env.BUCKET.put(beforeKey, new Uint8Array([137, 80, 78, 71]));

    // Re-complete the capture with screenshotBefore included
    const artifactsWithBefore = {
      ...CAP_A_ARTIFACTS,
      screenshotBefore: beforeKey,
    };
    await completeCapture(env.DB, CAP_A, artifactsWithBefore, CAP_A_WACZ);

    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_A}/artifacts/screenshot-before`);
    expect(res.status).toBe(200);
    const cd = res.headers.get('Content-Disposition');
    expect(cd).toMatch(/^attachment; filename="capture-example\.com-\d{4}-\d{2}-\d{2}-before\.png"$/);
  });
});

// Phase 0330: a page of more than 8,000 px has further screenshots
describe('GET /v1/captures/{id} -- further screenshots of a long page', () => {
  const base = `https://worker.test/v1/captures/${CAP_A}`;

  it('lists them with the part of the page they show, and serves them', async () => {
    const second = `captures/${CAP_A}/screenshot-2.png`;
    await env.BUCKET.put(second, new Uint8Array([137, 80, 78, 71, 2]));
    await completeCapture(env.DB, CAP_A, { ...CAP_A_ARTIFACTS, screenshot2: second }, CAP_A_WACZ, 'full', {
      pageHeight: 9157, screenshotHeight: 9157, screenshotClipped: false, moreScreenshots: [{ from: 8000, to: 9157 }],
    });

    const { artifacts } = await (await SELF.fetch(base)).json();
    expect(artifacts.screenshot).toBe(`${base}/artifacts/screenshot`);
    expect(artifacts.moreScreenshots).toEqual([{ url: `${base}/artifacts/screenshot-2`, from: 8000, to: 9157 }]);

    const res = await SELF.fetch(artifacts.moreScreenshots[0].url);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/png');
    expect(res.headers.get('Content-Disposition')).toMatch(/^attachment; filename="capture-example\.com-\d{4}-\d{2}-\d{2}-2\.png"$/);
    expect(new Uint8Array(await res.arrayBuffer())[4]).toBe(2);
  });

  it('has the address of the one without a popup, and serves it (phase 0331)', async () => {
    const uncovered = `captures/${CAP_A}/screenshot-uncovered.png`;
    await env.BUCKET.put(uncovered, new Uint8Array([137, 80, 78, 71, 9]));
    await completeCapture(env.DB, CAP_A, { ...CAP_A_ARTIFACTS, screenshotUncovered: uncovered }, CAP_A_WACZ, 'full', { popup: { pressed: 'Escape', closed: true, screenshotHeight: 8000 } });
    const { artifacts } = await (await SELF.fetch(base)).json();
    expect(artifacts.screenshotUncovered).toBe(`${base}/artifacts/screenshot-uncovered`);
    const res = await SELF.fetch(artifacts.screenshotUncovered);
    expect(res.headers.get('Content-Type')).toBe('image/png');
    expect(res.headers.get('Content-Disposition')).toContain('-uncovered.png"');
    expect(new Uint8Array(await res.arrayBuffer())[4]).toBe(9);
  });

  it('has no list on a page that one screenshot shows, and no such file', async () => {
    await completeCapture(env.DB, CAP_A, CAP_A_ARTIFACTS, CAP_A_WACZ);
    expect((await (await SELF.fetch(base)).json()).artifacts.moreScreenshots).toBeUndefined();
    for (const name of ['screenshot-2', 'screenshot-6', 'screenshot-1']) {
      const res = await SELF.fetch(`${base}/artifacts/${name}`);
      expect(res.status).toBe(404);
      await res.arrayBuffer();
    }
  });
});

// ---------------------------------------------------------------------------
// Backlog #64: the public capture routes. Artifacts and the certificate had a
// per-IP limit for requests without a key; the capture record and its status
// did not. Search engines are asked not to index anything this Worker serves,
// and a wrong key is refused on every public route instead of being read as
// no key.
// ---------------------------------------------------------------------------

const refusingLimiter = { limit: async () => ({ success: false }) };

async function fetchWithEnv(path, overrides, headers = {}) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(`https://worker.test${path}`, {
    headers: { 'CF-Connecting-IP': '10.0.64.1', ...headers },
  }), { ...env, ...overrides }, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

describe('public capture routes -- per-IP limit without a key (backlog #64)', () => {
  it('GET /v1/captures/{id} answers 429 when the IP is over the limit', async () => {
    const res = await fetchWithEnv(`/v1/captures/${CAP_A}`, { VERIFY_RATE_LIMITER: refusingLimiter });
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
  });

  it('GET /v1/captures/{id}/status answers 429 when the IP is over the limit', async () => {
    const res = await fetchWithEnv(`/v1/captures/${CAP_A}/status`, { VERIFY_RATE_LIMITER: refusingLimiter });
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
  });

  it('does not limit the owner calling with a key', async () => {
    const res = await fetchWithEnv(`/v1/captures/${CAP_A}`, { VERIFY_RATE_LIMITER: refusingLimiter }, {
      Authorization: `Bearer ${TEST_TENANT_KEY}`,
    });
    expect(res.status).toBe(200);
  });
});

describe('public capture routes -- not for search engines (backlog #64)', () => {
  it('sends X-Robots-Tag: noindex on the capture record, status, artifacts and verification page', async () => {
    for (const path of [
      `/v1/captures/${CAP_A}`,
      `/v1/captures/${CAP_A}/status`,
      `/v1/captures/${CAP_A}/artifacts/screenshot`,
      `/v1/verify/${CAP_A}`,
    ]) {
      const res = await SELF.fetch(`https://worker.test${path}`);
      expect(res.headers.get('X-Robots-Tag'), path).toBe('noindex');
    }
  });

  it('sends it on a 404 too', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/cap_${'f'.repeat(32)}`);
    expect(res.status).toBe(404);
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex');
  });
});

describe('public capture routes -- a wrong key is refused (backlog #64)', () => {
  it('answers 401 on the record, status, artifacts and certificate', async () => {
    for (const path of [
      `/v1/captures/${CAP_A}`,
      `/v1/captures/${CAP_A}/status`,
      `/v1/captures/${CAP_A}/artifacts/screenshot`,
      `/v1/captures/${CAP_A}/certificate`,
    ]) {
      const res = await SELF.fetch(`https://worker.test${path}`, {
        headers: { Authorization: 'Bearer wrl_live_' + '0'.repeat(32) },
      });
      expect(res.status, path).toBe(401);
    }
  });
});
