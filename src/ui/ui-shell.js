// tva
import { DESIGN_SYSTEM_CSS } from '../design-system.js';
import { UI_CSS } from './ui-css.js';
import { AUTH_JS } from './ui-auth.js';
import { LOGIN_JS } from './ui-login.js';
import { WELCOME_JS } from './ui-welcome.js';
import { TOS_JS } from './ui-tos.js';
import { QUALIFIED_JS } from './ui-qualified.js';
import { CHANGES_JS } from './ui-changes.js';
import { SETTINGS_JS } from './ui-settings.js';
import { LEAVE_JS } from './ui-leave.js';
import { SCHEDULES_JS } from './ui-schedules.js';
import { SITES_JS } from './ui-sites.js';
import { CASES_JS } from './ui-cases.js';
import { EXHIBITS_JS } from './ui-exhibits.js';
import { MANY_JS } from './ui-many.js';
import { RECORDS_JS } from './ui-records.js';
import { CRAWLS_JS } from './ui-crawls.js';
import { BILLING_JS } from './ui-billing.js';
import { NOTIFICATIONS_JS } from './ui-notifications.js';
import { SUBMIT_VIEW_JS } from './ui-submit.js';
import { DETAIL_VIEW_JS } from './ui-detail.js';
import { DIFF_VIEW_JS } from './ui-diff.js';
import { POLL_JS } from './ui-poll.js';

