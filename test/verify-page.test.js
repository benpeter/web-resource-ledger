import { describe, it, expect } from 'vitest';
import { SELF } from 'cloudflare:test';
import { htmlVerifyResponse, escapeHtml } from '../src/verify-page.js';
import { DESIGN_SYSTEM_CSS } from '../src/design-system.js';

const TEST_ID       = 'cap_' + 'f'.repeat(32);
const TEST_ORIGIN   = 'https://worker.test';
const TEST_CC       = 'public, max-age=86400, stale-while-revalidate=604800';

// ---------------------------------------------------------------------------
// htmlVerifyResponse -- response headers
// ---------------------------------------------------------------------------

describe('htmlVerifyResponse -- response headers', () => {
  it('returns a Response with status 200', async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    expect(res).toBeInstanceOf(Response);
    expect(res.status).toBe(200);
  });

  it('Content-Type is text/html; charset=utf-8', async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    expect(res.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
  });

  it('Cache-Control matches the provided parameter', async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    expect(res.headers.get('Cache-Control')).toBe(TEST_CC);
  });

  it('CSP header is present with default-src \'none\'', async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    const csp = res.headers.get('Content-Security-Policy');
    expect(csp).toBeTruthy();
    expect(csp).toContain("default-src 'none'");
  });

  it("CSP img-src allows 'self' and data: (required for SVG favicon data URI)", async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    const csp = res.headers.get('Content-Security-Policy');
    expect(csp).toContain("img-src 'self' data:");
  });

  it('X-Frame-Options: DENY is present', async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
  });

  it('Vary: Accept is present', async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    expect(res.headers.get('Vary')).toBe('Accept');
  });
});

// ---------------------------------------------------------------------------
// htmlVerifyResponse -- preview card (backlog #94)
// ---------------------------------------------------------------------------

describe('htmlVerifyResponse -- preview card', () => {
  const CARD = { url: 'https://example.com/pricing?plan=pro', completedAt: '2026-11-14T10:00:05.123Z', verified: true, since: '2026-11-14T10:00:00.000Z', timeConfirmed: true };

  it('names the captured page and the capture time', async () => {
    const html = await htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC, CARD).text();
    const description = 'Captured 2026-11-14 10:00 UTC and signed by Web Resource Ledger. Open the link to see the checks and the screenshot.';
    expect(html).toContain('<meta property="og:title" content="Verified capture of example.com/pricing?plan=pro">');
    expect(html).toContain(`<meta property="og:description" content="${description}">`);
    expect(html).toContain(`<meta name="description" content="${description}">`);
    expect(html).toContain('<meta name="twitter:title" content="Verified capture of example.com/pricing?plan=pro">');
    expect(html).toContain(`<meta name="twitter:description" content="${description}">`);
  });

  it('links itself and shows the Web Resource Ledger card image, not the screenshot', async () => {
    const html = await htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC, CARD).text();
    expect(html).toContain('<meta property="og:type" content="website">');
    expect(html).toContain('<meta property="og:site_name" content="Web Resource Ledger">');
    expect(html).toContain(`<meta property="og:url" content="${TEST_ORIGIN}/v1/verify/${TEST_ID}">`);
    expect(html).toContain('<meta property="og:image" content="https://webresourceledger.com/assets/og-image.png">');
    expect(html).toContain('<meta property="og:image:width" content="1200">');
    expect(html).toContain('<meta property="og:image:height" content="630">');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(html).not.toContain('/artifacts/screenshot">');
  });

  it('says so when the capture did not pass verification', async () => {
    const html = await htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC, { ...CARD, verified: false }).text();
    expect(html).toContain('<meta property="og:title" content="Capture of example.com/pricing?plan=pro did not pass verification">');
    expect(html).toContain('<meta property="og:description" content="Web Resource Ledger could not verify this capture. Open the link to see which checks failed.">');
    expect(html).not.toContain('Verified capture');
  });

  it('cannot be broken out of by the captured URL', async () => {
    const html = await htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC, { ...CARD, url: 'https://example.com/"><script>alert(1)</script>?q=\'&x="y"' }).text();
    expect(html).not.toContain('<script>alert(1)');
    expect(html).toContain('<meta property="og:title" content="Verified capture of example.com/%22%3E%3Cscript%3Ealert(1)%3C/script%3E?q=%27&amp;x=%22y%22">');
  });

  it('shortens a long URL', async () => {
    const html = await htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC, { ...CARD, url: 'https://example.com/' + 'a'.repeat(200) }).text();
    expect(html).toContain(`<meta property="og:title" content="Verified capture of example.com/${'a'.repeat(67)}…">`);
  });

  it('has no card without capture details', async () => {
    const html = await htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC).text();
    expect(html).not.toContain('og:title');
  });
});

// ---------------------------------------------------------------------------
// htmlVerifyResponse -- HTML content
// ---------------------------------------------------------------------------

describe('htmlVerifyResponse -- HTML content', () => {
  it('contains <!DOCTYPE html> and <html lang="en">', async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    const html = await res.text();
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('<html lang="en">');
  });

  it('contains the capture ID in the noscript block', async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    const html = await res.text();
    const noscriptStart = html.indexOf('<noscript>');
    const noscriptEnd   = html.indexOf('</noscript>');
    expect(noscriptStart).toBeGreaterThan(-1);
    const noscript = html.slice(noscriptStart, noscriptEnd);
    expect(noscript).toContain(TEST_ID);
  });

  it('contains a link to the JSON API endpoint in noscript: /v1/verify/{captureId}', async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    const html = await res.text();
    const noscriptStart = html.indexOf('<noscript>');
    const noscriptEnd   = html.indexOf('</noscript>');
    const noscript = html.slice(noscriptStart, noscriptEnd);
    expect(noscript).toContain(`/v1/verify/${TEST_ID}`);
  });

  it('contains a <noscript> tag', async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    const html = await res.text();
    expect(html).toContain('<noscript>');
  });

  it('contains the API fetch URL pattern with the captureId', async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    const html = await res.text();
    expect(html).toContain(`/v1/verify/${TEST_ID}`);
  });

  it('contains inline <style> and <script> tags (no external resources)', async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    const html = await res.text();
    expect(html).toContain('<style>');
    expect(html).toContain('<script>');
  });

  it('does NOT contain <link rel="stylesheet" or <script src="', async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    const html = await res.text();
    expect(html).not.toContain('<link rel="stylesheet"');
    expect(html).not.toContain('<script src="');
  });
});

