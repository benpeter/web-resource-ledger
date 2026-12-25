// tva
// Auth gate, apiFetch wrapper, dual-auth boot, and session management.
// All functions are bundled as a JS string constant for inline use in the HTML shell.
//
// innerHTML usage note: innerHTML is used ONLY to clear the #app mount point
// (app.innerHTML = ''). No user-supplied or external content is ever inserted
// via innerHTML -- all dynamic content uses textContent and DOM construction.

export const AUTH_JS = `
// ---------------------------------------------------------------------------
// Auth constants
// ---------------------------------------------------------------------------

var AUTH_KEY = 'wrl_api_key';
var AUTH_SCOPES = 'wrl_api_key_scopes';
var FETCH_TIMEOUT_MS = 10000;

// Auth state -- set during boot
var _authMethod = null; // 'session' | 'apikey'
var _wrlUser = null;    // { githubLogin | email, displayName, tenantId, tosAcceptedAt, githubId }

// A button that is disabled while it works, or goes away, drops the focus. Puts it
// on el, unless the user has gone on to something else.
function focusBack(el) {
  var now = document.activeElement;
  if (!now || now === document.body) el.focus({ preventScroll: true });
}

// The scopes of the API key somebody signed in with; null: a session, or unknown
var _authScopes = null;

// What a key can't do is not offered (phase 0353). WRL checks it again.
function auth_canCapture() {
  return !_authScopes || _authScopes.indexOf('capture') !== -1;
}

// In the place of a form that captures
function auth_lookOnly() {
  var p = document.createElement('p');
  p.className = 'sites-empty';
  p.textContent = 'You can look at this account, but not capture. The API key you signed in with is for reading only.';
  return p;
}

function auth_forgetKey() {
  sessionStorage.removeItem(AUTH_KEY);
  sessionStorage.removeItem(AUTH_SCOPES);
  _authScopes = null;
}

// ---------------------------------------------------------------------------
// apiFetch: dual-mode auth, timeout, 401/429 handling
// ---------------------------------------------------------------------------

function apiFetch(path, options) {
  var opts = Object.assign({}, options);
  opts.headers = Object.assign({}, opts.headers);
  // A longer limit for one slow request, such as an HTML comparison (sites PR 43).
  var timeoutMs = opts.timeoutMs || FETCH_TIMEOUT_MS;
  delete opts.timeoutMs;
  // The view says itself what happens after a 429 (phase 0317).
  var own429 = opts.own429;
  delete opts.own429;

  if (_authMethod === 'session') {
    opts.credentials = 'same-origin';
    // CSRF header for mutations
    if (opts.method === 'POST' || opts.method === 'DELETE') {
      opts.headers['X-WRL-CSRF'] = '1';
    }
    // No Authorization header -- cookie sent automatically
  } else {
    var key = sessionStorage.getItem(AUTH_KEY);
    if (key) {
      opts.headers['Authorization'] = 'Bearer ' + key;
    }
  }

  var fetchPromise = fetch(path, opts);
  var timeoutPromise = new Promise(function(_, reject) {
    setTimeout(function() {
      reject(new TypeError('fetch_timeout'));
    }, timeoutMs);
  });

  return Promise.race([fetchPromise, timeoutPromise]).then(function(res) {
    if (res.status === 401) {
      if (_authMethod === 'session') {
        _authMethod = null;
        _wrlUser = null;
        renderLogin();
        mountLogin();
      } else {
        auth_forgetKey();
        renderLogin();
        mountLogin();
      }
      return res;
    }
    if (res.status === 429) {
      var retryAfter = res.headers.get('Retry-After') || '60';
      // A date is the reset of a used-up quota, which the view explains
      if (own429 || !/^[0-9]+$/.test(retryAfter)) return res;
      var secs = parseInt(retryAfter, 10) || 60;
      showGlobalError('Too many requests. Please wait ' + secs + ' second' + (secs !== 1 ? 's' : '') + ' and try again.');
      return res;
    }
    return res;
  });
}

// ---------------------------------------------------------------------------
// Auth gate rendering (API key path -- kept for backward compat)
// ---------------------------------------------------------------------------

function renderAuthGate() {
  renderLogin();
  mountLogin();
}

function showAuthError(errorEl, message) {
  errorEl.textContent = message;
  errorEl.style.display = '';
  errorEl.focus();
}

function handleAuthSubmit(input, btn, errorEl) {
  var key = input.value.trim();
  if (!key) {
    showAuthError(errorEl, 'API key is required.');
    return;
  }

  errorEl.style.display = 'none';
  btn.disabled = true;
  btn.textContent = 'Connecting...';

  var withKey = { headers: { 'Authorization': 'Bearer ' + key } };
  // Without the scopes the dashboard offers everything, as it did before
  var scopesPromise = fetch('/v1/account/usage', withKey).then(function(res) {
    return res.ok ? res.json() : {};
  }).catch(function() { return {}; });
  var fetchPromise = Promise.all([fetch('/v1/captures?limit=1', withKey), scopesPromise]);
  var timeoutPromise = new Promise(function(_, reject) {
    setTimeout(function() {
      reject(new TypeError('fetch_timeout'));
    }, FETCH_TIMEOUT_MS);
  });

  Promise.race([fetchPromise, timeoutPromise]).then(function(answers) {
    var res = answers[0];
    btn.disabled = false;
    btn.textContent = 'Connect';
    if (res.ok) {
      sessionStorage.setItem(AUTH_KEY, key);
      _authScopes = answers[1].keyScopes || null;
      if (_authScopes) sessionStorage.setItem(AUTH_SCOPES, _authScopes.join(','));
      _authMethod = 'apikey';
      renderAppShell();
    } else if (res.status === 401 || res.status === 403) {
      showAuthError(errorEl, 'Invalid API key. Check your key and try again.');
    } else {
      showAuthError(errorEl, 'Connection failed (HTTP ' + res.status + '). Try again.');
    }
  }).catch(function(err) {
    btn.disabled = false;
    btn.textContent = 'Connect';
    if (err && err.message === 'fetch_timeout') {
      showAuthError(errorEl, 'Connection timed out. Check your network and try again.');
    } else {
      showAuthError(errorEl, 'Connection failed. Check your network and try again.');
    }
  });
}

// ---------------------------------------------------------------------------
// App shell (post-auth layout)
// ---------------------------------------------------------------------------

// Ends the session, then shows the sign-in form. While WRL hasn't ended it, the
// form would be wrong on a shared computer: failed(message) says so.
function auth_signOut(failed) {
  fetch('/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-WRL-CSRF': '1' }
  }).then(function(res) {
    if (!res.ok) {
      failed('You are still signed in. Signing out failed (HTTP ' + res.status + '). Try again.');
      return;
    }
    _authMethod = null;
    _wrlUser = null;
    renderLogin();
    mountLogin();
  }, function() {
    failed('You are still signed in. Signing out failed. Try again.');
  });
}

// Helper: create a link element
function _makeLink(href, text, className) {
  var a = document.createElement('a');
  a.href = href;
  a.textContent = text;
  if (className) a.className = className;
  return a;
}

// Helper: create a footer nav section with heading and links
function _makeFooterNav(label, ariaLabel, links) {
  var nav = document.createElement('nav');
  nav.setAttribute('aria-label', ariaLabel);
  var h2 = document.createElement('h2');
  h2.className = 'site-footer__heading';
  h2.textContent = label;
  nav.appendChild(h2);
  for (var i = 0; i < links.length; i++) {
    nav.appendChild(_makeLink(links[i][0], links[i][1]));
  }
  return nav;
}

function renderAppShell() {
  var app = document.getElementById('app');
  // Safe: clearing mount point only -- no user content inserted via innerHTML
  app.innerHTML = '';

  // --- Site header (shared across all WRL subdomains) ---
  var siteHeader = document.createElement('header');
  siteHeader.className = 'site-header';
  siteHeader.setAttribute('role', 'banner');

  var headerContainer = document.createElement('div');
  headerContainer.className = 'container';

  var logoLink = document.createElement('a');
  logoLink.href = 'https://webresourceledger.com';
  logoLink.className = 'site-header__logo';
  logoLink.setAttribute('aria-label', 'Web Resource Ledger home');
  var logoImg = document.createElement('img');
  logoImg.src = '/favicon.ico';
  logoImg.width = 28;
  logoImg.height = 28;
  logoImg.alt = '';
  logoImg.setAttribute('aria-hidden', 'true');
  logoLink.appendChild(logoImg);
  var headerWordmark = document.createElement('span');
  headerWordmark.className = 'site-header__wordmark';
  headerWordmark.textContent = 'Web Resource Ledger';
  logoLink.appendChild(headerWordmark);
  headerContainer.appendChild(logoLink);

  var headerNav = document.createElement('nav');
  headerNav.className = 'site-header__nav';
  headerNav.setAttribute('aria-label', 'Main');

  var docsLink = _makeLink('https://docs.webresourceledger.com', 'Docs', 'nav-link--external');
  docsLink.target = '_blank';
  docsLink.rel = 'noopener';
  var srText = document.createElement('span');
  srText.className = 'sr-only';
  srText.textContent = ' (opens in new tab)';
  docsLink.appendChild(srText);
  headerNav.appendChild(docsLink);

  if (_authMethod === 'session' && _wrlUser) {
    var usernameSpan = document.createElement('span');
    usernameSpan.className = 'site-header__username';
    usernameSpan.textContent = _wrlUser.githubLogin || _wrlUser.displayName || _wrlUser.email || '';
    usernameSpan.title = usernameSpan.textContent;
    headerNav.appendChild(usernameSpan);

    var signOutBtn = document.createElement('button');
    signOutBtn.type = 'button';
    signOutBtn.className = 'btn btn--ghost btn--sm';
    signOutBtn.textContent = 'Sign out';
    signOutBtn.addEventListener('click', function() {
      signOutBtn.disabled = true;
      signOutBtn.textContent = 'Signing out...';
      auth_signOut(function(message) {
        signOutBtn.disabled = false;
        signOutBtn.textContent = 'Sign out';
        showGlobalError(message);
      });
    });
    headerNav.appendChild(signOutBtn);
  } else {
    var disconnectBtn = document.createElement('button');
    disconnectBtn.type = 'button';
    disconnectBtn.className = 'btn btn--ghost btn--sm';
    disconnectBtn.textContent = 'Sign out';
    disconnectBtn.addEventListener('click', function() {
      auth_forgetKey();
      _authMethod = null;
      renderLogin();
      mountLogin();
    });
    headerNav.appendChild(disconnectBtn);
  }

  headerContainer.appendChild(headerNav);
  siteHeader.appendChild(headerContainer);
  app.appendChild(siteHeader);

  // --- App navigation (secondary nav for app views) ---
  var nav = document.createElement('nav');
  nav.className = 'app-nav';
  nav.setAttribute('aria-label', 'App navigation');

  var navLinks = document.createElement('div');
  navLinks.className = 'nav-links';

  navLinks.appendChild(_makeLink('#/captures', 'Captures', 'nav-link'));
  navLinks.appendChild(_makeLink('#/crawls', 'Crawls', 'nav-link'));
  navLinks.appendChild(_makeLink('#/cases', 'Cases', 'nav-link'));
  navLinks.appendChild(_makeLink('#/sites', 'Sites', 'nav-link'));
  navLinks.appendChild(_makeLink('#/records', 'Your files', 'nav-link'));

  if (_authMethod === 'session') {
    navLinks.appendChild(_makeLink('#/schedules', 'Schedules', 'nav-link'));
    navLinks.appendChild(_makeLink('#/billing', 'Billing', 'nav-link'));
    navLinks.appendChild(_makeLink('#/notifications', 'Notifications', 'nav-link'));
    navLinks.appendChild(_makeLink('#/settings', 'Settings', 'nav-link'));
  }

  nav.appendChild(navLinks);
  app.appendChild(nav);

  // The account is about to be deleted, or was kept a moment ago (ui-leave.js)
  var leaving = _authMethod === 'session' ? leave_banner() : null;
  if (leaving) app.appendChild(leaving);

  // --- Main content area ---
  var main = document.createElement('main');
  main.id = 'view';
  main.className = 'view-container';
  app.appendChild(main);

  // --- Site footer (shared across all WRL subdomains) ---
  var footer = document.createElement('footer');
  footer.className = 'site-footer';
  footer.setAttribute('role', 'contentinfo');

  var footerContainer = document.createElement('div');
  footerContainer.className = 'container';

  var footerInner = document.createElement('div');
  footerInner.className = 'site-footer__inner';

  var footerBrandWrap = document.createElement('div');
  var footerBrand = document.createElement('div');
  footerBrand.className = 'site-footer__brand';
  var footerWordmark = document.createElement('span');
  footerWordmark.className = 'site-footer__wordmark';
  footerWordmark.textContent = 'Web Resource Ledger';
  footerBrand.appendChild(footerWordmark);
  footerBrandWrap.appendChild(footerBrand);

  var footerTagline = document.createElement('p');
  footerTagline.className = 'site-footer__tagline';
  footerTagline.textContent = 'Source code public under PolyForm Shield. Independently verifiable by design.';
  footerBrandWrap.appendChild(footerTagline);
  footerInner.appendChild(footerBrandWrap);

  var footerLinksWrap = document.createElement('div');
  footerLinksWrap.className = 'site-footer__links';
  footerLinksWrap.appendChild(_makeFooterNav('Product', 'Product', [
    ['https://docs.webresourceledger.com', 'Docs'],
    ['https://docs.webresourceledger.com/api-reference/', 'API Reference'],
    ['https://github.com/benpeter/web-resource-ledger', 'GitHub'],
    ['https://docs.webresourceledger.com/support/', 'Support'],
    ['https://docs.webresourceledger.com/accessibility/', 'Accessibility']
  ]));
  footerLinksWrap.appendChild(_makeFooterNav('Legal', 'Legal', [
    ['https://webresourceledger.com/terms', 'Terms of Service'],
    ['https://webresourceledger.com/privacy', 'Privacy Policy'],
    ['https://webresourceledger.com/security', 'Security']
  ]));
  footerInner.appendChild(footerLinksWrap);
  footerContainer.appendChild(footerInner);

  var footerBottom = document.createElement('div');
  footerBottom.className = 'site-footer__bottom';
  var operatorP = document.createElement('p');
  operatorP.className = 'site-footer__operator';
  operatorP.textContent = 'Gerhard Benjamin Peter \u00b7 Weidenh\u00e4user Str. 73, 35037 Marburg \u00b7 ';
  var operatorEmail = document.createElement('a');
  operatorEmail.href = 'mailto:bp@ben-peter.com';
  operatorEmail.textContent = 'bp@ben-peter.com';
  operatorP.appendChild(operatorEmail);
  footerBottom.appendChild(operatorP);
  var copyrightP = document.createElement('p');
  copyrightP.textContent = '\u00a9 2026 Web Resource Ledger';
  footerBottom.appendChild(copyrightP);
  footerContainer.appendChild(footerBottom);

  footer.appendChild(footerContainer);
  app.appendChild(footer);

  // Navigate to current hash or default
  route();
}

// ---------------------------------------------------------------------------
// Global error display (for apiFetch 429 etc.)
// ---------------------------------------------------------------------------

function showGlobalError(message) {
  var existing = document.getElementById('global-error');
  if (existing) existing.remove();

  var el = document.createElement('div');
  el.id = 'global-error';
  el.className = 'alert alert--warning global-error';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.textContent = message;

  var view = document.getElementById('view');
  if (view) {
    view.insertBefore(el, view.firstChild);
  } else {
    document.getElementById('app').insertBefore(el, document.getElementById('app').firstChild);
  }
}

// ---------------------------------------------------------------------------
// App boot -- dual-auth: session cookie first, API key fallback
// ---------------------------------------------------------------------------

// failures: how many sign-in checks before this one got no answer
function bootApp(failures) {
  var app = document.getElementById('app');

  // Show loading indicator -- safe: clearing mount point only
  app.innerHTML = '';
  var loadingEl = document.createElement('div');
  loadingEl.className = 'auth-gate';
  var spinner = document.createElement('div');
  spinner.className = 'loading-spinner';
  spinner.setAttribute('aria-label', 'Loading');
  loadingEl.appendChild(spinner);
  app.appendChild(loadingEl);

  // Check for OAuth error params
  var params = new URLSearchParams(location.search);

  // Try session auth first
  fetch('/auth/session', { credentials: 'same-origin' }).then(function(res) {
    if (!res.ok) throw res;
    return res.json();
  }).then(function(data) {
    if (data.authenticated && data.user) {
      _authMethod = 'session';
      _wrlUser = data.user;

      // ToS gate
      if (!data.user.tosAcceptedAt) {
        renderTos();
        mountTos();
        return;
      }

      // Welcome flow (first sign-up)
      if (params.get('flow') === 'welcome') {
        // Clean URL
        history.replaceState(null, '', location.pathname + location.hash);
        renderWelcome();
        mountWelcome();
        return;
      }

      renderAppShell();
      return;
    }

    // Not session-authenticated -- try API key
    fallbackToApiKey(params);
  }, function(failure) {
    // No answer to the question who is signed in. An API key doesn't need one.
    if (sessionStorage.getItem(AUTH_KEY)) fallbackToApiKey(params);
    else auth_waitForAnswer(failure, failures || 0);
  });
}

// What to say when the sign-in check failed, and how long to wait before the
// next one. failure: the response, or an error when there was none.
function auth_noAnswer(failure, failures) {
  var status = failure && failure.status;
  if (status === 429) {
    return {
      text: 'Too many requests come from your network right now.',
      seconds: parseInt(failure.headers.get('Retry-After'), 10) || 60
    };
  }
  return {
    text: status
      ? 'WRL has a problem right now (HTTP ' + status + ').'
      : "WRL can't be reached. Check your internet connection.",
    seconds: Math.min(5 * Math.pow(2, failures), 60)
  };
}

// The sign-in form would say "you are signed out", which nobody knows here.
// Says what is wrong and asks again by itself. The address stays as it is.
function auth_waitForAnswer(failure, failures) {
  var answer = auth_noAnswer(failure, failures);
  var left = answer.seconds;

  var app = document.getElementById('app');
  // Safe: clearing mount point only
  app.innerHTML = '';
  var wrapper = document.createElement('div');
  wrapper.className = 'auth-gate';
  var card = document.createElement('div');
  card.className = 'card auth-card';
  var heading = document.createElement('h1');
  heading.className = 'auth-wordmark';
  heading.textContent = 'Web Resource Ledger';
  card.appendChild(heading);
  var message = document.createElement('p');
  message.className = 'auth-tagline';
  message.setAttribute('role', 'status');
  message.textContent = answer.text + ' This page opens as soon as WRL answers.';
  card.appendChild(message);
  // Not in the live region: a screen reader would read every second
  var countdown = document.createElement('p');
  countdown.className = 'auth-tagline';
  card.appendChild(countdown);

  function show() {
    countdown.textContent = 'Trying again in ' + left + ' second' + (left === 1 ? '' : 's') + '.';
  }
  function again() {
    clearInterval(timer);
    bootApp(failures + 1);
  }
  var timer = setInterval(function() {
    left -= 1;
    if (left <= 0) again();
    else show();
  }, 1000);
  show();

  var button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn btn--secondary';
  button.textContent = 'Try now';
  button.addEventListener('click', again);
  card.appendChild(button);
  wrapper.appendChild(card);
  app.appendChild(wrapper);
}

function fallbackToApiKey(params) {
  var key = sessionStorage.getItem(AUTH_KEY);
  if (key) {
    _authMethod = 'apikey';
    var scopes = sessionStorage.getItem(AUTH_SCOPES);
    _authScopes = scopes ? scopes.split(',') : null;
    renderAppShell();
  } else {
    // Show login screen (with any OAuth error)
    renderLogin();
    mountLogin();
  }
}
`;