export function htmlDashboard() {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Web Resource Ledger</title>
<link rel="icon" type="image/svg+xml" href="/favicon.ico">
<style>
${DESIGN_SYSTEM_CSS}
${UI_CSS}
</style>
</head>
<body>
<div id="app"></div>
<noscript>
  <div style="max-width:480px;margin:4rem auto;padding:1rem;font-family:sans-serif;">
    <h1 style="font-size:1.25rem;margin-bottom:0.75rem;">JavaScript Required</h1>
    <p>Web Resource Ledger requires JavaScript to run. Enable JavaScript in your browser settings to continue.</p>
    <p style="margin-top:0.75rem;"><a href="https://github.com/benpeter/web-resource-ledger">API documentation</a></p>
  </div>
</noscript>
<script>
(function () {
'use strict';

// === AUTH ===
${AUTH_JS}

// === LOGIN ===
${LOGIN_JS}

// === WELCOME ===
${WELCOME_JS}

// === TOS ===
${TOS_JS}

// === QUALIFIED TIMESTAMPS ===
${QUALIFIED_JS}

// === CHANGE NOTIFICATIONS ===
${CHANGES_JS}

// === SETTINGS ===
${SETTINGS_JS}

// === LEAVING WRL ===
${LEAVE_JS}

// === BILLING ===
${BILLING_JS}

// === NOTIFICATIONS ===
${NOTIFICATIONS_JS}

// === SCHEDULES ===
${SCHEDULES_JS}

// === SITES ===
${SITES_JS}

// === CASES ===
${CASES_JS}

// === EXHIBITS ===
${EXHIBITS_JS}

// --- Many captures at once ---
${MANY_JS}

// === RECORDS ===
${RECORDS_JS}

// === CRAWLS ===
${CRAWLS_JS}

// === POLL ===
${POLL_JS}

// === VIEW: SUBMIT ===
${SUBMIT_VIEW_JS}

// === VIEW: DETAIL ===
${DETAIL_VIEW_JS}

// === VIEW: DIFF ===
${DIFF_VIEW_JS}

// ---------------------------------------------------------------------------
// Hash router
// ---------------------------------------------------------------------------

var CAPTURE_RE = /^cap_[a-f0-9]{32}$/;

function updateNavCurrent(activePath) {
  var links = document.querySelectorAll('.nav-link');
  for (var i = 0; i < links.length; i++) {
    var linkPath = links[i].getAttribute('href') || '';
    // Skip external links -- they are not hash routes
    if (linkPath.startsWith('http')) continue;
    // Strip leading # for comparison
    var linkRoute = linkPath.replace(/^#/, '');
    if (linkRoute === activePath) {
      links[i].setAttribute('aria-current', 'page');
    } else {
      links[i].removeAttribute('aria-current');
    }
  }
}

function route() {
  var hash = location.hash || '';
  // Strip leading #
  var path = hash.replace(/^#/, '') || '/';

  // Default: redirect empty or bare / to #/captures
  if (path === '/' || path === '') {
    location.replace('#/captures');
    return;
  }

  // /captures, optionally ?schedule=sch_... (phase 0132), ?case=case_... (phase 0300)
  // or a filter such as ?show=failed&find=example.com (phase 0317)
  if (path === '/captures' || path.indexOf('/captures?') === 0) {
    updateNavCurrent('/captures');
    renderCaptures();
    mountCaptures();
    return;
  }

  if (path === '/settings') {
    if (_authMethod === 'session') {
      updateNavCurrent('/settings');
      renderSettings();
      mountSettings();
    } else {
      location.replace('#/captures');
    }
    return;
  }

  if (path === '/billing') {
    if (_authMethod === 'session') {
      updateNavCurrent('/billing');
      renderBilling();
      mountBilling();
    } else {
      location.replace('#/captures');
    }
    return;
  }

  if (path === '/notifications') {
    if (_authMethod === 'session') {
      updateNavCurrent('/notifications');
      renderNotifications();
      mountNotifications();
    } else {
      location.replace('#/captures');
    }
    return;
  }

  // /schedules, optionally ?url=... to fill in the create form (schedule nudge) or
  // ?edit=sch_... to open the form of a schedule
  if (path === '/schedules' || path.indexOf('/schedules?') === 0) {
    if (_authMethod === 'session') {
      updateNavCurrent('/schedules');
      renderSchedules();
      mountSchedules();
    } else {
      location.replace('#/captures');
    }
    return;
  }

  // /sites and /sites/:host (phase 0223); read scope, so API-key sign-ins too
  if (path === '/sites') {
    updateNavCurrent('/sites');
    renderSites();
    mountSites();
    return;
  }
  // /crawls, optionally ?url=... to fill in the form or ?schedule=sch_... for the runs of a
  // schedule, and /crawls/:id (phase 0293); read scope, so API-key sign-ins too
  if (path === '/crawls' || path.indexOf('/crawls?') === 0) {
    var crawlUrl = schedulePrefillUrl(path);
    updateNavCurrent('/crawls');
    renderCrawls(crawlUrl ? { urls: [crawlUrl] } : null, crawls_scheduleOf(path));
    mountCrawls();
    return;
  }
  var crawlMatch = path.match(/^\\/crawls\\/([^/?#]+)$/);
  if (crawlMatch && CRAWLS_ID_RE.test(crawlMatch[1])) {
    updateNavCurrent('/crawls');
    renderCrawl();
    mountCrawl(crawlMatch[1]);
    return;
  }
  // /records (phase 0297); read scope, so API-key sign-ins too. ?page=... opens
  // the form for a web page the user saved, with the address filled in
  if (path === '/records' || path.indexOf('/records?') === 0) {
    updateNavCurrent('/records');
    renderRecords();
    mountRecords();
    return;
  }
  // "Set up this site" on a site page opens Add a site with the host filled in
  var addMatch = path.match(/^\\/sites\\?add=([^&#]{1,260})$/);
  if (addMatch) {
    var addHost = '';
    try { addHost = decodeURIComponent(addMatch[1]); } catch (e) { addHost = ''; }
    updateNavCurrent('/sites');
    renderSites(addHost);
    mountSites();
    return;
  }
  var historyMatch = path.match(/^\\/sites\\/([^/?#]{1,260})\\/history\\?url=(.+)$/);
  if (historyMatch) {
    var historyHost = '';
    var historyUrl = '';
    try { historyHost = decodeURIComponent(historyMatch[1]); historyUrl = decodeURIComponent(historyMatch[2]); } catch (e) { historyHost = ''; }
    if (historyHost && historyUrl) {
      updateNavCurrent('/sites');
      renderPageHistory(historyHost, historyUrl);
      mountPageHistory(historyHost, historyUrl);
      return;
    }
  }
  // ?section=changes goes to the change notifications (phase 0311)
  var siteSettingsMatch = path.match(/^\\/sites\\/([^/?#]{1,260})\\/settings(?:\\?section=changes)?$/);
  if (siteSettingsMatch) {
    var settingsHost = '';
    try { settingsHost = decodeURIComponent(siteSettingsMatch[1]); } catch (e) { settingsHost = ''; }
    if (settingsHost) {
      updateNavCurrent('/sites');
      renderSiteSettings(settingsHost);
      mountSiteSettings(settingsHost);
      return;
    }
  }
  var siteMatch = path.match(/^\\/sites\\/([^/?#]{1,260})$/);
  if (siteMatch) {
    var siteHost = '';
    try { siteHost = decodeURIComponent(siteMatch[1]); } catch (e) { siteHost = ''; }
    if (siteHost) {
      updateNavCurrent('/sites');
      renderSite(siteHost);
      mountSite(siteHost);
      return;
    }
  }

  // /cases, /cases/new and /cases/:id (phase 0300)
  if (path === '/cases') {
    updateNavCurrent('/cases');
    renderCases();
    mountCases();
    return;
  }
  var newCaseMatch = path.match(/^\\/cases\\/new(?:\\?capture=(cap_[a-f0-9]{32}))?$/);
  if (newCaseMatch) {
    updateNavCurrent('/cases');
    renderNewCase();
    mountNewCase(newCaseMatch[1]);
    return;
  }
  var caseMatch = path.match(/^\\/cases\\/([^/?#]+)$/);
  if (caseMatch) {
    updateNavCurrent('/cases');
    renderCase();
    mountCase(caseMatch[1]);
    return;
  }

  // /diff/:id1/:id2
  var diffMatch = path.match(/^\\/diff\\/(cap_[a-f0-9]{32})\\/(cap_[a-f0-9]{32})$/);
  if (diffMatch) {
    updateNavCurrent('/captures');
    renderDiff(diffMatch[1], diffMatch[2]);
    mountDiff(diffMatch[1], diffMatch[2]);
    return;
  }

  // /captures/:id
  var detailMatch = path.match(/^\\/captures\\/([^/]+)$/);
  if (detailMatch) {
    var id = detailMatch[1];
    if (CAPTURE_RE.test(id)) {
      updateNavCurrent('/captures');
      renderDetail(id);
      mountDetail(id);
      return;
    }
  }

  // Unmatched: fall back to captures
  location.replace('#/captures');
}

window.addEventListener('hashchange', function () {
  // The sign-in check, the sign-in, the terms and the welcome page have no view.
  // renderAppShell() opens the address of that moment.
  if (!document.getElementById('view')) return;
  // Stop all active capture polls before rendering the next view
  stopAllPolling();
  // Clear global error on navigation
  var ge = document.getElementById('global-error');
  if (ge) ge.remove();
  submit_keepList();
  route();
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

bootApp();

}());
</script>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html;charset=UTF-8',
      // Per-page CSP. Global security headers (X-Frame-Options, HSTS, etc.)
      // are applied by the router in index.js and must not be duplicated here.
      // img-src: 'self' covers screenshots and the favicon (served from /favicon.ico).
      // Stripe origins: Embedded Checkout in the billing section (backlog #60),
      // the directives Stripe lists for Checkout and Stripe.js
      // (docs.stripe.com/security/guide). Stripe.js loads only when the form opens.
      'Content-Security-Policy': [
        "default-src 'none'",
        "script-src 'unsafe-inline' https://js.stripe.com https://*.js.stripe.com https://checkout.stripe.com",
        "style-src 'unsafe-inline'",
        "img-src 'self' https://*.stripe.com",
        "connect-src 'self' https://api.stripe.com https://checkout.stripe.com",
        "frame-src https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com https://checkout.stripe.com",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
      ].join('; '),
      'Cache-Control': 'no-store',
    },
  });
}
