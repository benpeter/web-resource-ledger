// tva
import { SELF } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { htmlDashboard } from '../src/ui/ui-shell.js';
import { AUTH_JS } from '../src/ui/ui-auth.js';
import { SUBMIT_VIEW_JS } from '../src/ui/ui-submit.js';
import { DETAIL_VIEW_JS } from '../src/ui/ui-detail.js';
import { POLL_JS } from '../src/ui/ui-poll.js';
import { DESIGN_SYSTEM_CSS } from '../src/design-system.js';
import { UI_CSS } from '../src/ui/ui-css.js';
import { miniDocument } from './mini-dom.js';

// ---------------------------------------------------------------------------
// htmlDashboard() -- response headers
// ---------------------------------------------------------------------------

describe('htmlDashboard -- response headers', () => {
  it('returns a Response with status 200', () => {
    const res = htmlDashboard();
    expect(res).toBeInstanceOf(Response);
    expect(res.status).toBe(200);
  });

  it('Content-Type is text/html;charset=UTF-8', () => {
    const res = htmlDashboard();
    expect(res.headers.get('Content-Type')).toBe('text/html;charset=UTF-8');
  });

  it('Cache-Control is no-store', () => {
    const res = htmlDashboard();
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('CSP header is an exact match', () => {
    const res = htmlDashboard();
    const expected = "default-src 'none'; script-src 'unsafe-inline' https://js.stripe.com https://*.js.stripe.com https://checkout.stripe.com; style-src 'unsafe-inline'; img-src 'self' https://*.stripe.com; connect-src 'self' https://api.stripe.com https://checkout.stripe.com; frame-src https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com https://checkout.stripe.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
    expect(res.headers.get('Content-Security-Policy')).toBe(expected);
  });
});

// ---------------------------------------------------------------------------
// htmlDashboard() -- HTML structure
// ---------------------------------------------------------------------------

describe('htmlDashboard -- HTML structure', () => {
  it('contains <!DOCTYPE html>', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('<!DOCTYPE html>');
  });

  it('contains <html lang="en">', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('<html lang="en">');
  });

  it('contains viewport meta tag', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('name="viewport"');
  });

  it('contains <div id="app">', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('<div id="app">');
  });

  it('contains <noscript> fallback', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('<noscript>');
    expect(html).toContain('JavaScript Required');
  });
});

// ---------------------------------------------------------------------------
// htmlDashboard() -- design system tokens
// ---------------------------------------------------------------------------

describe('htmlDashboard -- design system tokens', () => {
  it('includes --color-text token definition', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('--color-text:');
  });

  it('includes --color-primary token definition', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('--color-primary:');
  });

  it('includes --font-sans token definition', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('--font-sans:');
  });

  it('includes --space-4 token definition', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('--space-4:');
  });

  it('includes --radius-md token definition', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('--radius-md:');
  });
});

// ---------------------------------------------------------------------------
// htmlDashboard() -- no external resources
// ---------------------------------------------------------------------------

describe('htmlDashboard -- no external resources', () => {
  it('does not contain <script src=', async () => {
    const html = await htmlDashboard().text();
    expect(html).not.toContain('<script src=');
  });

  it('does not contain <link rel="stylesheet" href=', async () => {
    const html = await htmlDashboard().text();
    expect(html).not.toContain('<link rel="stylesheet" href=');
  });
});

// ---------------------------------------------------------------------------
// htmlDashboard() -- auth gate markup
// ---------------------------------------------------------------------------

describe('htmlDashboard -- auth gate markup', () => {
  it('contains renderAuthGate function', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('renderAuthGate');
  });

  it('contains auth-key-input (password input)', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('auth-key-input');
  });

  it('contains Connect button text', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain("'Connect'");
  });
});

// ---------------------------------------------------------------------------
// htmlDashboard() -- view function markers
// ---------------------------------------------------------------------------