// ---------------------------------------------------------------------------
// escapeHtml
// ---------------------------------------------------------------------------

describe('escapeHtml', () => {
  it('escapes < to &lt;', () => {
    expect(escapeHtml('<')).toBe('&lt;');
  });

  it('escapes > to &gt;', () => {
    expect(escapeHtml('>')).toBe('&gt;');
  });

  it('escapes & to &amp;', () => {
    expect(escapeHtml('&')).toBe('&amp;');
  });

  it('escapes " to &quot;', () => {
    expect(escapeHtml('"')).toBe('&quot;');
  });

  it("escapes ' to &#x27;", () => {
    expect(escapeHtml("'")).toBe('&#x27;');
  });

  it('returns empty string for non-string input', () => {
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(42)).toBe('');
    expect(escapeHtml({})).toBe('');
  });

  it('returns the same string if no special characters', () => {
    const plain = 'Hello world 123';
    expect(escapeHtml(plain)).toBe(plain);
  });
});

// ---------------------------------------------------------------------------
// Security
// ---------------------------------------------------------------------------

describe('security', () => {
  it('the capture ID in the HTML is HTML-escaped in noscript', async () => {
    const maliciousId = 'cap_<script>alert(1)</script>aaaaaaaaaaaaaaa';
    const res = htmlVerifyResponse(maliciousId, TEST_ORIGIN, TEST_CC);
    const html = await res.text();
    const noscriptStart = html.indexOf('<noscript>');
    const noscriptEnd   = html.indexOf('</noscript>');
    const noscript = html.slice(noscriptStart, noscriptEnd);
    expect(noscript).not.toContain('<script>alert(1)</script>');
    expect(noscript).toContain('&lt;script&gt;');
  });

  it('the origin in the noscript block is HTML-escaped', async () => {
    const maliciousOrigin = 'https://evil.test"><img src=x onerror=alert(1)>';
    const res = htmlVerifyResponse(TEST_ID, maliciousOrigin, TEST_CC);
    const html = await res.text();
    const noscriptStart = html.indexOf('<noscript>');
    const noscriptEnd   = html.indexOf('</noscript>');
    const noscript = html.slice(noscriptStart, noscriptEnd);
    expect(noscript).not.toContain('<img src=x');
    expect(noscript).toContain('&gt;');
  });

  it('HTML template contains URL scheme validation (http: and https: checks)', async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    const html = await res.text();
    expect(html).toContain('http:');
    expect(html).toContain('https:');
  });

  it('HTML template sets Accept: application/json on the fetch call', async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    const html = await res.text();
    expect(html).toContain('application/json');
  });
});

// ---------------------------------------------------------------------------
// Regression: Fix 2 -- eIDAS reference uses "Article 41" not "Art. 41"
// ---------------------------------------------------------------------------

describe('htmlVerifyResponse -- eIDAS reference wording (Fix 2 regression)', () => {
  it('uses "Article 41" not "Art." for eIDAS references', async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    const html = await res.text();
    expect(html).not.toContain('Art. 41');
    expect(html).toContain('Article 41');
  });
});

// ---------------------------------------------------------------------------
// Design system tokens
// ---------------------------------------------------------------------------

describe('htmlVerifyResponse -- design system tokens', () => {
  it('HTML output references color, font, and spacing tokens via var()', async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    const html = await res.text();
    expect(html).toContain('var(--color-');
    expect(html).toContain('var(--font-');
    expect(html).toContain('var(--space-');
  });

  it('page-specific CSS does not contain hardcoded hex colors', async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    const html = await res.text();

    // Extract only the page-specific CSS: the portion after the design system
    // block (which legitimately defines hex values as token assignments).
    // The design system CSS ends with the closing backtick of DESIGN_SYSTEM_CSS;
    // we split on the boundary between the injected design system CSS and the
    // hand-written page styles that follow it in the <style> block.
    const styleStart = html.indexOf('<style>');
    const styleEnd   = html.indexOf('</style>');
    const fullStyle  = html.slice(styleStart, styleEnd);

    // The design system block ends with its last rule; the page CSS starts
    // after DESIGN_SYSTEM_CSS. Use the known terminal token definitions
    // (--radius-lg definition is the last :root declaration) as the split point.
    const dsEndMarker = '--radius-lg:';
    const dsEndPos = fullStyle.indexOf(dsEndMarker);
    // Advance past the :root closing brace that follows the last token
    const rootClosePos = fullStyle.indexOf('}', dsEndPos);
    const pageCSS = fullStyle.slice(rootClosePos + 1);

    // Page-specific CSS must not contain bare hex color literals.
    // Matches #rrggbb, #rrggbbaa, #rgb, #rgba forms.
    expect(pageCSS).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});

// ---------------------------------------------------------------------------
// Favicon link in HTML
// ---------------------------------------------------------------------------

describe('htmlVerifyResponse -- favicon', () => {
  it('HTML contains a favicon link with SVG data URI', async () => {
    const res = htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC);
    const html = await res.text();
    expect(html).toContain('rel="icon"');
    expect(html).toContain('type="image/svg+xml"');
    expect(html).toContain('href="data:image/svg+xml,');
  });
});

// ---------------------------------------------------------------------------
// Favicon route -- GET /favicon.ico
// ---------------------------------------------------------------------------

describe('GET /favicon.ico', () => {
  it('returns 200', async () => {
    const res = await SELF.fetch('https://worker.test/favicon.ico');
    expect(res.status).toBe(200);
  });

  it('Content-Type is image/svg+xml', async () => {
    const res = await SELF.fetch('https://worker.test/favicon.ico');
    expect(res.headers.get('Content-Type')).toBe('image/svg+xml');
  });

  it('Cache-Control includes max-age=604800', async () => {
    const res = await SELF.fetch('https://worker.test/favicon.ico');
    expect(res.headers.get('Cache-Control')).toContain('max-age=604800');
  });

  it('X-Content-Type-Options is nosniff', async () => {
    const res = await SELF.fetch('https://worker.test/favicon.ico');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });
});

// ---------------------------------------------------------------------------
// design-system.js / design-system.css sync
// ---------------------------------------------------------------------------

describe('DESIGN_SYSTEM_CSS sync check', () => {
  // The Workers runtime does not expose Node fs. We verify the exported JS
  // string contains the full set of token definitions rather than doing a
  // byte-for-byte file comparison. Any drift in the JS export will cause
  // these assertions to fail.
  it('DESIGN_SYSTEM_CSS contains all neutral token definitions', () => {
    expect(DESIGN_SYSTEM_CSS).toContain('--color-text:');
    expect(DESIGN_SYSTEM_CSS).toContain('--color-text-muted:');
    expect(DESIGN_SYSTEM_CSS).toContain('--color-bg:');
    expect(DESIGN_SYSTEM_CSS).toContain('--color-surface:');
    expect(DESIGN_SYSTEM_CSS).toContain('--color-surface-muted:');
    expect(DESIGN_SYSTEM_CSS).toContain('--color-border:');
    expect(DESIGN_SYSTEM_CSS).toContain('--color-border-subtle:');
  });

  it('DESIGN_SYSTEM_CSS contains all brand token definitions', () => {
    expect(DESIGN_SYSTEM_CSS).toContain('--color-primary:');
    expect(DESIGN_SYSTEM_CSS).toContain('--color-secondary:');
    expect(DESIGN_SYSTEM_CSS).toContain('--color-accent:');
  });

  it('DESIGN_SYSTEM_CSS contains all semantic token definitions', () => {
    expect(DESIGN_SYSTEM_CSS).toContain('--color-success:');
    expect(DESIGN_SYSTEM_CSS).toContain('--color-error:');
    expect(DESIGN_SYSTEM_CSS).toContain('--color-warning:');
    expect(DESIGN_SYSTEM_CSS).toContain('--color-info:');
  });

  it('DESIGN_SYSTEM_CSS contains all typography token definitions', () => {
    expect(DESIGN_SYSTEM_CSS).toContain('--font-sans:');
    expect(DESIGN_SYSTEM_CSS).toContain('--font-mono:');
    expect(DESIGN_SYSTEM_CSS).toContain('--text-base:');
    expect(DESIGN_SYSTEM_CSS).toContain('--leading-normal:');
    expect(DESIGN_SYSTEM_CSS).toContain('--weight-medium:');
  });

  it('DESIGN_SYSTEM_CSS contains all spacing token definitions', () => {
    expect(DESIGN_SYSTEM_CSS).toContain('--space-1:');
    expect(DESIGN_SYSTEM_CSS).toContain('--space-4:');
    expect(DESIGN_SYSTEM_CSS).toContain('--space-8:');
    expect(DESIGN_SYSTEM_CSS).toContain('--space-12:');
  });

  it('DESIGN_SYSTEM_CSS contains shape tokens and component classes', () => {
    expect(DESIGN_SYSTEM_CSS).toContain('--radius-sm:');
    expect(DESIGN_SYSTEM_CSS).toContain('--radius-md:');
    expect(DESIGN_SYSTEM_CSS).toContain('--radius-lg:');
    expect(DESIGN_SYSTEM_CSS).toContain('.btn');
    expect(DESIGN_SYSTEM_CSS).toContain('.alert');
    expect(DESIGN_SYSTEM_CSS).toContain('.card');
  });
});

// ---------------------------------------------------------------------------
// Page script -- render quality (phase 0138)
// Runs the page's own inline script against a stub document and fetch.
// ---------------------------------------------------------------------------

async function renderVerifyPage(verifyData, retrievalData = null, elements = {}) {
  const html = await htmlVerifyResponse(TEST_ID, TEST_ORIGIN, TEST_CC).text();
  const script = html.slice(html.indexOf('<script>') + '<script>'.length, html.lastIndexOf('</script>'));
  const result = { innerHTML: '', classList: { add() {} } };
  const loading = { style: {} };
  const document = {
    getElementById: (id) => ({ result, loading, ...elements })[id] ?? null,
    querySelector: () => null,
  };
  const fetch = async (url) => (url.includes('/v1/verify/')
    ? { ok: true, json: async () => verifyData }
    : { ok: retrievalData !== null, json: async () => retrievalData });
  new Function('document', 'fetch', 'navigator', 'window', script)(document, fetch, {}, {});
  await new Promise((resolve) => setTimeout(resolve, 0));
  return result.innerHTML;
}

const PASSING_CHECKS = [
  { name: 'artifactHashes', status: 'pass' },
  { name: 'bundleHash', status: 'pass' },
  { name: 'signature', status: 'pass' },
];