describe('htmlDashboard -- view function markers', () => {
  it('contains renderCaptures function', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('function renderCaptures');
  });

  it('contains mountCaptures function', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('function mountCaptures');
  });

  it('contains renderDetail function', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('function renderDetail');
  });

  it('contains mountDetail function', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('function mountDetail');
  });

  it('shows the status the site answered with in the capture details', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain("addDataRow(grid, 'HTTP Status'");
  });

  it('shows where a redirect ended in the capture details', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain("addDataRow(grid, 'Final Address'");
  });

  it('shows where the capture was made from in the capture details', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain("addDataRow(grid, 'Captured From'");
    expect(html).toContain('(Cloudflare data center)');
  });

  it('shows the redirects and the browser in the capture details (phase 0343)', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('function pageLoad_rows(');
    expect(html).toContain('pageLoad_rows(data.captureSettings)');
  });
});

// ---------------------------------------------------------------------------
// Security -- no innerHTML with variable data
// ---------------------------------------------------------------------------

describe('security -- innerHTML usage', () => {
  // Extract all innerHTML assignment RHS expressions from a JS string.
  // Matches:  someEl.innerHTML = <rhs>;
  function innerHtmlAssignments(source) {
    const matches = [];
    const re = /\.innerHTML\s*=\s*([^;]+)/g;
    let m;
    while ((m = re.exec(source)) !== null) {
      matches.push(m[1].trim());
    }
    return matches;
  }

  it('AUTH_JS: innerHTML only assigned the empty string', () => {
    const assignments = innerHtmlAssignments(AUTH_JS);
    for (const rhs of assignments) {
      expect(rhs, `innerHTML assignment "${rhs}" uses variable data`).toMatch(/^(?:''|"")$/);
    }
  });

  it('SUBMIT_VIEW_JS: innerHTML only assigned the empty string', () => {
    const assignments = innerHtmlAssignments(SUBMIT_VIEW_JS);
    for (const rhs of assignments) {
      expect(rhs, `innerHTML assignment "${rhs}" uses variable data`).toMatch(/^(?:''|"")$/);
    }
  });

  it('DETAIL_VIEW_JS: innerHTML only assigned the empty string', () => {
    const assignments = innerHtmlAssignments(DETAIL_VIEW_JS);
    for (const rhs of assignments) {
      expect(rhs, `innerHTML assignment "${rhs}" uses variable data`).toMatch(/^(?:''|"")$/);
    }
  });

  it('POLL_JS: does not use innerHTML at all', () => {
    expect(POLL_JS).not.toContain('innerHTML');
  });
});

// ---------------------------------------------------------------------------
// Polling module guards (via POLL_JS exported string)
// ---------------------------------------------------------------------------

describe('ui-poll.js -- polling guards', () => {
  it('uses setTimeout for scheduling polls', () => {
    expect(POLL_JS).toContain('setTimeout');
  });

  it('does not use setInterval for the poll loop', () => {
    expect(POLL_JS).not.toContain('setInterval');
  });

  it('references Retry-After header', () => {
    expect(POLL_JS).toContain('Retry-After');
  });

  it('references visibilityState for tab visibility pausing', () => {
    expect(POLL_JS).toContain('visibilityState');
  });

  it('defines a 120000ms (120-second) timeout constant', () => {
    expect(POLL_JS).toContain('120000');
  });
});

// ---------------------------------------------------------------------------
// GET /ui route -- SELF.fetch() integration tests
// ---------------------------------------------------------------------------

describe('GET /ui', () => {
  it('returns 200', async () => {
    const res = await SELF.fetch('https://worker.test/ui');
    expect(res.status).toBe(200);
  });

  it('Content-Type is text/html;charset=UTF-8', async () => {
    const res = await SELF.fetch('https://worker.test/ui');
    expect(res.headers.get('Content-Type')).toBe('text/html;charset=UTF-8');
  });

  it('Cache-Control is no-store', async () => {
    const res = await SELF.fetch('https://worker.test/ui');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('CSP header is exact', async () => {
    const res = await SELF.fetch('https://worker.test/ui');
    const expected = "default-src 'none'; script-src 'unsafe-inline' https://js.stripe.com https://*.js.stripe.com https://checkout.stripe.com; style-src 'unsafe-inline'; img-src 'self' https://*.stripe.com; connect-src 'self' https://api.stripe.com https://checkout.stripe.com; frame-src https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com https://checkout.stripe.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
    expect(res.headers.get('Content-Security-Policy')).toBe(expected);
  });

  it('response body is HTML', async () => {
    const res = await SELF.fetch('https://worker.test/ui');
    const html = await res.text();
    expect(html).toContain('<!DOCTYPE html>');
  });
});

// ---------------------------------------------------------------------------
// Non-GET methods on /ui
// ---------------------------------------------------------------------------

describe('POST /ui and other methods', () => {
  it('POST /ui does not return 200', async () => {
    const res = await SELF.fetch('https://worker.test/ui', { method: 'POST' });
    // The router should not serve the dashboard for non-GET requests.
    expect(res.status).not.toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Regression: Fix A -- design token sync (#211)
// ---------------------------------------------------------------------------

describe('design system -- color-text-muted token sync', () => {
  it('DESIGN_SYSTEM_CSS contains #595550 for --color-text-muted', () => {
    expect(DESIGN_SYSTEM_CSS).toContain('--color-text-muted: #595550');
  });

  it('UI_CSS does not hardcode the old muted value #6e6a66', () => {
    expect(UI_CSS).not.toContain('#6e6a66');
  });

  it('DESIGN_SYSTEM_CSS and AUTH_JS agree on --color-text-muted value', () => {
    // Both the CSS file and the JS export must contain the same token value.
    expect(DESIGN_SYSTEM_CSS).toContain('#595550');
    expect(AUTH_JS).not.toContain('#6e6a66');
  });
});

// ---------------------------------------------------------------------------
// Regression: Fix C -- docs link in nav (#210)
// ---------------------------------------------------------------------------

describe('AUTH_JS -- docs link in nav', () => {
  it('contains docs.webresourceledger.com', () => {
    expect(AUTH_JS).toContain('docs.webresourceledger.com');
  });

  it('contains screen reader text "(opens in new tab)"', () => {
    expect(AUTH_JS).toContain('(opens in new tab)');
  });

  it('uses nav-link--external class', () => {
    expect(AUTH_JS).toContain('nav-link--external');
  });

  it('UI_CSS contains .nav-link--external rule', () => {
    expect(UI_CSS).toContain('.nav-link--external');
  });

  it('UI_CSS contains .sr-only utility class', () => {
    expect(UI_CSS).toContain('.sr-only');
  });
});

// ---------------------------------------------------------------------------
// Regression: the address changes while the page still checks the sign-in
// ---------------------------------------------------------------------------

describe('DETAIL_VIEW_JS -- the two forms for federal courts (phases 0326 and 0381)', () => {
  it('offers a form for the person who ordered the capture and one for another qualified person', () => {
    expect(DETAIL_VIEW_JS).toContain("'?form=requester'");
    expect(DETAIL_VIEW_JS).toContain("'?form=qualified-person'");
    expect(DETAIL_VIEW_JS).toContain('Two forms for federal courts in the United States (PDF). Someone on your side signs, not WRL. Have a lawyer read a form before it is signed.');
    expect(DETAIL_VIEW_JS).toContain("'Declaration of the person who ordered the capture'");
    expect(DETAIL_VIEW_JS).toContain("'Certification by a qualified person'");
  });
});

describe('htmlDashboard -- a new address before the signed-in view is there', () => {
  /** The whole script of the page on a small DOM. session: what /auth/session answers, once released. */
  async function boot(session, hash) {
    const document = miniDocument();
    document.body.textContent = '';
    const app = document.createElement('div');
    app.id = 'app';
    document.body.appendChild(app);
    const listeners = {};
    const location = { hash, search: '', pathname: '/ui', replace(to) { this.hash = to; } };
    let release;
    const answer = new Promise((resolve) => { release = () => resolve({ ok: true, status: 200, json: async () => session }); });
    const requests = [];
    const fetchStub = (path) => {
      requests.push(path);
      return path === '/auth/session' ? answer : new Promise(() => {});
    };
    const script = (await htmlDashboard().text()).split('<script>')[1].split('</script>')[0];
    // eslint-disable-next-line no-new-func
    new Function('document', 'window', 'location', 'history', 'sessionStorage', 'fetch', 'setTimeout', 'setInterval', script)(
      document, { addEventListener: (type, fn) => { listeners[type] = fn; } }, location, { replaceState() {} },
      { getItem: () => null }, fetchStub, () => 0, () => 0,
    );
    return {
      app, requests, location,
      go(to) { location.hash = to; listeners.hashchange(); },
      async signIn() { release(); for (let i = 0; i < 10; i++) await Promise.resolve(); },
    };
  }

  const user = { login: 'ada', tenantId: 't1', tosAcceptedAt: '2026-12-01T00:00:00.000Z' };

  it('waits for the sign-in and then opens the new address', async () => {
    const page = await boot({ authenticated: true, user }, '#/captures');
    expect(() => page.go('#/cases')).not.toThrow();
    expect(page.requests).toEqual(['/auth/session']);
    await page.signIn();
    expect(page.app.querySelector('h1').textContent).toBe('Cases');
    page.go('#/cases/new');
    expect(page.app.querySelector('h1').textContent).toBe('New case');
  });

  it('leaves the terms page alone', async () => {
    const page = await boot({ authenticated: true, user: { ...user, tosAcceptedAt: null } }, '#/captures');
    await page.signIn();
    const terms = page.app.textContent;
    expect(() => page.go('#/cases')).not.toThrow();
    expect(page.app.textContent).toBe(terms);
  });
});

// ---------------------------------------------------------------------------
// The sign-in check gets no answer: that is no reason to ask for a sign-in (phase 0319)
// ---------------------------------------------------------------------------

describe('htmlDashboard -- a sign-in check without an answer', () => {
  const user = { githubLogin: 'ada', tenantId: 't1', tosAcceptedAt: '2026-12-01T00:00:00.000Z' };
  // The body of a real Response arrives in a later task
  const settle = async () => { for (let i = 0; i < 3; i++) await new Promise((resolve) => { setTimeout(resolve, 0); }); };

  /** The whole script on a small DOM. answers: one per request of a path, the last one stays. */
  async function boot(answers, { apiKey = null, hash = '#/captures', search = '' } = {}) {
    const document = miniDocument();
    document.body.textContent = '';
    const app = document.createElement('div');
    app.id = 'app';
    document.body.appendChild(app);
    const timers = [];
    const requests = [];
    const fetchStub = (path) => {
      requests.push(path);
      const list = answers[path];
      if (!list) return new Promise(() => {});
      const answer = list.length > 1 ? list.shift() : list[0];
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer.clone());
    };
    const script = (await htmlDashboard().text()).split('<script>')[1].split('</script>')[0];
    // eslint-disable-next-line no-new-func
    new Function('document', 'window', 'location', 'history', 'sessionStorage', 'fetch', 'setTimeout', 'setInterval', 'clearInterval', script)(
      document, { addEventListener() {} }, { hash, search, pathname: '/ui', replace(to) { this.hash = to; } }, { replaceState() {} },
      { getItem: () => apiKey }, fetchStub, () => 0,
      (fn) => timers.push(fn), (id) => { timers[id - 1] = null; },
    );
    await settle();
    return {
      app, document,
      checks: () => requests.filter((path) => path === '/auth/session').length,
      requests,
      async seconds(n) { for (let i = 0; i < n; i++) { for (const tick of [...timers]) tick?.(); await settle(); } },
      button: (text) => app.querySelectorAll('button').find((b) => b.textContent === text),
      settle,
    };
  }

  const ok = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const status = (code, headers = {}) => new Response('{}', { status: code, headers });
  const signedIn = ok({ authenticated: true, user });

  it('waits the time of a 429, says so, and opens the page then', async () => {
    const page = await boot({ '/auth/session': [status(429, { 'Retry-After': '12' }), signedIn] }, { hash: '#/cases' });
    expect(page.app.textContent).toContain('Too many requests come from your network right now.');
    expect(page.app.textContent).toContain('Trying again in 12 seconds.');
    expect(page.app.textContent).not.toContain('Sign in');
    expect(page.app.querySelector('[role="status"]')).not.toBeNull();
    await page.seconds(11);
    expect(page.app.textContent).toContain('Trying again in 1 second.');
    expect(page.checks()).toBe(1);
    await page.seconds(1);
    expect(page.checks()).toBe(2);
    expect(page.app.querySelector('h1').textContent).toBe('Cases');
  });

  it.each([
    ['a server error', status(503), 'WRL has a problem right now (HTTP 503).'],
    ['a network error', new TypeError('Failed to fetch'), "WRL can't be reached. Check your internet connection."],
  ])('tries again after %s, later each time, and at once on the button', async (_, answer, text) => {
    const page = await boot({ '/auth/session': [answer] });
    expect(page.app.textContent).toContain(text);
    expect(page.app.textContent).toContain('Trying again in 5 seconds.');
    expect(page.app.textContent).not.toContain('Sign in');
    await page.seconds(5);
    expect(page.checks()).toBe(2);
    expect(page.app.textContent).toContain('Trying again in 10 seconds.');
    page.button('Try now').click();
    await page.settle();
    expect(page.checks()).toBe(3);
    // Only the newest wait counts down
    await page.seconds(1);
    expect(page.checks()).toBe(3);
  });

  it('shows the sign-in form when WRL says that nobody is signed in', async () => {
    const page = await boot({ '/auth/session': [ok({ authenticated: false })] });
    expect(page.app.textContent).toContain('Sign in with GitHub');
  });

  it('goes on with an API key that is there', async () => {
    const page = await boot({ '/auth/session': [status(429, { 'Retry-After': '60' })] }, { apiKey: 'wrl_live_x', hash: '#/cases' });
    expect(page.app.querySelector('h1').textContent).toBe('Cases');
  });

  it('says that you are still signed in when signing out fails', async () => {
    const page = await boot({ '/auth/session': [signedIn], '/auth/logout': [status(429), status(200)] }, { hash: '#/cases' });
    page.button('Sign out').click();
    await page.settle();
    expect(page.app.textContent).toContain('You are still signed in. Signing out failed (HTTP 429). Try again.');
    expect(page.app.textContent).not.toContain('Sign in with GitHub');
    page.button('Sign out').click();
    await page.settle();
    expect(page.app.textContent).toContain('Sign in with GitHub');
  });

  it('says so on the terms page too', async () => {
    const page = await boot({ '/auth/session': [ok({ authenticated: true, user: { ...user, tosAcceptedAt: null } })], '/auth/logout': [new TypeError('Failed to fetch')] });
    page.button('Cancel').click();
    await page.settle();
    expect(page.app.textContent).toContain('You are still signed in. Signing out failed. Try again.');
    expect(page.button('Cancel').disabled).toBe(false);
  });

  it('gets the first API key with a button after an error', async () => {
    const page = await boot({ '/auth/session': [signedIn], '/v1/account/first-key': [status(500), ok({ key: 'wrl_live_first' })] }, { search: '?flow=welcome' });
    expect(page.app.textContent).toContain('Could not load your API key (HTTP 500).');
    page.button('Try again').click();
    await page.settle();
    expect(page.app.querySelectorAll('input').map((i) => i.value)).toContain('wrl_live_first');
    expect(page.app.textContent).not.toContain('Could not load your API key');
  });
});