describe('verify page script -- render quality', () => {
  it('adds a page load row when the capture is a partial render', async () => {
    const out = await renderVerifyPage({
      verified: true,
      capture: { id: TEST_ID, completedAt: '2026-11-14T10:00:00.000Z', renderQuality: 'partial' },
      signing: {},
      checks: PASSING_CHECKS,
    });
    expect(out).toContain('data-check-label="renderQuality">Page load</div>');
    expect(out).toContain('did not finish loading');
  });

  it('says so when the page hit the subresource cap', async () => {
    const out = await renderVerifyPage({
      verified: true,
      capture: { id: TEST_ID, completedAt: '2026-11-14T10:00:00.000Z', renderQuality: 'partial' },
      signing: {},
      checks: PASSING_CHECKS,
    }, {
      render: { waitUntilReached: 'load', timedOut: false, subresourceLimitReached: true },
    });
    expect(out).toContain('data-check-label="renderQuality">Page load</div>');
    expect(out).toContain('The page made more requests than WRL allows for one capture. WRL blocked the rest, so images or content that load later may be missing.');
    // The cap can change; a number here would become false for older captures
    expect(out).not.toMatch(/more than \d+ requests/);
    expect(out).not.toContain('did not finish loading');
  });

  it('says so when the page hit the size cap', async () => {
    const out = await renderVerifyPage({
      verified: true,
      capture: { id: TEST_ID, completedAt: '2026-11-25T10:00:00.000Z', renderQuality: 'partial' },
      signing: {},
      checks: PASSING_CHECKS,
    }, {
      render: { waitUntilReached: 'load', timedOut: false, sizeLimitReached: true },
    });
    expect(out).toContain('data-check-label="renderQuality">Page load</div>');
    expect(out).toContain('The page loaded more data than WRL allows for one capture. WRL blocked the rest, so images or content that load later may be missing.');
    // The cap can change; a number here would become false for older captures
    expect(out).not.toMatch(/more than \d+ ?MB/);
    expect(out).not.toContain('did not finish loading');
  });

  it('adds no page load row for a full render', async () => {
    const out = await renderVerifyPage({
      verified: true,
      capture: { id: TEST_ID, completedAt: '2026-11-14T10:00:00.000Z', renderQuality: 'full' },
      signing: {},
      checks: PASSING_CHECKS,
    });
    expect(out).toContain('data-check-label="signature"');
    expect(out).not.toContain('renderQuality');
  });
});

describe('verify page script -- the status the site answered with', () => {
  it('adds a row when the site answered the browser with an error status', async () => {
    const out = await renderVerifyPage({
      verified: true,
      capture: { id: TEST_ID, completedAt: '2026-11-14T10:00:00.000Z', renderQuality: 'full' },
      signing: {},
      checks: PASSING_CHECKS,
    }, {
      render: { waitUntilReached: 'load', timedOut: false, httpStatus: 403 },
    });
    expect(out).toContain('data-check-label="pageStatus">Site answer</div>');
    expect(out).toContain('The site answered with HTTP 403. The capture shows that answer, which can be an error page or a block page instead of the page itself.');
  });

  it('adds no row for a 200', async () => {
    const out = await renderVerifyPage({
      verified: true,
      capture: { id: TEST_ID, completedAt: '2026-11-14T10:00:00.000Z', renderQuality: 'full' },
      signing: {},
      checks: PASSING_CHECKS,
    }, {
      render: { waitUntilReached: 'load', timedOut: false, httpStatus: 200 },
    });
    expect(out).toContain('data-check-label="signature"');
    expect(out).not.toContain('pageStatus');
  });
});

describe('verify page script -- where the capture was made from', () => {
  it('names the Cloudflare data center and country in the capture details', async () => {
    const out = await renderVerifyPage({
      verified: true,
      capture: { id: TEST_ID, completedAt: '2026-11-25T10:00:00.000Z', renderQuality: 'full' },
      signing: {},
      checks: PASSING_CHECKS,
      captureSettings: { version: 1, browserLocation: { colo: 'LAX', country: 'US' } },
    });
    expect(out).toContain('<div class="crypto-label">Captured from</div><div class="crypto-value">LAX, US (Cloudflare data center)</div>');
  });

  it('shows nothing for values that are not a data center code and a country code', async () => {
    const out = await renderVerifyPage({
      verified: true,
      capture: { id: TEST_ID, completedAt: '2026-11-25T10:00:00.000Z', renderQuality: 'full' },
      signing: {},
      checks: PASSING_CHECKS,
      captureSettings: { version: 1, browserLocation: { colo: '<img src=x>', country: 'US' } },
    });
    expect(out).not.toContain('Captured from');
    expect(out).not.toContain('<img src=x>');
  });
});

describe('verify page script -- the way to the page (phase 0343)', () => {
  it('has a row for each fact and writes nothing from the server into the markup', async () => {
    const pageLoad = {
      steps: [{ url: 'http://a.example/<img src=x>', status: 301 }, { url: 'https://b.example/', status: 200 }],
    };
    const out = await renderVerifyPage({
      verified: true,
      capture: { id: TEST_ID, completedAt: '2026-12-25T10:00:00.000Z', renderQuality: 'full' },
      signing: {},
      checks: PASSING_CHECKS,
      captureSettings: { version: 1, pageLoad, browserVersion: '159.0.8154.112' },
    });
    for (const label of ['Redirects', 'Browser']) {
      expect(out).toMatch(new RegExp(`<div class="crypto-label">${label}</div><div class="crypto-value crypto-value--text" id="page-load-\\d"></div>`));
    }
    expect(out).not.toContain('<img src=x>');
  });
});

describe('verify page script -- where the response headers come from (phase 0342)', () => {
  const data = (captureSettings) => ({
    verified: true,
    capture: { id: TEST_ID, completedAt: '2026-12-25T10:00:00.000Z', renderQuality: 'full' },
    signing: {},
    checks: PASSING_CHECKS,
    captureSettings,
  });
  const artifacts = { html: 'https://a.example/html', headers: 'https://a.example/headers' };

  it('says for an older capture that they come from a separate request', async () => {
    for (const settings of [{ version: 1 }, null]) {
      const out = await renderVerifyPage(data(settings), { artifacts });
      expect(out).toContain('<div class="crypto-label">Response headers</div>');
      expect(out).toContain('from a separate request');
    }
  });

  it('says nothing when they came with the page, for a file, and without headers', async () => {
    expect(await renderVerifyPage(data({ version: 1, headersSource: 'browser' }), { artifacts })).not.toContain('separate request');
    expect(await renderVerifyPage(data({ version: 1, method: 'fetch' }), { artifacts })).not.toContain('separate request');
    expect(await renderVerifyPage(data({ version: 1 }), { artifacts: { html: artifacts.html } })).not.toContain('separate request');
  });
});

describe('verify page script -- consent walls (backlog #104, #47)', () => {
  it('says the capture accepted cookies when the banner offered no way to decline', async () => {
    const out = await renderVerifyPage({
      verified: true,
      capture: { id: TEST_ID, completedAt: '2026-11-26T10:00:00.000Z', renderQuality: 'full' },
      signing: {},
      checks: PASSING_CHECKS,
      captureSettings: { version: 1, consent: { library: 'wrl-consent-wall', action: 'acceptAll', route: 'accept', result: 'accepted', button: 'Agree' } },
    });
    expect(out).toContain('<span class="sr-only">note:</span><div class="check-body"><div class="check-label" data-check-label="consentHandling">Cookie consent handled</div>');
    expect(out).toContain('The cookie consent banner offered no way to decline, so the capture accepted it. The page shows what a visitor who accepts cookies sees.');
    expect(out).not.toContain('The capture dismissed a cookie consent banner');
  });

  it('passes the consent check when WRL declined a wall itself', async () => {
    const out = await renderVerifyPage({
      verified: true,
      capture: { id: TEST_ID, completedAt: '2026-11-26T10:00:00.000Z', renderQuality: 'full' },
      signing: {},
      checks: PASSING_CHECKS,
      captureSettings: { version: 1, consent: { library: 'wrl-consent-wall', action: 'optOut', route: 'settings', result: 'success', button: 'Save choices' } },
    });
    expect(out).toContain('<span class="sr-only">pass:</span><div class="check-body"><div class="check-label" data-check-label="consentHandling">Cookie consent handled</div>');
    expect(out).toContain('The capture dismissed a cookie consent banner to reveal the page content.');
  });
});

describe('verify page script -- fetch capture (backlog #58)', () => {
  it('shows a section with the fetched file instead of a screenshot', async () => {
    const out = await renderVerifyPage({
      verified: true,
      capture: { id: TEST_ID, completedAt: '2026-11-26T10:00:00.000Z', renderQuality: 'full' },
      signing: {},
      checks: PASSING_CHECKS,
      captureSettings: { version: 1, method: 'fetch' },
    }, {
      artifacts: { resource: `https://worker.test/v1/captures/${TEST_ID}/artifacts/resource` },
      render: { httpStatus: 200, contentType: 'application/pdf', bytes: 12 },
    });
    expect(out).toContain('<h2>Fetched file</h2>');
    expect(out).toContain('id="resource-link"');
    expect(out).not.toContain('<h2>Screenshot</h2>');
  });
});

describe('verify page script -- viewport (backlog #66)', () => {
  it('names the viewport in the capture details', async () => {
    const out = await renderVerifyPage({
      verified: true,
      capture: { id: TEST_ID, completedAt: '2026-11-26T10:00:00.000Z', renderQuality: 'full' },
      signing: {},
      checks: PASSING_CHECKS,
      captureSettings: { version: 1, viewport: { width: 390, height: 844 } },
    });
    expect(out).toContain('<div class="crypto-label">Viewport</div><div class="crypto-value">390 x 844 CSS pixels</div>');
  });

  it('shows nothing for values that are not whole numbers', async () => {
    const out = await renderVerifyPage({
      verified: true,
      capture: { id: TEST_ID, completedAt: '2026-11-26T10:00:00.000Z', renderQuality: 'full' },
      signing: {},
      checks: PASSING_CHECKS,
      captureSettings: { version: 1, viewport: { width: '<img src=x>', height: 844 } },
    });
    expect(out).not.toContain('Viewport');
    expect(out).not.toContain('<img src=x>');
  });
});

describe('verify page script -- final address (phase 0291)', () => {
  const verifyData = {
    verified: true,
    capture: { id: TEST_ID, url: 'https://example.com/blog', completedAt: '2026-12-24T10:00:00.000Z', renderQuality: 'full' },
    signing: {},
    checks: PASSING_CHECKS,
    captureSettings: { version: 1, viewport: { width: 1280, height: 720 } },
  };

  it('has a row for where a redirect ended, without writing the address into the markup', async () => {
    const out = await renderVerifyPage(verifyData, {
      render: { httpStatus: 200, finalUrl: 'https://example.com/<img src=x>' },
    });
    expect(out).toContain('<div class="crypto-label">Final address</div><div class="crypto-value" id="final-address-value"></div>');
    expect(out).not.toContain('<img src=x>');
  });

  it('has no row when the page is at the requested URL', async () => {
    const out = await renderVerifyPage(verifyData, { render: { httpStatus: 200 } });
    expect(out).toContain('Viewport');
    expect(out).not.toContain('Final address');
  });

  it('has no row for a value that is not a web address', async () => {
    const out = await renderVerifyPage(verifyData, { render: { httpStatus: 200, finalUrl: 'javascript:alert(1)' } });
    expect(out).not.toContain('Final address');
  });
});

describe('verify page script -- who confirmed the time (phase 0341)', () => {
  const STANDARD = { genTime: '2026-12-24T14:19:57.000Z', tsa: 'http://timestamp.digicert.com' };
  const QUALIFIED = { genTime: '2026-12-26T09:05:00.000Z', tsa: 'https://timestamp.sectigo.com/qualified' };
  const page = async (stamps, checks) => {
    const elements = Object.fromEntries(['time-standard', 'time-qualified', 'tsa-name-value', 'tsa-time-value', 'qtsa-name-value', 'qtsa-time-value'].map((id) => [id, {}]));
    const out = await renderVerifyPage({
      verified: true,
      capture: { id: TEST_ID, url: 'https://example.com/', completedAt: '2026-12-24T14:19:57.700Z', renderQuality: 'full' },
      signing: { bundleHash: `sha256:${'a'.repeat(64)}`, ...stamps },
      checks: [...PASSING_CHECKS, ...checks],
    }, null, elements);
    return { out, text: (id) => elements[id].textContent, has: (id) => out.includes(`id="${id}"`) };
  };
  const pass = (name) => ({ name, status: 'pass' });

  it('names both authorities with their times, in the check and in the details', async () => {
    const { out, text, has } = await page({ timestamp: STANDARD, qualifiedTimestamp: QUALIFIED }, [pass('timestamp'), pass('qualifiedTimestamp')]);
    expect(out).toContain('Two independent authorities');
    for (const id of ['time-standard', 'time-qualified', 'tsa-name-value', 'tsa-time-value', 'qtsa-name-value', 'qtsa-time-value']) expect(has(id), id).toBe(true);
    expect(text('time-standard')).toMatch(/^Timestamp: timestamp\.digicert\.com, .*24/);
    expect(text('time-qualified')).toMatch(/^Qualified timestamp: timestamp\.sectigo\.com, .*26/);
    expect(text('qtsa-name-value')).toBe(QUALIFIED.tsa);
    expect(text('qtsa-time-value')).toMatch(/26/);
    expect(out).toContain('Qualified timestamp authority (eIDAS)');
  });

  it('names one when there is one', async () => {
    const standard = await page({ timestamp: STANDARD }, [pass('timestamp')]);
    expect(standard.out).toContain('An independent timestamp authority recorded the time of capture (RFC 3161).');
    expect([standard.has('time-standard'), standard.has('time-qualified'), standard.has('qtsa-name-value')]).toEqual([true, false, false]);

    const qualified = await page({ qualifiedTimestamp: QUALIFIED }, [{ name: 'timestamp', status: 'skip' }, pass('qualifiedTimestamp')]);
    expect(qualified.out).toContain('Qualified electronic timestamp');
    expect([qualified.has('time-standard'), qualified.has('time-qualified'), qualified.has('tsa-name-value')]).toEqual([false, true, false]);
  });

  it('names none without a timestamp', async () => {
    const { has, out } = await page({}, [{ name: 'timestamp', status: 'skip' }]);
    expect([has('time-standard'), has('time-qualified')]).toEqual([false, false]);
    // A check that was not done, unlike the notes about the page
    expect(out).toContain('<span class="sr-only">skip:</span><div class="check-body"><div class="check-label" data-check-label="timeVerification">');
  });

  it('writes nothing from the bundle into the markup', async () => {
    const { out } = await page({ timestamp: { ...STANDARD, tsa: '<img src=x>' } }, [pass('timestamp')]);
    expect(out).not.toContain('<img src=x>');
  });
});

describe('verify page script -- clipped screenshot', () => {
  it('captions a screenshot that covers only the top of the page', async () => {
    const out = await renderVerifyPage({
      verified: true,
      capture: { id: TEST_ID, completedAt: '2026-11-14T10:00:00.000Z', renderQuality: 'full' },
      signing: {},
      checks: PASSING_CHECKS,
    }, {
      artifacts: { screenshot: 'https://worker.test/v1/captures/' + TEST_ID + '/artifacts/screenshot' },
      render: { pageHeight: 21860, screenshotHeight: 8000, screenshotClipped: true },
    });
    expect(out).toContain('id="screenshot-clip-note"');
    expect(out).toContain('Shows the top 8,000 px of a 21,860 px page. The HTML in the bundle has the whole page.');
  });
});

describe('verify page script -- overlays and paywall signals (#51)', () => {
  const page = (render) => renderVerifyPage({
    verified: true,
    capture: { id: TEST_ID, completedAt: '2026-11-26T10:00:00.000Z', renderQuality: 'full' },
    signing: {},
    checks: PASSING_CHECKS,
  }, {
    artifacts: { screenshot: 'https://worker.test/v1/captures/' + TEST_ID + '/artifacts/screenshot' },
    render,
  });

  it('captions a screenshot that fixed elements covered by 30% or more', async () => {
    const out = await page({ overlayCoverage: 0.58, paywallSignals: [] });
    expect(out).toContain('id="screenshot-overlay-note"');
    expect(out).toContain('Elements fixed to the window, such as a popup, covered 58% of it when the screenshot was taken. WRL did not close them.');
    expect(out).not.toContain('Paywall');
  });

  it('says what WRL pressed at a popup (phase 0331)', async () => {
    const note = async (popup) => (await page({ overlayCoverage: 1, popup })).match(/id="screenshot-overlay-note">([^<]*)</)[1];
    expect(await note({ pressed: 'Escape', closed: true, screenshotHeight: 8000 })).toContain('when the screenshot was taken. WRL then pressed Escape, and another screenshot shows the page without them.');
    expect(await note({ pressed: 'Escape', closed: true })).toContain('WRL then pressed Escape, which closed them, but has no screenshot of that.');
    expect(await note({ pressed: 'Escape', closed: false })).toContain('WRL then pressed Escape, which did not close them.');
  });

  it('adds no caption below 30%', async () => {
    const out = await page({ overlayCoverage: 0.1, paywallSignals: [] });
    expect(out).not.toContain('id="screenshot-overlay-note"');
  });

  it('lists the paywall signals as a check', async () => {
    const out = await page({ overlayCoverage: 0, paywallSignals: ['isAccessibleForFree', 'piano', 'paywall-element'] });
    expect(out).toContain('Paywall');
    expect(out).toContain('The page showed signs of a paywall: schema.org isAccessibleForFree false, a Piano paywall, an element named paywall. The capture shows what a visitor without a subscription saw.');
  });
});

describe('verify page script -- pages that ask for a login (phase 0307)', () => {
  const page = (render, consent) => renderVerifyPage({
    verified: true,
    capture: { id: TEST_ID, completedAt: '2026-12-26T10:00:00.000Z', renderQuality: 'full' },
    signing: {},
    checks: PASSING_CHECKS,
    ...(consent ? { captureSettings: { version: 1, consent } } : {}),
  }, {
    artifacts: { screenshot: 'https://worker.test/v1/captures/' + TEST_ID + '/artifacts/screenshot' },
    render,
  });

  it('names a login dialog or a login form as what the visitor sees', async () => {
    const dialog = await page({ loginWall: 'dialog' });
    expect(dialog).toContain('<span class="sr-only">note:</span><div class="check-body"><div class="check-label" data-check-label="loginWall">Login</div>');
    expect(dialog).toContain('A login dialog was open over the page. WRL does not sign in and did not close it, so the capture shows what a visitor without an account sees first.');
    expect(await page({ loginWall: 'form' })).toContain('The page is a login form. WRL does not sign in, so the capture shows what a visitor without an account sees.');
  });

  it('says nothing otherwise', async () => {
    expect(await page({ loginWall: 'none' })).not.toContain('data-check-label="loginWall"');
    expect(await page({})).not.toContain('data-check-label="loginWall"');
  });

  it('says that a pay wall followed the refusal of cookies', async () => {
    const out = await page({ overlayCoverage: 1 }, { library: 'wrl-consent-wall', action: 'optOut', route: 'settings', result: 'paywall', button: 'SAVE' });
    expect(out).toContain('<span class="sr-only">note:</span><div class="check-body"><div class="check-label" data-check-label="consentHandling">');
    expect(out).toContain('The capture declined cookies, and the site then covered the page with an offer to subscribe.');
    expect(out).not.toContain('The capture dismissed a cookie consent banner');
  });
});

describe('verify page script -- another screenshot in place of the last one (phase 0308)', () => {
  const page = (render, consent) => renderVerifyPage({
    verified: true,
    capture: { id: TEST_ID, completedAt: '2026-12-26T10:00:00.000Z', renderQuality: 'partial' },
    signing: {},
    checks: PASSING_CHECKS,
    ...(consent ? { captureSettings: { version: 1, consent } } : {}),
  }, {
    artifacts: { screenshot: 'https://worker.test/v1/captures/' + TEST_ID + '/artifacts/screenshot' },
    render,
  });
  const ACCEPTED = { library: 'wrl-consent-wall', action: 'acceptAll', route: 'accept', result: 'accepted', button: 'Agree' };

  it('says that the browser could only take the visible window', async () => {
    const out = await page({ screenshotFallback: 'window', screenshotClipped: true, screenshotHeight: 720, pageHeight: 5000 });
    expect(out).toContain('The browser could not take a screenshot of the whole page, so this one shows only the part that was in the window.');
    expect(out).toContain('Shows the top 720 px of a 5,000 px page. The HTML in the bundle has the whole page.');
  });

  it('gives no page height when the page did not say it', async () => {
    const out = await page({ screenshotFallback: 'window', screenshotClipped: true, screenshotHeight: 720 });
    expect(out).toContain('Shows the top 720 px of the page. The HTML in the bundle has the whole page.');
    expect(out).not.toContain('NaN');
  });

  it('says that the screenshot and the HTML are from before the banner was answered', async () => {
    const out = await page({ screenshotFallback: 'earlier' }, ACCEPTED);
    expect(out).toContain('The page stopped answering after the cookie banner was gone, so the screenshot and the HTML are from the moment before.');
    expect(out).toContain('The cookie consent banner offered no way to decline, so the capture accepted it. The screenshot and the HTML are from before that.');
    // Nothing may say that this is the page after the choice
    expect(out).not.toContain('The page shows what a visitor who accepts cookies sees');
    expect(out).not.toContain('Page after accepting cookie consent');
    expect(out).not.toContain('after accepting cookie consent');
  });

  it('says the same after a banner that was declined', async () => {
    const out = await page({ screenshotFallback: 'earlier' }, { library: '@duckduckgo/autoconsent', action: 'optOut', result: 'success' });
    expect(out).toContain('The capture declined the cookie consent banner. The screenshot and the HTML are from before that.');
    expect(out).not.toContain('to reveal the page content');
    expect(out).not.toContain('after cookie consent dismissal');
  });

  it('says that the page changed when there was no banner', async () => {
    const out = await page({ screenshotFallback: 'earlier' });
    expect(out).toContain('The page changed and then stopped answering, so the screenshot and the HTML are from the moment before.');
  });
});

describe('verify page script -- blank part of the screenshot (phase 0329)', () => {
  const page = (render) => renderVerifyPage({
    verified: true,
    capture: { id: TEST_ID, completedAt: '2026-12-26T10:00:00.000Z', renderQuality: 'partial' },
    signing: {},
    checks: PASSING_CHECKS,
  }, {
    artifacts: { screenshot: 'https://worker.test/v1/captures/' + TEST_ID + '/artifacts/screenshot' },
    render,
  });

  it('says where nothing is drawn, next to the checks and under the screenshot', async () => {
    const out = await page({ screenshotBlank: [{ from: 752, to: 6361 }] });
    expect(out).toContain('id="screenshot-blank-note"');
    expect(out).toContain('The screenshot is blank from 752 to 6,361 px, although the page has text there. The HTML has that text.');
    expect(out).toContain('Part of the screenshot is blank. The HTML has the whole page.');
  });

  it('names every blank part, as numbers only', async () => {
    const out = await page({ screenshotBlank: [{ from: 752, to: 2000 }, { from: 3000, to: '<b>4000</b>' }, { from: 5000, to: 7000 }] });
    expect(out).toContain('The screenshot is blank from 752 to 2,000 px and from 5,000 to 7,000 px, although');
    expect(out).not.toContain('<b>');
  });
});

describe('verify page script -- page that scrolls inside a box (phase 0373)', () => {
  const page = (render) => renderVerifyPage({
    verified: true,
    capture: { id: TEST_ID, completedAt: '2026-12-26T10:00:00.000Z', renderQuality: 'full' },
    signing: {},
    checks: PASSING_CHECKS,
  }, {
    artifacts: { screenshot: 'https://worker.test/v1/captures/' + TEST_ID + '/artifacts/screenshot' },
    render,
  });

  it('says under the screenshot how much of the box it shows', async () => {
    const out = await page({ scrollBox: { shown: 612, height: 2575 } });
    expect(out).toContain('id="screenshot-box-note"');
    expect(out).toContain('The page has a box that scrolls, and the screenshot shows 612 of the 2,575 px in it. The HTML has the rest if the page had loaded it.');
  });

  it('says nothing without whole numbers', async () => {
    const out = await page({ scrollBox: { shown: 612, height: '<b>2575</b>' } });
    expect(out).not.toContain('id="screenshot-box-note"');
    expect(out).not.toContain('<b>');
  });
});

describe('verify page script -- further screenshots of a long page (phase 0330)', () => {
  const page = (render, moreScreenshots) => renderVerifyPage({
    verified: true,
    capture: { id: TEST_ID, completedAt: '2026-12-26T10:00:00.000Z', renderQuality: 'full' },
    signing: {},
    checks: PASSING_CHECKS,
  }, {
    artifacts: { screenshot: 'https://worker.test/v1/captures/' + TEST_ID + '/artifacts/screenshot', moreScreenshots },
    render,
  });

  it('has a place for them below the first, and says how far they all reach', async () => {
    const out = await page({ pageHeight: 50060, screenshotHeight: 40000, screenshotClipped: true }, [
      { url: 'https://worker.test/v1/captures/' + TEST_ID + '/artifacts/screenshot-2', from: 8000, to: 16000 },
    ]);
    expect(out.indexOf('id="screenshot-more-wrap"')).toBeGreaterThan(out.indexOf('id="screenshot-wrap"'));
    expect(out).toContain('Shows the top 40,000 px of a 50,060 px page');
  });
});

describe('verify page script -- requests held back during the screenshot', () => {
  it('captions a screenshot taken while WRL held requests back', async () => {
    const out = await renderVerifyPage({
      verified: true,
      capture: { id: TEST_ID, completedAt: '2026-11-25T10:00:00.000Z', renderQuality: 'full' },
      signing: {},
      checks: PASSING_CHECKS,
    }, {
      artifacts: { screenshot: 'https://worker.test/v1/captures/' + TEST_ID + '/artifacts/screenshot' },
      render: { requestsHeldBack: 236 },
    });
    expect(out).toContain('id="screenshot-held-note"');
    expect(out).toContain('WRL held back 236 requests the page started while the screenshot was taken, mostly ads. An ad slot that would only have filled then is empty here.');
  });

  it('adds no caption when nothing was held back', async () => {
    const out = await renderVerifyPage({
      verified: true,
      capture: { id: TEST_ID, completedAt: '2026-11-25T10:00:00.000Z', renderQuality: 'full' },
      signing: {},
      checks: PASSING_CHECKS,
    }, {
      artifacts: { screenshot: 'https://worker.test/v1/captures/' + TEST_ID + '/artifacts/screenshot' },
      render: { requestsHeldBack: 0 },
    });
    expect(out).not.toContain('id="screenshot-held-note"');
  });
});

describe('verify page script -- resolution of the screenshot (phase 0375)', () => {
  it.each([[1, true], [undefined, false]])('screenshotScale %s', async (screenshotScale, said) => {
    const out = await renderVerifyPage({
      verified: true,
      capture: { id: TEST_ID, completedAt: '2026-12-26T10:00:00.000Z', renderQuality: 'full' },
      signing: {},
      checks: PASSING_CHECKS,
    }, {
      artifacts: { screenshot: 'https://worker.test/v1/captures/' + TEST_ID + '/artifacts/screenshot' },
      render: { screenshotScale },
    });
    expect(out.includes('The screenshot has one pixel per CSS pixel instead of two. WRL takes it like that when the larger one is too much for its browser, and when it tries a page again.')).toBe(said);
  });
});

describe('verify page script -- the two hashes (phase 0326)', () => {
  const verifyData = {
    verified: true,
    capture: { id: TEST_ID, completedAt: '2026-12-25T10:00:00.000Z', renderQuality: 'full' },
    signing: { bundleHash: 'sha256:' + 'a'.repeat(64) },
    checks: PASSING_CHECKS,
  };

  it('calls the signed hash the manifest hash and shows the SHA-256 of the file next to it', async () => {
    const out = await renderVerifyPage(verifyData, { artifacts: {}, wacz: { sha256: 'sha256:' + 'd'.repeat(64) } });
    expect(out).toContain('>Manifest hash</div>');
    expect(out).not.toContain('>Bundle hash</div>');
    expect(out).toContain('>SHA-256 of the WACZ file</div>');
    expect(out).toContain('id="file-hash-value"');
  });

  it('leaves the file hash out when the capture has none', async () => {
    expect(await renderVerifyPage(verifyData, { artifacts: {} })).not.toContain('id="file-hash-value"');
  });
});
