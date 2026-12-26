// tva
// Sites view (phase 0223): the account's captures grouped by website (host)
// and shown as a tree of pages. Data from GET /v1/sites, /v1/sites/{host} and
// /v1/sites/{host}/pages. All names carry a sites_ prefix because every view
// shares one script scope.
//
// Accessibility: the tree is nested lists with one button per folder
// (aria-expanded, aria-controls), not role="tree"; state is text plus a badge,
// never colour alone; counts are announced through a live region.
//
// Tests: test/ui-sites.test.js

export const SITES_JS = `
// ---------------------------------------------------------------------------
// Pure helpers (tested in test/ui-sites.test.js)
// ---------------------------------------------------------------------------

var SITES_ATTENTION = { failed: true, error_status: true, partial: true };
var SITES_FOLDER_PAGE_SIZE = 200;

function sites_newNode(name, path) {
  return {
    name: name,
    path: path,
    pages: [],
    children: {},
    sums: { pages: 0, captures: 0, attention: 0, lastCaptureAt: null, lastChangeAt: null },
  };
}

function sites_later(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return a > b ? a : b;
}

// Pages (rows of GET /v1/sites/{host}/pages) to a tree by path segment.
// '/a', '/a/' and '/a?x=1' are three pages of node 'a'; '/' is a page of the
// root. Each node sums its subtree.
function sites_buildTree(pages) {
  var root = sites_newNode('', '/');
  for (var i = 0; i < pages.length; i++) {
    var p = pages[i];
    var path = (p.path || '/').split('?')[0].split('#')[0];
    var segments = path.split('/').filter(function(s) { return s !== ''; });
    var node = root;
    var trail = [node];
    var prefix = '/';
    for (var j = 0; j < segments.length; j++) {
      prefix += segments[j] + '/';
      if (!Object.prototype.hasOwnProperty.call(node.children, segments[j])) {
        node.children[segments[j]] = sites_newNode(segments[j], prefix);
      }
      node = node.children[segments[j]];
      trail.push(node);
    }
    node.pages.push(p);
    for (var k = 0; k < trail.length; k++) {
      var s = trail[k].sums;
      s.pages += 1;
      s.captures += p.captures || 0;
      if (SITES_ATTENTION[p.state]) s.attention += 1;
      s.lastCaptureAt = sites_later(s.lastCaptureAt, p.lastCaptureAt);
      if (p.versions > 1) s.lastChangeAt = sites_later(s.lastChangeAt, p.lastChangeAt);
    }
  }
  return root;
}

function sites_stateLabel(p) {
  switch (p.state) {
    case 'capturing': return { text: 'Capturing', cls: 'badge--skip' };
    case 'failed': return { text: 'Failed', cls: 'badge--fail' };
    case 'error_status': return { text: 'HTTP ' + ((p.last && p.last.httpStatus) || 'error'), cls: 'badge--fail' };
    case 'partial': return { text: 'Partial', cls: 'badge--skip' };
    case 'quarantined': return { text: 'Quarantined', cls: 'badge--fail' };
    case 'not_captured': return { text: 'Not captured', cls: 'badge--skip' };
    case 'out_of_date': return { text: 'Out of date', cls: 'badge--skip' };
    default: return { text: 'On record', cls: 'badge--pass' };
  }
}

// Sites with fewer than 3 pages are folded into one line, unless no site has 3.
function sites_foldSites(sites) {
  var main = sites.filter(function(s) { return s.pages >= 3; });
  if (main.length === 0) return { main: sites.slice(), small: [] };
  return { main: main, small: sites.filter(function(s) { return s.pages < 3; }) };
}

// "Find a page" takes a path or a pasted URL: drop the scheme and the site's
// host (with or without www.) before matching against paths.
function sites_queryPath(query, host) {
  var q = (query || '').trim().toLowerCase().replace(/^https?:\\/\\//, '');
  var h = (host || '').toLowerCase();
  var bare = h.replace(/^www\\./, '');
  [h, 'www.' + bare, bare].forEach(function(name) {
    if (name && (q === name || q.indexOf(name + '/') === 0)) q = q.slice(name.length) || '/';
  });
  return q;
}

function sites_filterPages(pages, filter, query, host) {
  var q = sites_queryPath(query, host);
  return pages.filter(function(p) {
    if (filter === 'attention' && !SITES_ATTENTION[p.state]) return false;
    if (filter === 'changed' && !(p.versions > 1)) return false;
    if (filter === 'notcaptured' && p.state !== 'not_captured') return false;
    if (filter === 'notinsitemap' && !p.notInSitemap) return false;
    if (q && (p.path || '').toLowerCase().indexOf(q) === -1) return false;
    return true;
  });
}

// Pages a site check left out (up to 100, from lastCheck.leftOut) that still
// have no capture, as rows of state not_captured (sites PR 6).
function sites_notCapturedPages(lastCheck, pages, host) {
  if (!lastCheck || !Array.isArray(lastCheck.leftOut)) return [];
  var have = {};
  (pages || []).forEach(function(p) { have[p.url] = true; });
  var out = [];
  lastCheck.leftOut.forEach(function(item) {
    var u;
    try { u = new URL(item.url); } catch (e) { return; }
    if (u.host.toLowerCase() !== host || have[item.url]) return;
    have[item.url] = true;
    out.push({ url: item.url, path: u.pathname + u.search, state: 'not_captured', captures: 0, versions: 0, lastCaptureAt: null, lastChangeAt: null, last: null });
  });
  return out;
}

// What a host field holds: a host name or a URL. Returns the lowercase host
// (with a port that isn't the default), or null.
function sites_normalizeHost(input) {
  var s = (input || '').trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\\/\\//i.test(s)) s = 'https://' + s;
  var u;
  try { u = new URL(s); } catch (e) { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  var host = u.host.toLowerCase();
  if (u.hostname.indexOf('.') === -1 || !/^[a-z0-9.:\\[\\]-]+$/.test(host)) return null;
  return host;
}

function sites_count(n, word) {
  return n.toLocaleString('en-US') + ' ' + word + (n === 1 ? '' : 's');
}

function sites_eur(amount) {
  return '\\u20ac' + amount.toFixed(2);
}

// Charge for the first count captures of a month, by the graduated tiers.
function sites_chargeFor(count, tiers) {
  var amount = 0;
  for (var i = 0; i < tiers.length; i++) {
    var t = tiers[i];
    if (count < t.from) break;
    var end = t.to === null ? count : Math.min(count, t.to);
    amount += (end - (t.from - 1)) * t.unitPrice;
    if (t.to === null || count <= t.to) break;
  }
  return amount;
}

function sites_captureCost(used, n, tiers) {
  return Math.round((sites_chargeFor(used + n, tiers) - sites_chargeFor(used, tiers)) * 100) / 100;
}

// Free captures left this month by the tiers (for accounts with a payment method).
function sites_freeByTiers(used, tiers) {
  var free = tiers.length && tiers[0].unitPrice === 0 ? tiers[0].to : 0;
  return Math.max(0, free - used);
}

// "312 pages. 200 are free this month. With a payment method the other 112
// cost EUR 5.60." for Add a site, from GET /v1/account/usage.
function sites_costLine(n, usage) {
  var head = sites_count(n, 'page') + '.';
  if (!usage || !usage.captures || !usage.billing || !Array.isArray(usage.billing.tiers)) return head;
  var tiers = usage.billing.tiers;
  var used = usage.captures.used || 0;
  var paid = usage.hasPaymentMethod || usage.captures.remaining === null;
  var free = paid ? sites_freeByTiers(used, tiers) : usage.captures.remaining;
  if (n <= free) return head + (n === 1 ? ' It is free this month.' : ' All ' + n.toLocaleString('en-US') + ' are free this month.');
  var rest = n - free;
  var cost = sites_eur(sites_captureCost(used + free, rest, tiers));
  if (paid) {
    return free > 0
      ? head + ' ' + free.toLocaleString('en-US') + ' are free this month, the other ' + rest.toLocaleString('en-US') + ' cost ' + cost + '.'
      : head + ' They cost ' + cost + ' this month.';
  }
  return free > 0
    ? head + ' ' + free.toLocaleString('en-US') + ' are free this month. With a payment method the other ' + rest.toLocaleString('en-US') + ' cost ' + cost + '.'
    : head + ' The free captures of this month are used up. With a payment method they cost ' + cost + '.';
}

// Add a site's quote from POST /v1/sites/{host}/sitemap (sites PR 32): the
// sitemap read as a check reads it; the first run captures the new pages.
function sites_sitemapLead(data, usage) {
  var already = data.pages - data.newPages;
  var cut = data.truncated ? ' A check reads the first 5,000 URLs.' : '';
  // sites PR 42: pages on other host names (the www twin) are left out.
  if (data.pages === 0) {
    if (!data.otherHosts) return 'The sitemap lists no pages.' + cut;
    return 'The sitemap lists ' + sites_count(data.otherHosts, 'page') + ', none of them on ' + data.host + '. For WRL a site is one host name.' +
      (data.topOtherHost ? ' Did you mean ' + data.topOtherHost + '?' : '') + cut;
  }
  var others = data.otherHosts ? ' ' + data.otherHosts.toLocaleString('en-US') + ' more ' + (data.otherHosts === 1 ? 'is' : 'are') + ' on other host names and ' + (data.otherHosts === 1 ? 'is' : 'are') + ' left out.' : '';
  if (data.newPages === 0) return 'The sitemap lists ' + sites_count(data.pages, 'page') + ', all of them captured already.' + others + cut;
  // Nothing captured yet: the cost line would repeat the page count (UX re-review, P3).
  if (already <= 0) return 'The sitemap lists ' + sites_costLine(data.newPages, usage) + others + cut;
  return 'The sitemap lists ' + sites_count(data.pages, 'page') +
    ', ' + already.toLocaleString('en-US') + ' already captured' +
    '. To capture: ' + sites_costLine(data.newPages, usage) + others + cut;
}

// Add a site for a site with settings says how it is set up (live test, P2-10).
function sites_alreadySetUpText(settings) {
  var how = [];
  if (settings.dailyCheck) how.push('a daily check');
  if (settings.hook) how.push('a publish hook');
  var withWhat = how.length ? 'with ' + how.join(' and ') : 'without a daily check or a publish hook';
  return 'This site is set up already, ' + withWhat + ', at most ' + sites_count(settings.maxCapturesPerCheck, 'capture') + ' per check. Its page checks the sitemap; its Settings change this.';
}

// Settings errors name the fields as the page labels them (live test, P3-12).
function sites_settingsError(text) {
  return String(text)
    .replace("'maxCapturesPerCheck'", '"Captures per check, at most"')
    .replace("'hookDelaySeconds'", '"Wait before capturing a published page"')
    .replace("'sitemapUrl'", '"Sitemap address"');
}

function sites_sentence(text) {
  var t = String(text).trim();
  return /[.!?]$/.test(t) ? t : t + '.';
}

// The www name of a bare host such as example.com, for a sitemap that only
// the www name serves (final pass on staging, P2-4).
function sites_wwwTwin(host) {
  var parts = String(host).split('.');
  return parts.length === 2 && parts[0] !== 'www' && parts[1] ? 'www.' + host : null;
}

// Add a site turns the daily check on (UX re-review, finding 3): say so.
function sites_dailyNote() {
  return 'WRL then reads the sitemap once a day and captures new pages and those it dates later than their last capture, at most 100 per check.';
}

var SITES_MAX_CAPTURES_PER_CHECK = 1000;
var SITES_WITH_PAYMENT_METHOD = 100;

// How many pages the first run of Add a site captures, and the button text.
function sites_firstRun(total, usage) {
  var count = total;
  if (usage && usage.captures && !usage.hasPaymentMethod && usage.captures.remaining !== null) {
    count = Math.min(count, usage.captures.remaining);
  }
  count = Math.min(count, SITES_MAX_CAPTURES_PER_CHECK);
  if (count <= 0) return { count: 0, label: null };
  if (count === total) return { count: count, label: total === 1 ? 'Capture the page' : 'Capture all ' + total.toLocaleString('en-US') + ' pages' };
  return { count: count, label: 'Capture the first ' + count.toLocaleString('en-US') };
}

// What happens to the pages the first run leaves (sites PR 39): Add a site
// turns the daily check on, and each check captures pages without a capture
// up to the site's cap (100 for a new site).
function sites_firstRunNote(total, run, usage) {
  if (!run || !run.count || run.count >= total) return '';
  var head = 'The daily check captures the other ' + sites_count(total - run.count, 'page') + ', up to 100 per check';
  var quota = usage && usage.captures && !usage.hasPaymentMethod && usage.captures.remaining !== null && run.count >= usage.captures.remaining;
  return head + (quota ? ', once next month\u2019s free captures start or after you add a payment method.' : '.');
}

// What WRL does for this site, not that its record is current: a page can change
// without the sitemap or the hook saying so (phase 0321).
function sites_keptCurrent(settings) {
  if (!sites_isKeptCurrent(settings)) return 'This record is not kept current. Set up a daily check or capture on publish.';
  var parts = [];
  if (settings.dailyCheck) parts.push('Once a day WRL reads the sitemap and captures new pages and those it dates later than their last capture.');
  if (settings.hook) {
    parts.push(settings.hook.lastCallAt
      ? 'The publish hook was last called on ' + sites_formatDate(settings.hook.lastCallAt) + '.'
      : 'The publish hook has not been called yet.');
  }
  return parts.join(' ');
}

// UX review, finding 2: a check on a host without settings would set it up
// with a cap of 100 and capture without showing a number. Such a host goes to
// Add a site, which reads the sitemap and shows the count and the cost first.
function sites_checkControls(settings, host) {
  if (!settings) {
    return {
      mode: 'setup',
      label: 'Set up this site',
      href: '#/sites?add=' + encodeURIComponent(host),
      hint: 'WRL reads the sitemap and shows how many pages it lists and what capturing them costs before it captures anything.',
    };
  }
  return {
    mode: 'check',
    label: 'Check the sitemap now',
    href: null,
    hint: 'Captures new pages and those the sitemap dates later than their last capture, at most ' + settings.maxCapturesPerCheck + ' per check.',
  };
}

// UX review, finding 4: say that a requested check hasn't run yet.
function sites_queuedLine(settings) {
  if (!settings || !settings.checkRequestedAt) return '';
  if (settings.lastCheckAt && settings.lastCheckAt >= settings.checkRequestedAt) return '';
  var n = settings.checkRequestMax || settings.maxCapturesPerCheck;
  // A site gets one check every 5 minutes (live test, P2-5).
  var next = settings.lastCheckAt ? new Date(Date.parse(settings.lastCheckAt) + 5 * 60000) : null;
  if (next && next.getTime() > Date.parse(settings.checkRequestedAt)) {
    return 'A check is queued. A site gets one check every 5 minutes, so WRL reads the sitemap at about ' + next.toISOString().slice(11, 16) + ' UTC and then captures up to ' + n + ' pages, about 10 a minute. This page updates by itself.';
  }
  return 'A check is queued. WRL reads the sitemap within about a minute and then captures up to ' + n + ' pages, about 10 a minute. This page updates by itself.';
}

// The site page refreshes while a check is queued and while captures are
// pending, every 15 seconds for up to an hour (live test, P1-1).
function sites_shouldPoll(settings, states, tries) {
  if (tries >= 240) return false;
  return Boolean(sites_queuedLine(settings) || (states && states.capturing > 0));
}

// Turning on the daily check starts its first check within minutes (live test, P1-2).
function sites_savedText(before, after) {
  if (!after || !after.dailyCheck || after.lastCheckAt || (before && before.dailyCheck)) return 'Saved.';
  return 'Saved. The first daily check reads the sitemap within a few minutes and captures up to ' + after.maxCapturesPerCheck + ' pages that have no capture yet or changed since.';
}

// A site is kept current when it has a publish hook or the daily check.
function sites_isKeptCurrent(settings) {
  return Boolean(settings && (settings.hook || settings.dailyCheck));
}

// The most frequent reason among the pages a check left out (re-review 10).
function sites_leftOutReason(lc) {
  if (!lc || !Array.isArray(lc.leftOut) || lc.leftOut.length === 0) return '';
  var n = {};
  var best = '';
  lc.leftOut.forEach(function(x) {
    if (!x || !x.reason) return;
    n[x.reason] = (n[x.reason] || 0) + 1;
    if (!best || n[x.reason] > n[best]) best = x.reason;
  });
  return best;
}

// Pages with one date in the sitemap are captured in turn, all of them within 30
// days, or fewer a day when the site allows fewer captures per check (phase 0353).
function sites_stampedText(lc, maxCaptures) {
  var perDay = Math.min(Math.ceil(lc.stampedPages / 30), maxCaptures || Infinity);
  var days = Math.round(lc.stampedPages / perDay);
  return 'The sitemap gives ' + sites_count(lc.stampedPages, 'page') + ' the same date, so it does not say which of them changed. WRL captures ' +
    perDay.toLocaleString('en-US') + ' of them a day, each about ' + (days >= 28 && days <= 31 ? 'once a month' : 'every ' + days + ' days') +
    '. To record an edit at once, send its address to the publish hook.';
}

function sites_checkSummary(lc, keptCurrent, maxCaptures) {
  if (!lc) return '';
  if (lc.error) return 'The sitemap could not be read: ' + lc.error;
  if (!lc.pagesRead) {
    return lc.otherHosts
      ? 'The sitemap lists ' + sites_count(lc.otherHosts, 'page') + ', none of them on this host name. For WRL a site is one host name.'
      : 'The sitemap lists no pages.';
  }
  var reason = sites_leftOutReason(lc);
  var head = sites_count(lc.pagesRead || 0, 'page') + ' in the sitemap';
  var line;
  if (!lc.newPages && !lc.changedPages && !lc.captured) {
    line = head + (lc.stampedPages ? ', nothing to capture now.' : ', all of them captured before, so nothing was captured.');
  } else {
    line = head +
      (lc.newPages ? ', ' + lc.newPages.toLocaleString('en-US') + ' without a capture' : '') +
      (lc.changedPages ? ', ' + lc.changedPages.toLocaleString('en-US') + ' changed since their last capture' : '') +
      ', ' + sites_count(lc.captured || 0, 'capture') + ' started' +
      (lc.leftOutCount ? ', ' + lc.leftOutCount.toLocaleString('en-US') + (keptCurrent ? ' left for the next check' : ' not captured') + (reason ? ' (' + reason + ')' : '') : '') + '.';
  }
  if (lc.withLastmod === 0 && lc.pagesRead) line += ' The sitemap has no last-modified dates, so a check finds new pages but not edited ones.';
  if (lc.stampedPages) line += ' ' + sites_stampedText(lc, maxCaptures);
  return line;
}

// Pages on record that the last check left for later: their sitemap lastmod
// is newer than their latest capture (sites PR 9).
function sites_markOutOfDate(pages, lastCheck) {
  if (!lastCheck || !Array.isArray(lastCheck.leftOut)) return pages;
  var left = {};
  lastCheck.leftOut.forEach(function(x) { left[x.url] = true; });
  return pages.map(function(p) {
    if (p.state !== 'on_record' || !left[p.url]) return p;
    // A capture after the check replaced what the check left out (final pass on staging).
    if (lastCheck.at && p.lastCaptureAt && p.lastCaptureAt > lastCheck.at) return p;
    var q = {};
    for (var k in p) q[k] = p[k];
    q.state = 'out_of_date';
    return q;
  });
}

// Pages on record that the last check's sitemap didn't list (sites PR 36),
// from lastCheck.notInSitemap (up to 100).
function sites_markNotInSitemap(pages, lastCheck) {
  if (!lastCheck || !Array.isArray(lastCheck.notInSitemap) || lastCheck.notInSitemap.length === 0) return pages;
  var gone = {};
  lastCheck.notInSitemap.forEach(function(u) { gone[u] = true; });
  return pages.map(function(p) {
    if (!gone[p.url]) return p;
    var q = {};
    for (var k in p) q[k] = p[k];
    q.notInSitemap = true;
    return q;
  });
}

function sites_notInSitemapLabel(shown, lc) {
  var more = lc && Array.isArray(lc.notInSitemap) && lc.notInSitemapCount > lc.notInSitemap.length;
  return 'Not in the sitemap (' + shown + (more ? '+' : '') + ')';
}

// Page history (sites PR 8)
function sites_historyHash(host, url) {
  return '#/sites/' + encodeURIComponent(host) + '/history?url=' + encodeURIComponent(url);
}

// Recent changes (sites PR 18): what one line of the list shows and links.
// The home page's path "/" is a 4 px link (UX re-review, finding 6): name it.
// An http page and its https twin are two pages (live test, P2-6).
function sites_pageLabel(p, showFullPath) {
  var label = sites_pathLabel(showFullPath ? p.path : (p.path.length > 1 ? p.path : '/'));
  return /^http:\\/\\//.test(p.url || '') ? label + ' (http)' : label;
}

// A URL without https://, but with http:// so the two stay apart.
function sites_displayUrl(url) {
  return url.replace(/^https:\\/\\//, '');
}

function sites_pathLabel(path) {
  return path === '/' ? '/ (home page)' : path;
}

function sites_changeItem(c, host) {
  return {
    at: c.at,
    path: c.path || '/',
    version: 'version ' + c.version + (sites_window(c.viewport) ? ' (window ' + sites_window(c.viewport) + ')' : ''),
    compareLabel: 'Compare with version ' + (c.version - 1),
    compareHash: '#/diff/' + c.previousCaptureId + '/' + c.captureId,
    historyHash: sites_historyHash(host, c.url),
    // sites PR 47: an error answer of the site is no edit of the page.
    status: c.httpStatus >= 400 ? 'HTTP ' + c.httpStatus : '',
  };
}

// The places of the page that differ, before and after; null when none are known (phase
// 0360). The sentence about hidden text is the one of src/hidden-text.js.
function sites_changePlaces(c) {
  if (c.places.length === 0) return null;
  var box = document.createElement('div');
  box.className = 'sites-change__places';
  function line(text, first) {
    var p = document.createElement('p');
    if (first) p.className = 'sites-change__first';
    p.textContent = text;
    box.appendChild(p);
  }
  if (c.hiddenOnly) line('Only text that the page hides has changed. A visitor sees it after a click, or not at all.');
  c.places.forEach(function(place) {
    if (place.hidden && !c.hiddenOnly) line('Hidden on the page:', true);
    line('Before: ' + (place.before || '(no text)'), true);
    line('Now: ' + (place.after || '(no text)'));
  });
  var more = c.placeCount - c.places.length;
  if (more > 0) line('And ' + more + ' more place' + (more === 1 ? '' : 's'), true);
  return box;
}

// The window of a capture, such as "390 x 844"; empty for the usual 1280 x 720.
function sites_window(viewport) {
  if (!viewport || (viewport.width === 1280 && viewport.height === 720)) return '';
  return viewport.width + ' x ' + viewport.height;
}

// ["2 versions", "1 version in a window of 390 x 844"]: each size has its own.
function sites_versionCounts(h) {
  var sizes = {};
  h.versions.forEach(function(v) {
    var size = sites_window(v.viewport);
    sizes[size] = (sizes[size] || 0) + 1;
  });
  var others = Object.keys(sizes).filter(function(size) { return size; });
  return (sizes[''] || !others.length ? [sites_plural(sizes[''] || 0, 'version')] : [])
    .concat(others.map(function(size) { return sites_plural(sizes[size], 'version') + ' in a window of ' + size; }));
}

function sites_historyCounts(h) {
  return [sites_plural(h.captures, 'capture')].concat(sites_versionCounts(h)).join(' \\u00b7 ');
}

// The heading of a version. All its captures can be error answers (HTTP 400 or above).
function sites_versionLabel(v) {
  var name = 'Version ' + v.number + (sites_window(v.viewport) ? ' \\u00b7 window ' + sites_window(v.viewport) : '');
  var caps = v.captures || [];
  var errors = caps.filter(function(c) { return c.httpStatus >= 400; });
  if (caps.length && errors.length === caps.length) {
    return name + ' \\u00b7 error answer (HTTP ' + errors[0].httpStatus + ')';
  }
  return name;
}

function sites_captureStatus(h, id) {
  var found = null;
  (h.versions || []).forEach(function(v) {
    (v.captures || []).forEach(function(c) { if (c.id === id) found = c.httpStatus; });
  });
  return found;
}

// The latest capture before a time whose site answered below 400.
function sites_lastPageBefore(h, at) {
  var best = null;
  (h.versions || []).forEach(function(v) {
    (v.captures || []).forEach(function(c) {
      if (c.completedAt < at && !(c.httpStatus >= 400) && (!best || c.completedAt > best.completedAt)) best = c;
    });
  });
  return best;
}

var SITES_CHANGES_PAGE = 10;

function sites_loadChanges(host, list, more, before) {
  var q = '?limit=' + SITES_CHANGES_PAGE + (before ? '&before=' + encodeURIComponent(before) : '');
  more.disabled = true;
  apiFetch('/v1/sites/' + encodeURIComponent(host) + '/changes' + q).then(function(res) {
    if (!res || !res.ok) throw new Error('status');
    return res.json();
  }).then(function(data) {
    var section = document.getElementById('site-changes');
    if (!section) return;
    if (!before && data.changes.length === 0) { section.hidden = true; return; }
    section.hidden = false;
    var firstNew = null;
    data.changes.forEach(function(c) {
      var item = sites_changeItem(c, host);
      var li = document.createElement('li');
      if (!firstNew) { firstNew = li; li.tabIndex = -1; }
      li.appendChild(sites_timeEl(item.at, true));
      li.appendChild(document.createTextNode(' \\u00b7 '));
      var page = document.createElement('a');
      page.href = item.historyHash;
      page.className = 'sites-change__page';
      page.textContent = sites_pathLabel(item.path);
      li.appendChild(page);
      li.appendChild(document.createTextNode(' \\u00b7 ' + item.version + (item.status ? ' \\u00b7 ' + item.status : '') + ' \\u00b7 '));
      var cmp = document.createElement('a');
      cmp.href = item.compareHash;
      cmp.textContent = item.compareLabel;
      li.appendChild(cmp);
      var places = sites_changePlaces(c);
      if (places) li.appendChild(places);
      list.appendChild(li);
    });
    more.hidden = !data.nextBefore;
    more.disabled = false;
    // Focus would fall back to the page when the button hides itself (UX re-review, P3).
    if (before && firstNew) firstNew.focus();
    more.onclick = function() { sites_loadChanges(host, list, more, data.nextBefore); };
  }).catch(function() {
    var section = document.getElementById('site-changes');
    if (section && !before) section.hidden = true;
    more.disabled = false;
  });
}

// A title is text in a spreadsheet, also when it starts like a formula
function sites_inert(text) {
  return /^[=+\\-@]/.test(text || '') ? "'" + text : text || '';
}

// One row per capture, oldest first: the list an auditor or lawyer asks for.
function sites_historyCsv(h) {
  var rows = [];
  var add = function(c, number, textHash, viewport) {
    rows.push([c.completedAt, c.id, h.url || '', number, c.source, textHash || '', c.bundleHash || '',
      c.httpStatus == null ? '' : c.httpStatus, c.renderQuality || '', c.verifyUrl, sites_window(viewport) || '1280 x 720', sites_inert(c.title)]);
  };
  (h.versions || []).forEach(function(v) {
    (v.captures || []).forEach(function(c) { add(c, v.number, c.textHash || v.textHash, v.viewport); });
  });
  (h.withoutPage || []).forEach(function(c) { add(c, '', '', c.viewport); });
  rows.sort(function(a, b) { return a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0); });
  var cell = function(x) { var t = String(x); return /[",\\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  return ['captured_at,capture_id,url,version,source,text_hash,bundle_hash,http_status,render_quality,verify_url,window,title'].concat(rows.map(function(r) { return r.map(cell).join(','); })).join('\\n');
}

// One row per page of the site, in URL order: the list for an audit of the
// whole site. Pages a check left out have empty capture fields.
function sites_pagesCsv(pages) {
  var rows = (pages || []).slice().sort(function(a, b) { return a.url < b.url ? -1 : (a.url > b.url ? 1 : 0); }).map(function(p) {
    var last = p.last || {};
    return [p.url, p.path || '/', p.state, p.captures || 0, p.versions || 0,
      p.firstCaptureAt || '', p.lastCaptureAt || '', p.lastChangeAt || '',
      last.id || '', last.status || '', last.httpStatus || '', last.verifyUrl || '', sites_inert(last.title)];
  });
  var cell = function(x) { var t = String(x); return /[",\\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  return ['url,path,state,captures,versions,first_capture_at,last_capture_at,last_change_at,latest_capture_id,latest_status,latest_http_status,verify_url,latest_title']
    .concat(rows.map(function(r) { return r.map(cell).join(','); })).join('\\n');
}

// ---------------------------------------------------------------------------
// View state
// ---------------------------------------------------------------------------

var _sitesLiveEl = null;
var _sitesPages = [];
var _sitesHost = '';
var _sitesQualified = null;
var _sitesFilter = 'all';
var _sitesQuery = '';
var _sitesTreeSeq = 0;

function sites_announce(message) {
  if (!_sitesLiveEl) return;
  _sitesLiveEl.textContent = '';
  setTimeout(function() { if (_sitesLiveEl) _sitesLiveEl.textContent = message; }, 50);
}

// Day in UTC, like the capture records, the emails and the page history.
function sites_formatDate(isoStr) {
  if (!isoStr) return '';
  try {
    return new Date(isoStr).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
  } catch (e) {
    return isoStr;
  }
}

function sites_timeEl(isoStr, withTime) {
  var t = document.createElement('time');
  t.dateTime = isoStr;
  t.title = isoStr;
  t.textContent = withTime ? sites_formatDateTime(isoStr) : sites_formatDate(isoStr);
  return t;
}

// Date and time in UTC, for the page history, where two captures can fall on one day.
function sites_formatDateTime(isoStr) {
  if (!isoStr) return '';
  try {
    return new Date(isoStr).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC', timeZoneName: 'short' });
  } catch (e) {
    return isoStr;
  }
}

// Saves a CSV as {name}.csv, with the mark that makes Excel read it as UTF-8.
// Characters that a file name can't have become '-'.
function sites_saveCsv(name, csv) {
  var link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['\\ufeff' + csv], { type: 'text/csv' }));
  link.download = name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 90) + '.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(function() { URL.revokeObjectURL(link.href); }, 1000);
}

function sites_plural(n, word) {
  return n + ' ' + word + (n === 1 ? '' : 's');
}

// Small wording helpers (UX review, P3 polish).
function sites_attentionText(n) {
  return n + ' need' + (n === 1 ? 's' : '') + ' attention';
}

function sites_emptyMessage(filter, query) {
  if ((query || '').trim()) return 'No pages match.';
  if (filter === 'attention') return 'No pages need attention.';
  if (filter === 'changed') return 'No page has changed between two captures yet.';
  return 'No pages match.';
}

var SITES_RENDER_WORDS = { full: 'complete render', partial: 'partial render' };
function sites_renderWord(q) {
  return SITES_RENDER_WORDS[q] || q;
}

// www.example.com and example.com are two sites: point from one to the other.
function sites_otherHost(host) {
  return host.indexOf('www.') === 0 ? host.slice(4) : 'www.' + host;
}

function sites_view(title) {
  document.title = title + ' \\u2014 WRL';
  var view = document.getElementById('view');
  // Safe: clearing the static view container; no user or API data involved
  view.textContent = '';
  var liveEl = document.createElement('div');
  liveEl.setAttribute('aria-live', 'polite');
  liveEl.setAttribute('aria-atomic', 'true');
  liveEl.className = 'sr-only';
  view.appendChild(liveEl);
  _sitesLiveEl = liveEl;
  return view;
}

function sites_message(parent, text) {
  var p = document.createElement('p');
  p.className = 'sites-empty';
  p.textContent = text;
  parent.appendChild(p);
  return p;
}

// ---------------------------------------------------------------------------
// #/sites -- the list of sites
// ---------------------------------------------------------------------------

function renderSites(addHost) {
  var view = sites_view('Sites');
  var h1 = document.createElement('h1');
  h1.className = 'captures-heading';
  h1.tabIndex = -1;
  h1.textContent = 'Sites';
  view.appendChild(h1);
  h1.focus();

  var intro = document.createElement('p');
  intro.className = 'sites-intro';
  intro.textContent = 'All websites you captured, page by page. Choose one to see its pages and when they changed.' +
    (auth_canCapture() ? ' If one of them is your own, use Add a site: WRL then looks for new and changed pages every day or when you publish.' : '');
  view.appendChild(intro);

  _sitesRoom = null;
  if (auth_canCapture()) {
    var room = document.createElement('p');
    room.id = 'sites-room';
    room.className = 'sites-hint';
    view.appendChild(room);
    view.appendChild(sites_addSiteForm(addHost));
  } else {
    view.appendChild(auth_lookOnly());
  }

  var list = document.createElement('div');
  list.id = 'sites-list';
  list.setAttribute('aria-busy', 'true');
  view.appendChild(list);
  sites_message(list, 'Loading sites\\u2026');
}

// How many sites the account has set up and how many it can have, from the list,
// with their host names; null until the list is there.
var _sitesRoom = null;

function sites_roomText() {
  return _sitesRoom.used.toLocaleString('en-US') + ' of ' + _sitesRoom.limit.toLocaleString('en-US') + ' sites are set up.';
}

function sites_showRoom(body) {
  _sitesRoom = { used: body.used || 0, limit: body.limit || 0, hosts: (body.data || []).filter(function(s) { return s.keptCurrent; }).map(function(s) { return s.host; }) };
  var el = document.getElementById('sites-room');
  if (!el || !_sitesRoom.used) return;
  var canGrow = _sitesRoom.limit < SITES_WITH_PAYMENT_METHOD;
  el.textContent = sites_roomText();
  if (_sitesRoom.used < _sitesRoom.limit) {
    if (canGrow) el.appendChild(document.createTextNode(' With a payment method you can set up ' + SITES_WITH_PAYMENT_METHOD + '.'));
    return;
  }
  el.appendChild(document.createTextNode(' To add another one, '));
  if (canGrow) {
    el.appendChild(document.createTextNode('add a payment method under '));
    el.appendChild(cases_link('#/billing', 'Billing'));
    el.appendChild(document.createTextNode(' for up to ' + SITES_WITH_PAYMENT_METHOD + ' sites, or '));
  }
  el.appendChild(document.createTextNode('choose "Stop keeping it current" in the Settings of one you no longer need.'));
}

// From this many websites on, the list has a box to find one (phase 0317).
var SITES_FIND_FROM = 11;

// Takes a part of a host name or a pasted address.
function sites_findSites(sites, query) {
  var host = query.trim().toLowerCase().replace(/^https?:\\/\\//, '').split('/')[0];
  return sites.filter(function(s) { return s.host.indexOf(host) !== -1; });
}

function sites_findBox(sites, list) {
  var row = document.createElement('div');
  row.className = 'sites-controls';
  var label = document.createElement('label');
  label.htmlFor = 'sites-find';
  label.className = 'sites-search-label';
  label.textContent = 'Find a website';
  row.appendChild(label);
  var box = document.createElement('input');
  box.type = 'search';
  box.id = 'sites-find';
  box.className = 'input sites-search';
  box.placeholder = 'example.com';
  box.autocomplete = 'off';
  box.addEventListener('input', function() {
    if (box.value.trim() === '') { sites_showSites(list, sites); return; }
    var found = sites_findSites(sites, box.value);
    list.textContent = '';
    if (found.length === 0) sites_message(list, 'No website matches.');
    else sites_appendRows(list, found);
    sites_announce(found.length === 0 ? 'No website matches.' : sites_plural(found.length, 'site') + '.');
  });
  row.appendChild(box);
  return row;
}

function sites_appendRows(list, sites) {
  var ul = document.createElement('ul');
  ul.className = 'sites-rows';
  sites.forEach(function(s) { ul.appendChild(sites_siteRow(s)); });
  list.appendChild(ul);
  return ul;
}

// Sites with settings first, under "Your sites" (sites PR 28).
function sites_splitSites(sites) {
  return {
    own: sites.filter(function(s) { return Boolean(s.keptCurrent); }),
    other: sites.filter(function(s) { return !s.keptCurrent; }),
  };
}

function sites_siteSecondLine(site) {
  var k = site.keptCurrent;
  if (!k) return '';
  var parts = [];
  if (k.onPublish && k.dailyCheck) parts.push('Sitemap checked once a day, publish hook set up.');
  else if (k.onPublish) parts.push('Publish hook set up.');
  else if (k.dailyCheck) parts.push('Sitemap checked once a day.');
  else parts.push('Not kept current.');
  if (site.attention > 0) parts.push(sites_plural(site.attention, 'page') + (site.attention === 1 ? ' needs' : ' need') + ' attention.');
  if (site.ownership === 'confirmed') parts.push('Ownership confirmed.');
  else if (site.ownership === 'failing') parts.push('Ownership check failing.');
  else if (site.ownership === 'ended') parts.push('Ownership verification ended.');
  return parts.join(' ');
}

// The list row says what the site page says (UX re-review, finding 5).
function sites_siteCounts(site) {
  var captured = site.capturedPages != null ? site.capturedPages : site.pages;
  if (site.sitemapPages != null) {
    return sites_count(site.sitemapPages, 'page') + ' in the sitemap \\u00b7 ' + captured.toLocaleString('en-US') + ' captured';
  }
  return sites_count(captured, 'page') + ' captured \\u00b7 ' + sites_count(site.captures, 'capture');
}

// "Changed" gets a count like "Needs attention" (UX re-review, P3).
function sites_changedLabel(pages) {
  return 'Changed (' + pages.filter(function(p) { return p.versions > 1; }).length + ')';
}

function sites_siteRow(site) {
  var li = document.createElement('li');
  li.className = 'sites-row';
  var a = document.createElement('a');
  a.className = 'sites-host';
  a.href = '#/sites/' + encodeURIComponent(site.host);
  a.textContent = site.host;
  li.appendChild(a);
  var meta = document.createElement('span');
  meta.className = 'sites-meta';
  meta.appendChild(document.createTextNode(
    sites_siteCounts(site) +
    (site.lastCaptureAt ? ' \\u00b7 last capture ' : '')));
  if (site.lastCaptureAt) meta.appendChild(sites_timeEl(site.lastCaptureAt));
  li.appendChild(meta);
  var second = sites_siteSecondLine(site);
  if (second) {
    var line = document.createElement('span');
    line.className = 'sites-meta sites-row__second';
    line.textContent = second;
    li.appendChild(line);
  }
  return li;
}

function sites_groupHeading(list, text) {
  var h2 = document.createElement('h2');
  h2.className = 'sites-group-heading';
  h2.textContent = text;
  list.appendChild(h2);
}

function sites_showSites(list, sites) {
  list.textContent = '';
  sites_announce(sites_plural(sites.length, 'site') + '.');
  var groups = sites_splitSites(sites);
  if (groups.own.length > 0) {
    sites_groupHeading(list, 'Your sites');
    sites_appendRows(list, groups.own);
    if (groups.other.length === 0) return;
    sites_groupHeading(list, 'Other websites you captured');
  }
  var folded = sites_foldSites(groups.other);
  sites_appendRows(list, folded.main);
  if (folded.small.length === 0) return;
  var more = document.createElement('button');
  more.type = 'button';
  more.className = 'btn btn--ghost btn--sm sites-more';
  more.setAttribute('aria-expanded', 'false');
  more.setAttribute('aria-controls', 'sites-small');
  more.textContent = sites_plural(folded.small.length, 'other site') + ' with 1 or 2 pages';
  list.appendChild(more);
  var smallUl = sites_appendRows(list, folded.small);
  smallUl.id = 'sites-small';
  smallUl.hidden = true;
  more.addEventListener('click', function() {
    var open = more.getAttribute('aria-expanded') === 'true';
    more.setAttribute('aria-expanded', open ? 'false' : 'true');
    smallUl.hidden = open;
  });
}

function mountSites() {
  apiFetch('/v1/sites').then(function(res) {
    if (!res) return;
    if (!res.ok) throw new Error('status ' + res.status);
    return res.json();
  }).then(function(body) {
    if (!body) return;
    var list = document.getElementById('sites-list');
    if (!list) return;
    list.textContent = '';
    list.removeAttribute('aria-busy');
    var sites = body.data || [];
    sites_showRoom(body);
    if (sites.length === 0) {
      sites_message(list, auth_canCapture() ? 'No sites yet. Choose Add a site and enter your website\\'s address. WRL reads its sitemap and tells you what capturing it costs.' : 'No sites yet.');
      sites_announce('No sites yet.');
      return;
    }
    if (sites.length >= SITES_FIND_FROM) list.parentNode.insertBefore(sites_findBox(sites, list), list);
    sites_showSites(list, sites);
  }).catch(function() {
    var list = document.getElementById('sites-list');
    if (!list) return;
    list.textContent = '';
    list.removeAttribute('aria-busy');
    sites_message(list, 'Could not load your sites. Reload the page to try again.');
  });
}

// ---------------------------------------------------------------------------
// #/sites/{host} -- the tree of one site
// ---------------------------------------------------------------------------

function renderSite(host) {
  var view = sites_view(host);
  _sitesHost = host;
  _sitesQualified = null;
  _sitesPages = [];
  _sitesFilter = 'all';
  _sitesQuery = '';

  var back = document.createElement('a');
  back.href = '#/sites';
  back.className = 'detail-back-link';
  back.textContent = '\\u2190 All sites';
  view.appendChild(back);

  var h1 = document.createElement('h1');
  h1.className = 'captures-heading';
  h1.tabIndex = -1;
  h1.textContent = host;
  view.appendChild(h1);
  h1.focus();

  var summary = document.createElement('p');
  summary.id = 'site-summary';
  summary.className = 'sites-summary';
  view.appendChild(summary);

  var current = document.createElement('p');
  current.id = 'site-current';
  current.className = 'sites-current';
  view.appendChild(current);

  var actions = document.createElement('div');
  actions.className = 'sites-actions';
  // Hidden until the settings are known (sites_applyCheckControls).
  var checkBtn = document.createElement('button');
  checkBtn.type = 'button';
  checkBtn.id = 'site-check-now';
  checkBtn.className = 'btn btn--primary btn--sm';
  checkBtn.textContent = 'Check the sitemap now';
  checkBtn.hidden = true;
  checkBtn.addEventListener('click', function() { sites_requestCheck(host, checkBtn, current); });
  actions.appendChild(checkBtn);
  var setupLink = document.createElement('a');
  setupLink.id = 'site-setup';
  setupLink.className = 'btn btn--primary btn--sm';
  setupLink.hidden = true;
  actions.appendChild(setupLink);
  var settingsLink = document.createElement('a');
  settingsLink.id = 'site-settings-link';
  settingsLink.className = 'btn btn--ghost btn--sm';
  settingsLink.href = '#/sites/' + encodeURIComponent(host) + '/settings';
  settingsLink.textContent = 'Settings';
  actions.appendChild(settingsLink);
  var changesLink = document.createElement('a');
  changesLink.id = 'site-changes-link';
  changesLink.className = 'btn btn--ghost btn--sm';
  changesLink.href = '#/sites/' + encodeURIComponent(host) + '/settings?section=changes';
  changesLink.textContent = 'Email me when a page changes';
  actions.appendChild(changesLink);
  var pagesCsvBtn = document.createElement('button');
  pagesCsvBtn.id = 'site-pages-csv';
  pagesCsvBtn.type = 'button';
  pagesCsvBtn.className = 'btn btn--ghost btn--sm';
  pagesCsvBtn.textContent = 'Download pages (CSV)';
  pagesCsvBtn.addEventListener('click', function() {
    sites_saveCsv('wrl-pages-' + host, sites_pagesCsv(_sitesPages));
  });
  actions.appendChild(pagesCsvBtn);
  var intoCase = many_siteButton(host);
  intoCase.button.className += ' btn--sm';
  actions.appendChild(intoCase.button);
  view.appendChild(actions);
  view.appendChild(intoCase.panel);
  var checkHint = document.createElement('p');
  checkHint.id = 'site-check-hint';
  checkHint.className = 'sites-hint';
  view.appendChild(checkHint);

  var changes = document.createElement('section');
  changes.id = 'site-changes';
  changes.className = 'sites-changes';
  changes.hidden = true;
  var changesHeading = document.createElement('h2');
  changesHeading.textContent = 'Recent changes';
  changes.appendChild(changesHeading);
  var changesHint = document.createElement('p');
  changesHint.className = 'sites-hint';
  changesHint.textContent = 'Captures whose text differs from the capture of the same page before, newest first.';
  changes.appendChild(changesHint);
  var changesList = document.createElement('ol');
  changesList.className = 'sites-changes__list';
  changes.appendChild(changesList);
  var changesMore = document.createElement('button');
  changesMore.type = 'button';
  changesMore.className = 'btn btn--ghost btn--sm';
  changesMore.textContent = 'Show older changes';
  changesMore.hidden = true;
  changes.appendChild(changesMore);
  view.appendChild(changes);
  sites_loadChanges(host, changesList, changesMore, null);

  var controls = document.createElement('div');
  controls.id = 'site-controls';
  controls.className = 'sites-controls';

  var group = document.createElement('div');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Show');
  group.className = 'sites-filters';
  [['all', 'All pages'], ['attention', 'Needs attention'], ['changed', 'Changed'], ['notcaptured', 'Not captured'], ['notinsitemap', 'Not in the sitemap']].forEach(function(f) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn--ghost btn--sm sites-filter';
    b.dataset.filter = f[0];
    b.setAttribute('aria-pressed', f[0] === 'all' ? 'true' : 'false');
    b.textContent = f[1];
    if (f[0] === 'notcaptured' || f[0] === 'notinsitemap') b.hidden = true;
    b.addEventListener('click', function() {
      _sitesFilter = f[0];
      var all = group.querySelectorAll('button');
      for (var i = 0; i < all.length; i++) all[i].setAttribute('aria-pressed', all[i] === b ? 'true' : 'false');
      sites_renderPages();
    });
    group.appendChild(b);
  });
  controls.appendChild(group);

  var label = document.createElement('label');
  label.htmlFor = 'sites-search';
  label.className = 'sites-search-label';
  label.textContent = 'Find a page';
  controls.appendChild(label);
  var search = document.createElement('input');
  search.type = 'search';
  search.id = 'sites-search';
  search.className = 'input sites-search';
  search.placeholder = '/pricing or a full URL';
  search.autocomplete = 'off';
  search.addEventListener('input', function() {
    _sitesQuery = search.value;
    sites_renderPages();
  });
  controls.appendChild(search);
  view.appendChild(controls);

  var pagesEl = document.createElement('div');
  pagesEl.id = 'site-pages';
  pagesEl.setAttribute('aria-busy', 'true');
  view.appendChild(pagesEl);
  sites_message(pagesEl, 'Loading pages\\u2026');
}

// The header's counts (UX review, finding 6): from the sitemap once a check
// has read it, so the header and the tree of sitemap pages agree.
// Pages with at least one complete capture (UX re-review, finding 5): a page
// with only failed attempts is not captured.
function sites_capturedPages(pages) {
  return (pages || []).filter(function(p) { return p.captures > 0; }).length;
}

// captured: pages with a capture; elsewhere: those of them the sitemap doesn't list
function sites_summaryCounts(site, lc, captured, elsewhere) {
  var attention = sites_attentionText(site.attention);
  if (lc && !lc.error && lc.pagesRead) {
    var done = typeof captured === 'number' ? captured : site.pages;
    var outside = lc.notInSitemapCount || 0;
    var missing = lc.pagesRead - (done - (typeof elsewhere === 'number' ? elsewhere : outside));
    return [
      sites_count(lc.pagesRead, 'page') + ' in the sitemap',
      done.toLocaleString('en-US') + ' captured',
      missing > 0 ? missing.toLocaleString('en-US') + ' not captured' : '',
      outside ? outside.toLocaleString('en-US') + ' not in the sitemap' : '',
      attention,
    ].filter(Boolean).join(' \\u00b7 ');
  }
  return sites_plural(site.pages, 'page') + ' \\u00b7 ' + sites_plural(site.captures, 'capture') + ' \\u00b7 ' + attention;
}

// The live region reads the header's counts (sites PR 34), with commas in
// place of the separators.
function sites_announceCounts(site, lc, captured, elsewhere) {
  return sites_summaryCounts(site, lc, captured, elsewhere).split(' \\u00b7 ').join(', ') + '.';
}

// The server keeps 100 of the pages a check left out: say when there are more.
function sites_notCapturedLabel(shown, lc) {
  var more = lc && Array.isArray(lc.leftOut) && lc.leftOutCount > lc.leftOut.length;
  return 'Not captured (' + shown + (more ? '+' : '') + ')';
}

function sites_renderSummary(site, lastCheck, captured, elsewhere) {
  var el = document.getElementById('site-summary');
  if (!el) return;
  el.textContent = '';
  el.appendChild(document.createTextNode(sites_summaryCounts(site, lastCheck, captured, elsewhere)));
  if (site.lastChangeAt) {
    el.appendChild(document.createTextNode(' \\u00b7 last text change '));
    el.appendChild(sites_timeEl(site.lastChangeAt));
  }
  if (site.lastCaptureAt) {
    el.appendChild(document.createTextNode(' \\u00b7 last capture '));
    el.appendChild(sites_timeEl(site.lastCaptureAt));
  }
  var attentionBtn = document.querySelector('.sites-filter[data-filter="attention"]');
  if (attentionBtn) attentionBtn.textContent = 'Needs attention (' + site.attention + ')';
}

var SITES_DOCS = 'https://docs.webresourceledger.com';

// The next step for a page (UX review, finding 8): capture it again when it
// needs attention, capture it now when the sitemap lists it without a capture.
function sites_pageAction(p) {
  if (p.state === 'failed') return { label: 'Capture again', why: SITES_DOCS + '/limits/#why-captures-fail' };
  if (p.state === 'partial') return { label: 'Capture again', why: SITES_DOCS + '/verification/#partial-captures' };
  if (p.state === 'error_status') return { label: 'Capture again', why: SITES_DOCS + '/verification/#captures-of-an-error-answer' };
  if (p.state === 'not_captured') return { label: 'Capture now', why: null };
  return null;
}

// Docs links from the Sites views open in a new tab, so the dashboard stays
// where it was (UX re-review, finding 11).
function sites_docsLink(link) {
  link.target = '_blank';
  link.rel = 'noopener';
  sites_newTabHint(link);
  return link;
}

// The history's capture button has the tree's name: "Capture again" once
// WRL has captured or tried to capture the page.
function sites_historyButtonLabel(h) {
  return h.captures > 0 || h.attempts.length > 0 ? 'Capture again' : 'Capture now';
}

// An attempt that did not complete shows its reason, or its status when it
// has none.
function sites_attemptText(x) {
  if (x.error) return x.error;
  var s = String(x.status || 'failed');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function sites_historyAnnouncement(h) {
  if (h.versions.length) return sites_versionCounts(h).join(', ') + '.';
  if (h.captures) return 'No capture shows the page.';
  if (!h.attempts.length) return 'No capture yet.';
  return 'No capture yet. ' + sites_plural(h.attempts.length, 'attempt') + ' did not complete.';
}

// One capture of one page through POST /v1/captures: a site check would create
// settings for a site that has none. It sends the site's qualified timestamp
// choice, which that route doesn't look up (phase 0285).
function sites_captureButton(url, label, statusEl) {
  var b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn btn--ghost btn--sm sites-capture-one';
  b.textContent = label;
  b.setAttribute('aria-label', label + ': ' + url);
  b.addEventListener('click', function() {
    b.disabled = true;
    sites_send('/v1/captures', 'POST', submit_captureBody(url, _sitesQualified)).then(function(r) {
      if (!r.res) { b.disabled = false; return; }
      if (!r.res.ok) {
        b.disabled = false;
        statusEl.textContent = sites_problem(r.res, r.data, 'Could not start the capture');
      } else {
        b.textContent = 'Capture started';
        b.setAttribute('aria-label', 'Capture started: ' + url);
        statusEl.textContent = '1 capture started. Reload the page in about a minute to see it.';
      }
      sites_announce(statusEl.textContent);
    }).catch(function() { b.disabled = false; statusEl.textContent = 'Connection failed.'; });
  });
  return b;
}

function sites_pageRow(p, showFullPath) {
  var li = document.createElement('li');
  li.className = 'sites-page';
  var a = document.createElement(p.last ? 'a' : 'span');
  a.className = 'sites-page-link';
  if (p.last) a.href = sites_historyHash(_sitesHost, p.url);
  a.textContent = sites_pageLabel(p, showFullPath);
  a.setAttribute('aria-label', p.url + (p.last ? ', page history' : ', not captured yet'));
  li.appendChild(a);

  var label = sites_stateLabel(p);
  var badge = document.createElement('span');
  badge.className = 'badge ' + label.cls;
  badge.textContent = label.text;
  li.appendChild(badge);

  var meta = document.createElement('span');
  meta.className = 'sites-meta';
  var parts = p.last ? [sites_plural(p.captures, 'capture'), sites_plural(p.versions, 'version')] : ['in the sitemap, no capture yet'];
  meta.appendChild(document.createTextNode(parts.join(' \\u00b7 ')));
  if (p.versions > 1 && p.lastChangeAt) {
    meta.appendChild(document.createTextNode(' \\u00b7 changed '));
    meta.appendChild(sites_timeEl(p.lastChangeAt));
  }
  if (p.lastCaptureAt) {
    meta.appendChild(document.createTextNode(' \\u00b7 last capture '));
    meta.appendChild(sites_timeEl(p.lastCaptureAt));
  }
  if (p.notInSitemap) meta.appendChild(document.createTextNode(' \\u00b7 ' + 'not in the sitemap'));
  li.appendChild(meta);
  var action = sites_pageAction(p);
  if (action) {
    if (action.why) {
      var why = document.createElement('a');
      why.href = action.why;
      why.className = 'sites-why';
      why.textContent = 'Why?';
      why.setAttribute('aria-label', 'Why: ' + label.text);
      sites_docsLink(why);
      li.appendChild(why);
    }
    var rowStatus = document.createElement('span');
    rowStatus.className = 'sites-hint sites-row-status';
    li.appendChild(sites_captureButton(p.url, action.label, rowStatus));
    li.appendChild(rowStatus);
  }
  return li;
}

function sites_folderRow(node) {
  var li = document.createElement('li');
  li.className = 'sites-folder';
  var listId = 'sites-folder-' + (++_sitesTreeSeq);
  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'sites-folder-toggle';
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', listId);
  btn.textContent = node.name + '/';
  li.appendChild(btn);

  var meta = document.createElement('span');
  meta.className = 'sites-meta';
  meta.appendChild(document.createTextNode(
    sites_plural(node.sums.pages, 'page') + ' \\u00b7 ' + sites_plural(node.sums.captures, 'capture')));
  if (node.sums.attention > 0) {
    meta.appendChild(document.createTextNode(' \\u00b7 ' + node.sums.attention + ' need' + (node.sums.attention === 1 ? 's' : '') + ' attention'));
  }
  if (node.sums.lastCaptureAt) {
    meta.appendChild(document.createTextNode(' \\u00b7 last capture '));
    meta.appendChild(sites_timeEl(node.sums.lastCaptureAt));
  }
  li.appendChild(meta);

  var ul = document.createElement('ul');
  ul.id = listId;
  ul.className = 'sites-tree';
  ul.hidden = true;
  li.appendChild(ul);
  var filled = false;
  btn.addEventListener('click', function() {
    var open = btn.getAttribute('aria-expanded') === 'true';
    if (!open && !filled) {
      sites_fillNode(ul, node);
      filled = true;
    }
    btn.setAttribute('aria-expanded', open ? 'false' : 'true');
    ul.hidden = open;
  });
  return li;
}

// Names and paths with numbers in them by value: page2 before page10, ?a=2
// before ?a=10 (sites PR 38).
function sites_nameCompare(a, b) {
  return a.localeCompare(b, 'en', { numeric: true });
}

// The one page under a node, however deep, or null when it holds more
// (sites PR 38): such a folder is shown as that page.
function sites_onlyPage(node) {
  if (!node || node.sums.pages !== 1) return null;
  while (node) {
    if (node.pages.length === 1) return node.pages[0];
    var next = null;
    for (var k in node.children) {
      if (node.children[k].sums.pages === 1) { next = node.children[k]; break; }
    }
    node = next;
  }
  return null;
}

// Rows of one node: its own pages first, then subfolders and single pages by
// name. A child that holds one page, however deep, is shown as that page.
function sites_fillNode(ul, node) {
  node.pages.slice().sort(function(a, b) { return sites_nameCompare(a.path || '', b.path || ''); })
    .forEach(function(p) { ul.appendChild(sites_pageRow(p, true)); });
  var names = Object.keys(node.children).sort(sites_nameCompare);
  var shown = 0;
  function addRows(limit) {
    var end = Math.min(names.length, shown + limit);
    for (; shown < end; shown++) {
      var child = node.children[names[shown]];
      var single = sites_onlyPage(child);
      if (single) {
        ul.appendChild(sites_pageRow(single, true));
      } else {
        ul.appendChild(sites_folderRow(child));
      }
    }
  }
  addRows(SITES_FOLDER_PAGE_SIZE);
  if (shown < names.length) {
    var moreLi = document.createElement('li');
    var more = document.createElement('button');
    more.type = 'button';
    more.className = 'btn btn--ghost btn--sm';
    more.textContent = 'Show ' + Math.min(SITES_FOLDER_PAGE_SIZE, names.length - shown) + ' more';
    more.addEventListener('click', function() {
      moreLi.remove();
      addRows(SITES_FOLDER_PAGE_SIZE);
      if (shown < names.length) {
        more.textContent = 'Show ' + Math.min(SITES_FOLDER_PAGE_SIZE, names.length - shown) + ' more';
        ul.appendChild(moreLi);
      }
    });
    moreLi.appendChild(more);
    ul.appendChild(moreLi);
  }
}

function sites_renderPages() {
  var el = document.getElementById('site-pages');
  if (!el) return;
  el.textContent = '';
  el.removeAttribute('aria-busy');
  _sitesTreeSeq = 0;
  if (_sitesFilter === 'all' && !_sitesQuery.trim()) {
    if (_sitesPages.length === 0) {
      sites_message(el, 'No captures yet. They show up here as they complete.');
      return;
    }
    var ul = document.createElement('ul');
    ul.className = 'sites-tree sites-tree--root';
    sites_fillNode(ul, sites_buildTree(_sitesPages));
    el.appendChild(ul);
    return;
  }
  var matches = sites_filterPages(_sitesPages, _sitesFilter, _sitesQuery, _sitesHost);
  if (matches.length === 0) {
    sites_message(el, sites_emptyMessage(_sitesFilter, _sitesQuery));
  } else {
    var flat = document.createElement('ul');
    flat.className = 'sites-tree';
    matches.forEach(function(p) { flat.appendChild(sites_pageRow(p, true)); });
    el.appendChild(flat);
  }
  sites_announce(sites_plural(matches.length, 'page') + ' shown.');
}

function mountSite(host, tries) {
  var path = '/v1/sites/' + encodeURIComponent(host);
  Promise.all([
    apiFetch(path),
    apiFetch(path + '/pages?limit=5000'),
  ]).then(function(responses) {
    if (!responses[0] || !responses[1]) return null;
    if (responses[0].status === 404) return { notFound: true };
    if (!responses[0].ok || !responses[1].ok) throw new Error('status');
    return Promise.all([responses[0].json(), responses[1].json()]);
  }).then(function(result) {
    if (!result) return;
    var el = document.getElementById('site-pages');
    if (!el) return;
    if (result.notFound) {
      sites_showUnknownSite(host);
      el.textContent = '';
      el.removeAttribute('aria-busy');
      var none = sites_message(el, 'Your account has no captures of ' + host + '. A site is one host name, so ');
      var alt = document.createElement('a');
      alt.href = '#/sites/' + encodeURIComponent(sites_otherHost(host));
      alt.textContent = sites_otherHost(host);
      none.appendChild(alt);
      none.appendChild(document.createTextNode(' is another site.'));
      return;
    }
    var lcNis = result[0].settings && result[0].settings.lastCheck;
    var capturedCount = sites_capturedPages(result[1].data || []);
    // The check names 100 of the pages the sitemap doesn't list
    var elsewhere = lcNis && lcNis.notInSitemapCount <= 100
      ? sites_capturedPages(sites_markNotInSitemap(result[1].data || [], lcNis).filter(function(p) { return p.notInSitemap; }))
      : undefined;
    sites_renderSummary(result[0], lcNis, capturedCount, elsewhere);
    sites_renderCurrent(result[0].settings, result[0].ownership || null);
    sites_applyCheckControls(result[0].settings, host);
    sites_pollWhileQueued(host, result[0].settings, tries || 0, result[0].states);
    _sitesQualified = result[0].settings ? result[0].settings.qualifiedTimestamp : null;
    _sitesPages = sites_markOutOfDate(result[1].data || [], result[0].settings && result[0].settings.lastCheck);
    _sitesPages = sites_markNotInSitemap(_sitesPages, lcNis);
    var changedBtn = document.querySelector('.sites-filter[data-filter="changed"]');
    if (changedBtn) changedBtn.textContent = sites_changedLabel(_sitesPages);
    var nisShown = _sitesPages.filter(function(p) { return p.notInSitemap; }).length;
    if (nisShown > 0) {
      var nisBtn = document.querySelector('.sites-filter[data-filter="notinsitemap"]');
      if (nisBtn) { nisBtn.hidden = false; nisBtn.textContent = sites_notInSitemapLabel(nisShown, lcNis); }
    }
    var missing = sites_notCapturedPages(result[0].settings && result[0].settings.lastCheck, _sitesPages, host);
    if (missing.length > 0) {
      _sitesPages = _sitesPages.concat(missing).sort(function(a, b) { return a.url < b.url ? -1 : (a.url > b.url ? 1 : 0); });
      var ncBtn = document.querySelector('.sites-filter[data-filter="notcaptured"]');
      if (ncBtn) { ncBtn.hidden = false; ncBtn.textContent = sites_notCapturedLabel(missing.length, result[0].settings.lastCheck); }
    }
    sites_renderPages();
    if (result[1].next) {
      sites_message(el, 'This site has more than 5,000 pages. The tree shows the first 5,000 in URL order.');
    }
    sites_announce(sites_announceCounts(result[0], lcNis, capturedCount, elsewhere));
  }).catch(function() {
    var el = document.getElementById('site-pages');
    if (!el) return;
    el.textContent = '';
    el.removeAttribute('aria-busy');
    sites_message(el, 'Could not load this site. Reload the page to try again.');
  });
}
// ---------------------------------------------------------------------------
// Keeping a site current (sites PR 6): header line, check button, Add a site
// ---------------------------------------------------------------------------

function sites_problem(res, data, fallback) {
  if (data && data.detail) return data.detail;
  return fallback + ' (HTTP ' + (res ? res.status : '?') + ').';
}

function sites_send(path, method, body) {
  var opts = { method: method, headers: {} };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  return apiFetch(path, opts).then(function(res) {
    if (!res) return { res: null, data: null };
    if (res.status === 204) return { res: res, data: null };
    return res.json().catch(function() { return null; }).then(function(data) { return { res: res, data: data }; });
  });
}

function sites_applyCheckControls(settings, host) {
  var c = sites_checkControls(settings, host);
  var btn = document.getElementById('site-check-now');
  var link = document.getElementById('site-setup');
  var hint = document.getElementById('site-check-hint');
  if (btn) btn.hidden = c.mode !== 'check';
  if (link) { link.hidden = c.mode !== 'setup'; link.textContent = c.label; link.href = c.href || '#'; }
  if (hint) hint.textContent = c.hint;
}

// A site the account has no captures of and no settings for (final staging
// pass, P3 14): Settings, the pages CSV, the filters and the search have
// nothing to work on, and Set up this site is the next step.
function sites_showUnknownSite(host) {
  ['site-settings-link', 'site-pages-csv', 'site-controls'].forEach(function(id) {
    var el = document.getElementById(id);
    if (el) el.hidden = true;
  });
  sites_applyCheckControls(null, host);
}

// While a check is queued or captures are pending the site page reloads its
// data every 15 seconds, and only while it is still on screen.
var _sitesPoll = null;
function sites_pollWhileQueued(host, settings, tries, states) {
  if (_sitesPoll) { clearTimeout(_sitesPoll); _sitesPoll = null; }
  if (!sites_shouldPoll(settings, states, tries)) return;
  _sitesPoll = setTimeout(function() {
    _sitesPoll = null;
    if (location.hash !== '#/sites/' + encodeURIComponent(host)) return;
    mountSite(host, tries + 1);
  }, 15000);
}

// Ownership on the site page (UX review, finding 14): only the states an owner acts on.
function sites_ownershipNote(own) {
  if (!own) return '';
  if (own.status === 'confirmed') return 'Ownership confirmed on ' + sites_formatDate(own.confirmedAt) + '.';
  if (own.status === 'failing') return 'Ownership check failing.';
  if (own.status === 'ended') return 'Ownership verification ended.';
  return '';
}

function sites_renderCurrent(settings, ownership) {
  var el = document.getElementById('site-current');
  if (!el) return;
  el.textContent = '';
  if (settings && !settings.hook && !settings.dailyCheck) {
    el.appendChild(document.createTextNode('This record is not kept current. '));
    var setUp = document.createElement('a');
    setUp.href = '#/sites/' + encodeURIComponent(_sitesHost) + '/settings';
    setUp.textContent = 'Set up a daily check or capture on publish';
    el.appendChild(setUp);
    el.appendChild(document.createTextNode('.'));
  } else {
    el.textContent = sites_keptCurrent(settings);
  }
  var ownNote = sites_ownershipNote(ownership);
  if (ownNote) {
    el.appendChild(document.createTextNode(' '));
    var ownLink = document.createElement('a');
    ownLink.href = '#/sites/' + encodeURIComponent(_sitesHost) + '/settings';
    ownLink.textContent = ownNote;
    el.appendChild(ownLink);
  }
  var queued = sites_queuedLine(settings);
  if (queued) {
    el.appendChild(document.createTextNode(' ' + queued));
  } else if (settings && settings.lastCheckAt) {
    el.appendChild(document.createTextNode(' Last check '));
    el.appendChild(sites_timeEl(settings.lastCheckAt));
    el.appendChild(document.createTextNode(': ' + sites_checkSummary(settings.lastCheck, sites_isKeptCurrent(settings), settings.maxCapturesPerCheck)));
  }
  if (settings && settings.dailyCheck) sites_offerSchedule(el, settings.lastCheck);
}

// A check goes by the sitemap, so it misses an edit that the sitemap doesn't show.
// A schedule captures all pages again; its form shows the cost before it is saved.
function sites_offerSchedule(el, lastCheck) {
  // Without dates in the sitemap the check's result has said it already
  if (!lastCheck || lastCheck.withLastmod !== 0) {
    el.appendChild(document.createTextNode(' A page that changes while its date in the sitemap stays the same is not captured again.'));
  }
  el.appendChild(document.createTextNode(' '));
  var host = _sitesHost;
  var link = document.createElement('a');
  link.href = '#/schedules';
  link.textContent = 'Capture all pages on a schedule';
  link.addEventListener('click', function() {
    var pages = lastCheck && lastCheck.pagesRead ? lastCheck.pagesRead : 0;
    schedules_openForm({
      urls: ['https://' + host + '/'],
      name: host,
      crawl: { scope: 'host', maxPages: Math.min(Math.max(pages, 100), CRAWLS_MAX_PAGES), sitemap: true },
    });
  });
  el.appendChild(link);
}

// Settings doesn't refresh itself, the site's page does (re-review, finding 7).
function sites_checkStartedText(onSettings) {
  return 'Check started. WRL reads the sitemap within about a minute and captures pages that have no capture yet or changed since. ' +
    (onSettings ? 'Open the site\u2019s page to follow it.' : 'This page updates by itself.');
}

function sites_requestCheck(host, btn, statusEl, onSettings) {
  btn.disabled = true;
  sites_send('/v1/sites/' + encodeURIComponent(host) + '/check', 'POST').then(function(r) {
    btn.disabled = false;
    if (!r.res) return;
    if (!r.res.ok) {
      statusEl.textContent = sites_problem(r.res, r.data, 'Could not start a check');
      sites_announce(statusEl.textContent);
      return;
    }
    statusEl.textContent = sites_checkStartedText(onSettings);
    sites_announce('Check started.');
    sites_pollWhileQueued(host, { checkRequestedAt: new Date().toISOString(), lastCheckAt: null, maxCapturesPerCheck: 0 }, 0);
  }).catch(function() {
    btn.disabled = false;
    statusEl.textContent = 'Connection failed.';
  });
}

// The toggle says what pressing it does (UX re-review, P3).
function sites_addToggleLabel(open) {
  return open ? 'Close the form' : 'Add a site';
}

function sites_addSiteForm(addHost) {
  var details = document.createElement('details');
  details.className = 'sites-add';
  var summary = document.createElement('summary');
  summary.className = 'btn btn--primary btn--sm sites-add__toggle';
  summary.textContent = sites_addToggleLabel(false);
  details.appendChild(summary);
  details.addEventListener('toggle', function() {
    summary.textContent = sites_addToggleLabel(details.open);
  });

  var form = document.createElement('form');
  form.className = 'sites-add__form';
  form.noValidate = true;
  var intro = document.createElement('p');
  intro.className = 'sites-add__intro';
  intro.textContent = 'Enter your website\\u2019s address. WRL reads its sitemap, tells you how many pages it lists and what capturing them costs, and then captures them in the background. No sitemap? ';
  var crawlLink = document.createElement('a');
  crawlLink.href = '#/crawls';
  crawlLink.textContent = 'Start a crawl instead';
  intro.appendChild(crawlLink);
  intro.appendChild(document.createTextNode(': it follows links.'));
  form.appendChild(intro);

  function field(id, labelText, type, placeholder) {
    var row = document.createElement('div');
    row.className = 'sites-field';
    var label = document.createElement('label');
    label.htmlFor = id;
    label.textContent = labelText;
    var input = document.createElement('input');
    input.type = type;
    input.id = id;
    input.className = 'input';
    input.placeholder = placeholder;
    input.autocomplete = 'off';
    row.appendChild(label);
    row.appendChild(input);
    form.appendChild(row);
    return { row: row, input: input };
  }
  var hostField = field('sites-add-host', 'Website address', 'text', 'example.com');
  var sitemapField = field('sites-add-sitemap', 'Sitemap address', 'url', 'https://example.com/sitemap.xml');
  sitemapField.row.hidden = true;
  // A sitemap address entered for one host is not the next host's (live test, P2-7).
  hostField.input.addEventListener('input', function() {
    sitemapField.row.hidden = true;
    sitemapField.input.value = '';
  });
  // #/sites?add=host from "Set up this site" on a site page
  if (addHost) { details.open = true; hostField.input.value = addHost; }

  var readBtn = document.createElement('button');
  readBtn.type = 'submit';
  readBtn.className = 'btn btn--primary btn--sm';
  readBtn.textContent = 'Read the sitemap';
  form.appendChild(readBtn);

  var status = document.createElement('p');
  status.className = 'sites-add__status';
  status.setAttribute('role', 'status');
  form.appendChild(status);

  var go = document.createElement('button');
  go.type = 'button';
  go.className = 'btn btn--primary btn--sm';
  go.hidden = true;
  form.appendChild(go);
  var openSite = document.createElement('a');
  openSite.className = 'btn btn--primary btn--sm';
  openSite.textContent = 'Open the site';
  openSite.hidden = true;
  form.appendChild(openSite);

  // sites PR 42: the sitemap's pages are on another host name; read again
  // for that name.
  var otherHost = null;
  var useOther = document.createElement('button');
  useOther.type = 'button';
  useOther.className = 'btn btn--ghost btn--sm';
  useOther.hidden = true;
  form.appendChild(useOther);
  useOther.addEventListener('click', function() {
    if (!otherHost) return;
    hostField.input.value = otherHost;
    sitemapField.row.hidden = true;
    sitemapField.input.value = '';
    readBtn.click();
  });

  // A site without a sitemap can be captured by following its links
  var crawlHost = null;
  var crawlInstead = document.createElement('button');
  crawlInstead.type = 'button';
  crawlInstead.className = 'btn btn--ghost btn--sm';
  crawlInstead.textContent = 'Crawl this website instead';
  crawlInstead.hidden = true;
  form.appendChild(crawlInstead);
  crawlInstead.addEventListener('click', function() {
    location.hash = '#/crawls?url=' + encodeURIComponent('https://' + crawlHost + '/');
  });

  var plan = null;
  form.addEventListener('submit', function(e) {
    e.preventDefault();
    go.hidden = true;
    crawlInstead.hidden = true;
    openSite.hidden = true;
    useOther.hidden = true;
    otherHost = null;
    plan = null;
    var host = sites_normalizeHost(hostField.input.value);
    if (!host) { status.textContent = 'Enter a website address such as example.com.'; return; }
    if (_sitesRoom && _sitesRoom.used && _sitesRoom.used >= _sitesRoom.limit && _sitesRoom.hosts.indexOf(host) === -1) {
      status.textContent = host + ' was not added: ' + sites_roomText();
      return;
    }
    var sitemapUrl = (!sitemapField.row.hidden && sitemapField.input.value.trim()) || ('https://' + host + '/sitemap.xml');
    readBtn.disabled = true;
    status.textContent = 'Reading ' + sitemapUrl + '\\u2026';
    Promise.all([
      sites_send('/v1/sites/' + encodeURIComponent(host) + '/sitemap', 'POST', { sitemapUrl: sitemapUrl }),
      apiFetch('/v1/account/usage').then(function(res) { return res && res.ok ? res.json() : null; }).catch(function() { return null; }),
      apiFetch('/v1/sites/' + encodeURIComponent(host)).then(function(res) { return res && res.ok ? res.json() : null; }).catch(function() { return null; }),
    ]).then(function(results) {
      readBtn.disabled = false;
      var r = results[0];
      if (!r.res) return;
      if (!r.res.ok || !r.data || typeof r.data.pages !== 'number') {
        status.textContent = 'WRL could not read a sitemap at ' + sitemapUrl + ': ' + sites_sentence(sites_problem(r.res, r.data, 'no sitemap')) + ' Enter the sitemap\\u2019s address and try again.';
        sitemapField.row.hidden = false;
        sitemapField.input.value = sitemapUrl;
        crawlHost = host;
        crawlInstead.hidden = false;
        var twin = sites_wwwTwin(host);
        if (twin && sitemapUrl === 'https://' + host + '/sitemap.xml') {
          status.textContent += ' Some sites serve their sitemap only under ' + twin + '.';
          otherHost = twin;
          useOther.textContent = 'Use ' + twin;
          useOther.hidden = false;
        }
        return;
      }
      var total = r.data.newPages;
      var run = sites_firstRun(total, results[1]);
      status.textContent = sites_sitemapLead(r.data, results[1]);
      if (r.data.pages === 0 && r.data.topOtherHost) {
        otherHost = r.data.topOtherHost;
        useOther.textContent = 'Use ' + r.data.topOtherHost;
        useOther.hidden = false;
      }
      var existing = results[2] && results[2].settings;
      if (existing) {
        status.textContent += ' ' + sites_alreadySetUpText(existing);
        openSite.href = '#/sites/' + encodeURIComponent(host);
        openSite.hidden = false;
        return;
      }
      if (total === 0) {
        // Every page is captured already: set the site up without a first run (live test, P1-3).
        if (r.data.pages > 0) {
          status.textContent += ' Turn on the daily check to capture new pages and those the sitemap dates later than their last capture.';
          plan = { host: host, sitemapUrl: sitemapUrl, count: 0 };
          go.textContent = 'Turn on the daily check';
          go.hidden = false;
        }
        return;
      }
      if (!run.label) {
        status.textContent += ' Add a payment method under Billing to capture them.';
        return;
      }
      var restNote = sites_firstRunNote(total, run, results[1]);
      status.textContent += ' ' + (restNote || sites_dailyNote());
      plan = { host: host, sitemapUrl: sitemapUrl, count: run.count };
      go.textContent = run.label;
      go.hidden = false;
    }).catch(function() {
      readBtn.disabled = false;
      status.textContent = 'Connection failed.';
    });
  });

  go.addEventListener('click', function() {
    if (!plan) return;
    var p = plan;
    go.disabled = true;
    var path = '/v1/sites/' + encodeURIComponent(p.host);
    // The first run captures the number on screen without raising the site's
    // cap per check, which stays the guard for later checks (sites PR 17).
    sites_send(path, 'PUT', { sitemapUrl: p.sitemapUrl, dailyCheck: true }).then(function(r) {
      if (!r.res) return null;
      if (!r.res.ok) throw new Error(sites_problem(r.res, r.data, 'Could not save the site'));
      return p.count > 0 ? sites_send(path + '/check', 'POST', { maxCaptures: p.count }) : { res: { ok: true } };
    }).then(function(r) {
      go.disabled = false;
      if (!r || !r.res) return;
      if (!r.res.ok) throw new Error(sites_problem(r.res, r.data, 'Could not start the check'));
      location.hash = '#/sites/' + encodeURIComponent(p.host);
    }).catch(function(err) {
      go.disabled = false;
      status.textContent = err && err.message ? err.message : 'Connection failed.';
    });
  });

  details.appendChild(form);
  return details;
}

// ---------------------------------------------------------------------------
// #/sites/{host}/settings -- sitemap, daily check, hook, cap, delay
// ---------------------------------------------------------------------------

function renderSiteSettings(host) {
  var view = sites_view('Settings for ' + host);
  var back = document.createElement('a');
  back.href = '#/sites/' + encodeURIComponent(host);
  back.className = 'detail-back-link';
  back.textContent = '\\u2190 ' + host;
  view.appendChild(back);

  var h1 = document.createElement('h1');
  h1.className = 'captures-heading';
  h1.tabIndex = -1;
  h1.textContent = 'Settings for ' + host;
  view.appendChild(h1);

  var body = document.createElement('div');
  body.id = 'site-settings';
  body.setAttribute('aria-busy', 'true');
  view.appendChild(body);
  sites_message(body, 'Loading settings\\u2026');
}

function mountSiteSettings(host) {
  qualified_loadAccount();
  apiFetch('/v1/sites/' + encodeURIComponent(host)).then(function(res) {
    if (!res) return null;
    if (res.status === 404) return { host: host, settings: null, ownership: null };
    if (!res.ok) throw new Error('status');
    return res.json();
  }).then(function(site) {
    if (!site) return;
    sites_buildSettings(host, site.settings, site.ownership || null);
  }).catch(function() {
    var body = document.getElementById('site-settings');
    if (!body) return;
    body.textContent = '';
    body.removeAttribute('aria-busy');
    sites_message(body, 'Could not load the settings. Reload the page to try again.');
  });
}

function sites_section(parent, title) {
  var section = document.createElement('section');
  section.className = 'sites-settings-section';
  var h2 = document.createElement('h2');
  h2.textContent = title;
  section.appendChild(h2);
  parent.appendChild(section);
  return section;
}

function sites_buildSettings(host, settings, ownership) {
  var body = document.getElementById('site-settings');
  if (!body) return;
  body.textContent = '';
  body.removeAttribute('aria-busy');
  var path = '/v1/sites/' + encodeURIComponent(host);
  var s = settings || { sitemapUrl: 'https://' + host + '/sitemap.xml', dailyCheck: false, maxCapturesPerCheck: 100, hookDelaySeconds: 60, qualifiedTimestamp: null, hook: null, lastCheck: null, lastCheckAt: null };

  var state = document.createElement('p');
  state.className = 'sites-current';
  state.id = 'sites-settings-current';
  state.textContent = sites_keptCurrent(settings);
  body.appendChild(state);
  _sitesSettingsNow = settings ? { dailyCheck: Boolean(settings.dailyCheck), hook: settings.hook || null, lastCheckAt: settings.lastCheckAt || null } : null;

  // --- Sitemap and checks ---
  var checks = sites_section(body, 'Sitemap and checks');
  var form = document.createElement('form');
  form.noValidate = true;
  function row(id, labelText, input, hint) {
    var r = document.createElement('div');
    r.className = 'sites-field';
    var label = document.createElement('label');
    label.htmlFor = id;
    label.textContent = labelText;
    input.id = id;
    r.appendChild(label);
    r.appendChild(input);
    if (hint) {
      var h = document.createElement('p');
      h.className = 'sites-hint';
      h.id = id + '-hint';
      h.textContent = hint;
      input.setAttribute('aria-describedby', h.id);
      r.appendChild(h);
    }
    form.appendChild(r);
  }
  var sitemap = document.createElement('input');
  sitemap.type = 'url';
  sitemap.className = 'input';
  sitemap.value = s.sitemapUrl;
  row('site-sitemap', 'Sitemap address', sitemap, 'Must be on ' + host + '. A sitemap index with child sitemaps works too.');

  var dailyRow = document.createElement('div');
  dailyRow.className = 'sites-field sites-field--check';
  var daily = document.createElement('input');
  daily.type = 'checkbox';
  daily.id = 'site-daily';
  daily.checked = Boolean(s.dailyCheck);
  var dailyLabel = document.createElement('label');
  dailyLabel.htmlFor = 'site-daily';
  dailyLabel.textContent = 'Check the sitemap once a day and capture pages that are new or have a later last-modified date';
  dailyRow.appendChild(daily);
  dailyRow.appendChild(dailyLabel);
  form.appendChild(dailyRow);

  var cap = document.createElement('input');
  cap.type = 'number';
  cap.min = '1';
  cap.max = '1000';
  cap.className = 'input input--short';
  cap.value = String(s.maxCapturesPerCheck);
  row('site-cap', 'Captures per check, at most', cap, 'Pages over this number wait for the next check. 1 to 1,000.');

  var delay = document.createElement('input');
  delay.type = 'number';
  delay.min = '0';
  delay.max = '600';
  delay.className = 'input input--short';
  delay.value = String(s.hookDelaySeconds);
  row('site-delay', 'Wait before capturing a published page, in seconds', delay, 'Gives caches and CDNs time to serve the new page. 0 to 600.');

  var qualified = qualified_select('site-qualified', s.qualifiedTimestamp);
  row('site-qualified', QUALIFIED_LABEL, qualified, 'For the captures of checks and of the publish hook. ' + QUALIFIED_PRICE + '.');

  var save = document.createElement('button');
  save.type = 'submit';
  save.className = 'btn btn--primary btn--sm';
  save.textContent = 'Save';
  form.appendChild(save);
  var saveStatus = document.createElement('p');
  saveStatus.setAttribute('role', 'status');
  saveStatus.className = 'sites-hint';
  form.appendChild(saveStatus);
  form.addEventListener('submit', function(e) {
    e.preventDefault();
    // An emptied number field is not 0 (live test, P3-13).
    if (!cap.value.trim() || !delay.value.trim()) {
      saveStatus.textContent = 'Fill in both numbers: captures per check (1 to 1,000) and the wait in seconds (0 to 600).';
      return;
    }
    save.disabled = true;
    sites_send(path, 'PUT', {
      sitemapUrl: sitemap.value.trim(),
      dailyCheck: daily.checked,
      maxCapturesPerCheck: Number(cap.value),
      hookDelaySeconds: Number(delay.value),
      qualifiedTimestamp: qualified_fromValue(qualified.value),
    }).then(function(r) {
      save.disabled = false;
      if (!r.res) return;
      if (!r.res.ok) { saveStatus.textContent = sites_settingsError(sites_problem(r.res, r.data, 'Could not save')); return; }
      var saved = r.data && r.data.settings;
      saveStatus.textContent = sites_savedText(_sitesSettingsNow, saved);
      state.textContent = sites_keptCurrent(saved);
      if (saved) _sitesSettingsNow = { dailyCheck: Boolean(saved.dailyCheck), hook: saved.hook || null, lastCheckAt: saved.lastCheckAt || null };
      sites_announce('Settings saved.');
      // The check button and the stop section need settings (live test, P3-11).
      if (!settings && saved) {
        var savedMessage = saveStatus.textContent;
        sites_buildSettings(host, saved, ownership);
        var rebuiltStatus = document.querySelector('#site-settings form [role="status"]');
        if (rebuiltStatus) rebuiltStatus.textContent = savedMessage;
      }
    }).catch(function() { save.disabled = false; saveStatus.textContent = 'Connection failed.'; });
  });
  checks.appendChild(form);

  var last = document.createElement('p');
  last.className = 'sites-hint';
  if (s.lastCheckAt) {
    last.appendChild(document.createTextNode('Last check '));
    last.appendChild(sites_timeEl(s.lastCheckAt));
    last.appendChild(document.createTextNode(': ' + sites_checkSummary(s.lastCheck, sites_isKeptCurrent(s), s.maxCapturesPerCheck)));
  } else {
    last.textContent = 'No check has run yet.';
  }
  checks.appendChild(last);
  var checkBtn = document.createElement('button');
  checkBtn.type = 'button';
  checkBtn.className = 'btn btn--ghost btn--sm';
  checkBtn.textContent = 'Check the sitemap now';
  checkBtn.addEventListener('click', function() { sites_requestCheck(host, checkBtn, last, true); });
  // Without settings a check would set the site up with defaults; Save first.
  if (settings) checks.appendChild(checkBtn);

  // --- Capture on publish ---
  var hookSection = sites_section(body, 'Capture on publish');
  var hookIntro = document.createElement('p');
  hookIntro.appendChild(document.createTextNode('Your CMS or deploy pipeline calls the hook URL after each publish: with the changed URLs, WRL captures those pages; without URLs, it checks the sitemap. '));
  var docsLink = document.createElement('a');
  docsLink.href = 'https://docs.webresourceledger.com/capture-on-publish/';
  docsLink.textContent = 'How to call it';
  sites_docsLink(docsLink);
  hookIntro.appendChild(docsLink);
  hookSection.appendChild(hookIntro);
  var hookBox = document.createElement('div');
  hookSection.appendChild(hookBox);
  sites_renderHook(host, hookBox, s.hook, null);

  // --- Ownership (sites PR 15) ---
  var ownSection = sites_section(body, 'Ownership');
  var ownBox = document.createElement('div');
  ownSection.appendChild(ownBox);
  sites_renderOwnership(host, ownBox, ownership);

  // --- Change notifications (phase 0311) ---
  changes_mountSite(sites_section(body, 'Change notifications'), host);

  // --- Stop ---
  if (settings) {
    var stop = sites_section(body, 'Stop keeping this site current');
    var stopText = document.createElement('p');
    stopText.textContent = 'Turns off the hook and the daily check. The captures of ' + host + ' stay in your account.';
    stop.appendChild(stopText);
    var stopBtn = document.createElement('button');
    stopBtn.type = 'button';
    stopBtn.className = 'btn btn--ghost btn--sm';
    stopBtn.textContent = 'Stop keeping it current';
    stopBtn.addEventListener('click', function() {
      if (!confirm('Turn off the hook and the daily check for ' + host + '? The captures stay.')) return;
      stopBtn.disabled = true;
      sites_send(path, 'DELETE').then(function(r) {
        stopBtn.disabled = false;
        if (!r.res) return;
        if (!r.res.ok) { stopText.textContent = sites_problem(r.res, r.data, 'Could not stop'); return; }
        location.hash = '#/sites/' + encodeURIComponent(host);
      }).catch(function() { stopBtn.disabled = false; stopText.textContent = 'Connection failed.'; });
    });
    stop.appendChild(stopBtn);
  }
  var h1 = document.querySelector('#view h1');
  if (h1) h1.focus();
}

// --- Ownership (sites PR 15): texts from the public-history spec's copy, in
// the form for the time before a public history can be turned on.
function sites_httpStatus(detail) {
  var m = new RegExp('HTTP ([0-9]{3})').exec(detail || '');
  return m ? m[1] : '?';
}

function sites_after(detail, marker) {
  var i = (detail || '').indexOf(marker);
  return i < 0 ? '' : detail.slice(i + marker.length);
}

function sites_ownershipReason(result, own, host) {
  var d = result.detail || '';
  var fileUrl = own.file.url;
  var dnsName = own.dns.name;
  if (result.method === 'dns') {
    switch (result.reason) {
      case 'found': return 'Ownership confirmed. WRL found the token in the DNS record.';
      case 'no_record': return 'WRL found no TXT record at ' + dnsName + '. If you just added it, wait a few minutes and check again. Some providers add the domain themselves, and the name field then takes only _wrl.';
      case 'no_token': return 'There is a TXT record at ' + dnsName + ', but its value is not the token. WRL found: ' + sites_after(d, 'has another value: ');
      default: return 'The DNS lookup failed. Try again in a few minutes.';
    }
  }
  switch (result.reason) {
    case 'found': return 'Ownership confirmed. WRL found the token in the file.';
    case 'not_found': return 'WRL found no file at ' + fileUrl + ' (HTTP ' + sites_httpStatus(d) + '). Check the folder name: it starts with a dot.';
    case 'http_status': return fileUrl + ' answered with HTTP ' + sites_httpStatus(d) + '. WRL needs HTTP 200 and the token.';
    case 'no_token': return 'The file is there, but the token is not in it. It needs this line, with nothing else on the line: ' + own.token;
    case 'html_page': return fileUrl + ' answered with a web page, not with the file. Some sites send their "page not found" page with HTTP 200. Check that the file is where the address says.';
    case 'redirect_other_host':
      var other = sites_after(d, ' redirects to ').replace(new RegExp('[.]$'), '');
      return host + ' sends this address on to ' + other + '. For WRL a site is one host name. Verify ' + other + ' as its own site, serve the file on ' + host + ' without the redirect, or use the DNS record.';
    case 'blocked': return "Your site refused WRL's request (HTTP " + sites_httpStatus(d) + '). A firewall or bot protection may be in the way. Let requests for /.well-known/wrl-site-verification.txt through, or use the DNS record.';
    case 'too_large': return 'The file is larger than 64 KB. It needs only the token.';
    default: return 'WRL could not reach ' + host + ': ' + (sites_after(d, 'could not be reached: ') || d) + '. Try again in a few minutes.';
  }
}

// The lines under "Ownership" for a confirmed site, and the box above them.
function sites_ownershipState(own, host) {
  var out = { lines: [], warning: null };
  if (own.status === 'ended') {
    out.warning = 'Verification ended on ' + sites_formatDate(own.endedAt) + ': the token was missing on three checks in a row. Put the file or the DNS record back and check again.';
    return out;
  }
  if (own.status !== 'confirmed' && own.status !== 'failing') return out;
  var byFile = own.method !== 'dns';
  out.lines = [
    'Ownership confirmed on ' + sites_formatDate(own.confirmedAt) + ', ' + (byFile ? 'by the file on the site.' : 'by the DNS record.'),
    'Last checked ' + sites_formatDate(own.lastCheckedAt) + '. Next check by ' + sites_formatDate(own.nextCheckAt) + '.',
    'Leave the ' + (byFile ? 'file' : 'record') + " where it is. When WRL can't find the token on three checks in a row, 30 days apart, verification ends.",
  ];
  if (own.status === 'failing') {
    var when = sites_formatDate(own.lastCheckedAt);
    var next = sites_formatDate(own.nextCheckAt);
    out.warning = own.failedChecks >= 2
      ? 'WRL did not find the token on ' + when + ' (check 2 of 3). The next check is on ' + next + '. If the token is still missing then, verification ends. Put the file or the DNS record back and check now.'
      : 'WRL did not find the token on ' + when + ' (check 1 of 3). The next check is on ' + next + '. After three misses, verification ends. Put the file or the DNS record back and check now.';
  } else if (own.unreachableSince) {
    out.warning = 'WRL could not reach ' + host + ' for its 30-day check on ' + sites_formatDate(own.unreachableSince) + '. It tries again each day. If that lasts 7 days it counts as one missed check.';
  }
  return out;
}

function sites_copyButton(text, label) {
  var b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn btn--ghost btn--sm';
  b.textContent = 'Copy';
  b.setAttribute('aria-label', label);
  b.addEventListener('click', function() {
    var done = function() { b.textContent = 'Copied'; sites_announce('Token copied.'); };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, function() {});
  });
  return b;
}

// The Ownership section of the Settings page.
function sites_renderOwnership(host, box, own) {
  box.textContent = '';
  var path = '/v1/sites/' + encodeURIComponent(host) + '/ownership';
  var status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.className = 'sites-hint';

  function check(method, btn, label) {
    btn.disabled = true;
    btn.textContent = 'Checking...';
    sites_send(path + '/check', 'POST', method ? { method: method } : undefined).then(function(r) {
      btn.disabled = false;
      btn.textContent = label;
      if (!r.res) return;
      if (!r.res.ok) { status.textContent = sites_problem(r.res, r.data, 'Could not check'); return; }
      var after = r.data.ownership;
      var lc = after.lastCheck;
      var found = lc && lc.ok;
      if (found && own.status !== 'confirmed' && own.status !== 'failing') {
        sites_renderOwnership(host, box, after);
        sites_announce('Ownership of ' + host + ' confirmed.');
        return;
      }
      if (found) {
        sites_renderOwnership(host, box, after);
        var s2 = box.querySelector('[role="status"]');
        if (s2) s2.textContent = 'WRL found the token. Next check by ' + sites_formatDate(after.nextCheckAt) + '.';
        sites_announce('WRL found the token.');
        return;
      }
      status.textContent = (lc ? lc.results : []).map(function(res) { return sites_ownershipReason(res, after, host); }).join(' ');
      sites_announce('WRL did not find the token.');
    }).catch(function() { btn.disabled = false; btn.textContent = label; status.textContent = 'Connection failed.'; });
  }

  if (!own) {
    var intro = document.createElement('p');
    intro.textContent = 'Show WRL that you control ' + host + '. Today this changes nothing about your captures. WRL will ask for it before an account can publish a page history under a site\\'s name. ';
    var how = document.createElement('a');
    how.href = 'https://docs.webresourceledger.com/site-ownership/';
    how.textContent = 'How verification works';
    sites_docsLink(how);
    intro.appendChild(how);
    box.appendChild(intro);
    var start = document.createElement('button');
    start.type = 'button';
    start.className = 'btn btn--primary btn--sm';
    start.textContent = 'Verify ownership';
    start.addEventListener('click', function() {
      start.disabled = true;
      sites_send(path, 'POST').then(function(r) {
        start.disabled = false;
        if (!r.res) return;
        if (!r.res.ok) { status.textContent = sites_problem(r.res, r.data, 'Could not start'); return; }
        sites_renderOwnership(host, box, r.data.ownership);
      }).catch(function() { start.disabled = false; status.textContent = 'Connection failed.'; });
    });
    box.appendChild(start);
    box.appendChild(status);
    return;
  }

  var state = sites_ownershipState(own, host);
  if (state.warning) {
    var warn = document.createElement('p');
    warn.className = own.status === 'ended' ? 'sites-alert' : 'sites-warning';
    warn.setAttribute('role', own.status === 'ended' ? 'alert' : 'note');
    warn.textContent = state.warning;
    box.appendChild(warn);
  }
  var confirmed = own.status === 'confirmed' || own.status === 'failing';
  if (confirmed) {
    state.lines.forEach(function(l) {
      var p = document.createElement('p');
      p.textContent = l;
      box.appendChild(p);
    });
    var actions = document.createElement('div');
    actions.className = 'sites-actions';
    var now = document.createElement('button');
    now.type = 'button';
    now.className = 'btn btn--primary btn--sm';
    now.textContent = 'Check now';
    now.addEventListener('click', function() { check(null, now, 'Check now'); });
    var show = document.createElement('button');
    show.type = 'button';
    show.className = 'btn btn--ghost btn--sm';
    show.textContent = 'Show the token';
    show.setAttribute('aria-expanded', 'false');
    var tokenLine = document.createElement('p');
    tokenLine.className = 'sites-hint sites-token-line';
    tokenLine.hidden = true;
    tokenLine.textContent = 'Token: ' + own.token + '. File: ' + own.file.url + '. DNS: a TXT record at ' + own.dns.name + '.';
    show.addEventListener('click', function() {
      tokenLine.hidden = !tokenLine.hidden;
      show.setAttribute('aria-expanded', String(!tokenLine.hidden));
    });
    actions.appendChild(now);
    actions.appendChild(show);
    actions.appendChild(sites_removeOwnershipButton(host, box, path, status));
    box.appendChild(actions);
    box.appendChild(tokenLine);
    box.appendChild(status);
    return;
  }

  // Pending or ended: the token and the two ways to put it online.
  var lead = document.createElement('p');
  lead.textContent = 'Put this token on ' + host + ' in one of two ways, then let WRL check.';
  box.appendChild(lead);
  var tokenRow = document.createElement('p');
  tokenRow.className = 'sites-token';
  var tokenLabel = document.createElement('span');
  tokenLabel.className = 'sites-token__label';
  tokenLabel.textContent = 'Token ';
  var tokenCode = document.createElement('code');
  tokenCode.textContent = own.token;
  tokenRow.appendChild(tokenLabel);
  tokenRow.appendChild(tokenCode);
  tokenRow.appendChild(document.createTextNode(' '));
  tokenRow.appendChild(sites_copyButton(own.token, 'Copy the token'));
  box.appendChild(tokenRow);

  var tabs = document.createElement('div');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Where to put the token');
  tabs.className = 'sites-tabs';
  box.appendChild(tabs);
  var panels = [];
  var buttons = [];
  function tab(id, label) {
    var b = document.createElement('button');
    b.type = 'button';
    b.id = 'own-tab-' + id;
    b.className = 'sites-tab';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', 'own-panel-' + id);
    b.textContent = label;
    tabs.appendChild(b);
    var panel = document.createElement('div');
    panel.id = 'own-panel-' + id;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', b.id);
    panel.className = 'sites-tabpanel';
    box.appendChild(panel);
    buttons.push(b);
    panels.push(panel);
    return panel;
  }
  function select(i, focus) {
    buttons.forEach(function(b, j) {
      b.setAttribute('aria-selected', String(i === j));
      b.tabIndex = i === j ? 0 : -1;
      panels[j].hidden = i !== j;
    });
    if (focus) buttons[i].focus();
  }
  function step(panel, text, extra) {
    var p = document.createElement('p');
    p.textContent = text;
    if (extra) { p.appendChild(document.createTextNode(' ')); p.appendChild(extra); }
    panel.appendChild(p);
  }

  var filePanel = tab('file', 'File on the site');
  var download = document.createElement('a');
  download.className = 'btn btn--ghost btn--sm';
  download.textContent = 'Download the file';
  download.download = 'wrl-site-verification.txt';
  download.href = 'data:text/plain;charset=utf-8,' + encodeURIComponent(own.token + String.fromCharCode(10));
  step(filePanel, '1. Create a text file with the token as its only line.', download);
  var where = document.createElement('code');
  where.textContent = own.file.url;
  step(filePanel, '2. Put it online at', where);
  step(filePanel, '3. Open that address in your browser. You should see the token.');
  var checkFile = document.createElement('button');
  checkFile.type = 'button';
  checkFile.className = 'btn btn--primary btn--sm';
  checkFile.textContent = 'Check the file';
  checkFile.addEventListener('click', function() { check('file', checkFile, 'Check the file'); });
  filePanel.appendChild(checkFile);
  var fileHint = document.createElement('p');
  fileHint.className = 'sites-hint';
  fileHint.textContent = 'Leave the file in place afterwards. WRL looks again every 30 days.';
  filePanel.appendChild(fileHint);

  var dnsPanel = tab('dns', 'DNS record');
  step(dnsPanel, '1. Add this record at your DNS provider:');
  var dl = document.createElement('dl');
  dl.className = 'sites-dns';
  [['Name', own.dns.name], ['Type', 'TXT'], ['Value', own.dns.value]].forEach(function(pair) {
    var dt = document.createElement('dt');
    dt.textContent = pair[0];
    var dd = document.createElement('dd');
    var code = document.createElement('code');
    code.textContent = pair[1];
    dd.appendChild(code);
    if (pair[0] === 'Name') dd.appendChild(document.createTextNode(' (some providers want only _wrl)'));
    if (pair[0] === 'Value') { dd.appendChild(document.createTextNode(' ')); dd.appendChild(sites_copyButton(own.dns.value, 'Copy the record value')); }
    dl.appendChild(dt);
    dl.appendChild(dd);
  });
  dnsPanel.appendChild(dl);
  step(dnsPanel, '2. Wait until the record is live. That takes from a minute to an hour.');
  var checkDns = document.createElement('button');
  checkDns.type = 'button';
  checkDns.className = 'btn btn--primary btn--sm';
  checkDns.textContent = 'Check the record';
  checkDns.addEventListener('click', function() { check('dns', checkDns, 'Check the record'); });
  dnsPanel.appendChild(checkDns);
  var dnsHint = document.createElement('p');
  dnsHint.className = 'sites-hint';
  dnsHint.textContent = 'Leave the record in place afterwards. WRL looks again every 30 days.';
  dnsPanel.appendChild(dnsHint);

  buttons.forEach(function(b, i) {
    b.addEventListener('click', function() { select(i, false); });
    b.addEventListener('keydown', function(e) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        select((i + 1) % buttons.length, true);
      }
    });
  });
  select(own.method === 'dns' ? 1 : 0, false);
  box.appendChild(status);
  var remove = document.createElement('div');
  remove.className = 'sites-actions';
  remove.appendChild(sites_removeOwnershipButton(host, box, path, status, 'Cancel verification'));
  box.appendChild(remove);
}

function sites_removeOwnershipButton(host, box, path, status, label) {
  var b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn btn--ghost btn--sm';
  b.textContent = label || 'Remove verification';
  b.addEventListener('click', function() {
    if (!confirm('Remove the ownership verification of ' + host + '? Your captures stay.')) return;
    b.disabled = true;
    sites_send(path, 'DELETE').then(function(r) {
      b.disabled = false;
      if (!r.res) return;
      if (!r.res.ok) { status.textContent = sites_problem(r.res, r.data, 'Could not remove'); return; }
      sites_renderOwnership(host, box, null);
      sites_announce('Verification removed.');
    }).catch(function() { b.disabled = false; status.textContent = 'Connection failed.'; });
  });
  return b;
}

// The hook part of the settings. newUrl is set right after the hook was
// created; WRL never returns it again, so a reload shows only its dates.
// Settings as last saved, so the kept-current line follows hook changes (live test, P2-9).
var _sitesSettingsNow = null;
function sites_refreshKeptCurrent(hook) {
  var el = document.getElementById('sites-settings-current');
  if (!el) return;
  _sitesSettingsNow = _sitesSettingsNow || { dailyCheck: false, hook: null, lastCheckAt: null };
  _sitesSettingsNow.hook = hook;
  el.textContent = sites_keptCurrent(_sitesSettingsNow);
}

function sites_renderHook(host, box, hook, newUrl) {
  box.textContent = '';
  var path = '/v1/sites/' + encodeURIComponent(host) + '/hook';
  function create(replace) {
    if (replace && !confirm('Replace the hook URL? The old URL stops working at once, so update your CMS or pipeline with the new one.')) return;
    sites_send(path, 'POST').then(function(r) {
      if (!r.res) return;
      if (!r.res.ok) { msg.textContent = sites_problem(r.res, r.data, 'Could not create the hook'); return; }
      var created = { createdAt: new Date().toISOString(), lastCallAt: null, lastCall: null };
      sites_renderHook(host, box, created, r.data && r.data.hookUrl);
      sites_refreshKeptCurrent(created);
      sites_announce('Hook URL created. Copy it now.');
    }).catch(function() { msg.textContent = 'Connection failed.'; });
  }
  var msg = document.createElement('p');
  msg.className = 'sites-hint';
  msg.setAttribute('role', 'status');

  if (!hook) {
    var none = document.createElement('p');
    none.textContent = 'No hook yet.';
    box.appendChild(none);
    var createBtn = document.createElement('button');
    createBtn.type = 'button';
    createBtn.className = 'btn btn--primary btn--sm';
    createBtn.textContent = 'Create a hook URL';
    createBtn.addEventListener('click', function() { create(false); });
    box.appendChild(createBtn);
    box.appendChild(msg);
    return;
  }

  if (newUrl) {
    var label = document.createElement('label');
    label.htmlFor = 'site-hook-url';
    label.textContent = 'Hook URL';
    box.appendChild(label);
    var urlRow = document.createElement('div');
    urlRow.className = 'sites-hook-url';
    var input = document.createElement('input');
    input.type = 'text';
    input.readOnly = true;
    input.id = 'site-hook-url';
    input.className = 'input';
    input.value = newUrl;
    urlRow.appendChild(input);
    var copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'btn btn--ghost btn--sm';
    copy.textContent = 'Copy';
    copy.addEventListener('click', function() {
      input.select();
      var done = function() { copy.textContent = 'Copied'; sites_announce('Hook URL copied.'); };
      if (navigator.clipboard) navigator.clipboard.writeText(newUrl).then(done, function() { document.execCommand('copy'); done(); });
      else { document.execCommand('copy'); done(); }
    });
    urlRow.appendChild(copy);
    box.appendChild(urlRow);
    var warn = document.createElement('p');
    warn.className = 'alert alert--warning';
    warn.textContent = 'Copy it now: WRL shows it only this once. Keep it like a password, because anyone who has it can capture pages of ' + host + ' on your account.';
    box.appendChild(warn);
  }

  var info = document.createElement('p');
  info.appendChild(document.createTextNode('Hook created '));
  info.appendChild(sites_timeEl(hook.createdAt));
  info.appendChild(document.createTextNode('. '));
  if (hook.lastCallAt) {
    info.appendChild(document.createTextNode('Last call '));
    info.appendChild(sites_timeEl(hook.lastCallAt));
    var lc = hook.lastCall || {};
    info.appendChild(document.createTextNode(lc.mode === 'urls'
      ? ': ' + sites_count(lc.accepted || 0, 'page') + ' to capture' + (lc.rejected ? ', ' + lc.rejected + ' rejected' : '') + '.'
      : ': asked for a check.'));
  } else {
    info.appendChild(document.createTextNode('Not called yet.'));
  }
  info.appendChild(document.createTextNode(' WRL cannot show the URL again. If you lost it, replace it.'));
  box.appendChild(info);

  var replaceBtn = document.createElement('button');
  replaceBtn.type = 'button';
  replaceBtn.className = 'btn btn--ghost btn--sm';
  replaceBtn.textContent = 'Replace the hook URL';
  replaceBtn.addEventListener('click', function() { create(true); });
  box.appendChild(replaceBtn);
  var removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'btn btn--ghost btn--sm';
  removeBtn.textContent = 'Turn off the hook';
  removeBtn.addEventListener('click', function() {
    if (!confirm('Turn off the hook? Calls to its URL then fail.')) return;
    sites_send(path, 'DELETE').then(function(r) {
      if (!r.res) return;
      if (!r.res.ok) { msg.textContent = sites_problem(r.res, r.data, 'Could not turn off the hook'); return; }
      sites_renderHook(host, box, null, null);
      sites_refreshKeptCurrent(null);
      sites_announce('Hook turned off.');
    }).catch(function() { msg.textContent = 'Connection failed.'; });
  });
  box.appendChild(removeBtn);
  box.appendChild(msg);
}
// ---------------------------------------------------------------------------
// #/sites/{host}/history?url= -- the versions of one page (sites PR 8)
// ---------------------------------------------------------------------------

var SITES_SOURCE_LABEL = { publish: 'on publish', check: 'site check', schedule: 'schedule', crawl: 'by a crawl', request: 'by request' };

function renderPageHistory(host, url) {
  var view = sites_view('History of ' + sites_displayUrl(url));
  var back = document.createElement('a');
  back.href = '#/sites/' + encodeURIComponent(host);
  back.className = 'detail-back-link';
  back.textContent = '\\u2190 ' + host;
  view.appendChild(back);

  var h1 = document.createElement('h1');
  h1.className = 'captures-heading';
  h1.tabIndex = -1;
  h1.textContent = sites_displayUrl(url);
  view.appendChild(h1);
  h1.focus();

  var note = document.createElement('p');
  note.className = 'sites-hint';
  note.textContent = 'First and last seen are the times of captures. WRL knows nothing about the page between two captures.';
  view.appendChild(note);

  var body = document.createElement('div');
  body.id = 'page-history';
  body.setAttribute('aria-busy', 'true');
  view.appendChild(body);
  sites_message(body, 'Loading the history\\u2026');
}

// The history question takes a day, or a day and a time in UTC (sites PR 41).
function sites_atQuery(day, time) {
  return time ? day + 'T' + time + ':00Z' : day;
}

function sites_atWhen(day, time) {
  // The day as the rest of the page writes dates (UX re-review, finding 9).
  var d = sites_formatDate(day + 'T00:00:00Z');
  if (!time) { var end = 'the end of ' + d + ' (UTC)'; return { before: end, by: end }; }
  var t = d + ', ' + time + ' UTC';
  return { before: t, by: t };
}

function sites_historyPath(host, url, at) {
  var q = '?url=' + encodeURIComponent(url) + (at ? '&at=' + encodeURIComponent(at) : '');
  return '/v1/sites/' + encodeURIComponent(host) + '/history' + q;
}

function mountPageHistory(host, url) {
  Promise.all([
    apiFetch(sites_historyPath(host, url, null)),
    apiFetch('/v1/sites/' + encodeURIComponent(host)),
  ]).then(function(responses) {
    var res = responses[0];
    var site = responses[1];
    if (!res) return null;
    return Promise.all([
      res.json().catch(function() { return null; }),
      site && site.ok ? site.json().catch(function() { return null; }) : null,
    ]).then(function(data) { return { res: res, data: data[0], site: data[1] }; });
  }).then(function(r) {
    if (!r) return;
    // The Capture button sends the choice of this page's site (phase 0285).
    _sitesQualified = r.site && r.site.settings ? r.site.settings.qualifiedTimestamp : null;
    var body = document.getElementById('page-history');
    if (!body) return;
    body.textContent = '';
    body.removeAttribute('aria-busy');
    if (!r.res.ok || !r.data) {
      sites_message(body, sites_problem(r.res, r.data, 'Could not load the history'));
      // A page can have a change notification without captures: they expired, or none was made yet
      if (r.res.status === 404) body.appendChild(changes_panel({ url: url, host: host, scheduleId: null, restless: false }));
      return;
    }
    sites_buildHistory(host, url, r.data, body);
  }).catch(function() {
    var body = document.getElementById('page-history');
    if (!body) return;
    body.textContent = '';
    body.removeAttribute('aria-busy');
    sites_message(body, 'Could not load the history. Reload the page to try again.');
  });
}

// Screen readers hear that a link opens a new tab, as with the header's Docs link.
function sites_newTabHint(link) {
  var sr = document.createElement('span');
  sr.className = 'sr-only';
  sr.textContent = ' (opens in new tab)';
  link.appendChild(sr);
}

function sites_captureRow(c) {
  var li = document.createElement('li');
  li.className = 'sites-page';
  var a = document.createElement('a');
  a.className = 'sites-page-link';
  a.href = '#/captures/' + encodeURIComponent(c.id);
  a.appendChild(sites_timeEl(c.completedAt, true));
  li.appendChild(a);
  var meta = document.createElement('span');
  meta.className = 'sites-meta';
  meta.textContent = (SITES_SOURCE_LABEL[c.source] || c.source) +
    (c.renderQuality ? ' \\u00b7 ' + sites_renderWord(c.renderQuality) : '') +
    (c.httpStatus ? ' \\u00b7 HTTP ' + c.httpStatus : '') +
    ((c.warnings || []).some(function(w) { return w.code === 'login'; }) ? ' \\u00b7 login asked for' : '') +
    (c.quarantined ? ' \\u00b7 quarantined' : '') + ' \\u00b7 ';
  li.appendChild(meta);
  var v = document.createElement('a');
  v.href = c.verifyUrl;
  v.target = '_blank';
  v.rel = 'noopener';
  v.textContent = 'Verification page';
  sites_newTabHint(v);
  li.appendChild(v);
  return li;
}

// The schedule of the newest scheduled capture, null without one
function sites_lastScheduleId(h) {
  for (var i = 0; i < h.versions.length; i++) {
    for (var j = 0; j < h.versions[i].captures.length; j++) {
      if (h.versions[i].captures[j].scheduleId) return h.versions[i].captures[j].scheduleId;
    }
  }
  return null;
}

function sites_buildHistory(host, url, h, body) {
  var summary = document.createElement('p');
  summary.className = 'sites-summary';
  var first = h.versions.length ? h.versions[h.versions.length - 1].firstSeenAt : null;
  summary.textContent = sites_historyCounts(h);
  if (first) {
    summary.appendChild(document.createTextNode(' \\u00b7 since '));
    summary.appendChild(sites_timeEl(first));
  }
  body.appendChild(summary);

  var actions = document.createElement('div');
  actions.className = 'sites-actions';
  var csv = document.createElement('button');
  csv.type = 'button';
  csv.className = 'btn btn--ghost btn--sm';
  csv.textContent = 'Download history (CSV)';
  csv.addEventListener('click', function() {
    sites_saveCsv('wrl-history-' + url.replace(/^https?:\\/\\//, ''), sites_historyCsv(h));
  });
  if (h.captures) actions.appendChild(csv);
  var historyStatus = document.createElement('span');
  historyStatus.className = 'sites-hint sites-row-status';
  actions.appendChild(sites_captureButton(url, sites_historyButtonLabel(h), historyStatus));
  actions.appendChild(historyStatus);
  body.appendChild(actions);
  body.appendChild(changes_panel({ url: url, host: host, scheduleId: sites_lastScheduleId(h), restless: changes_restless(h.versions) }));

  // The date question
  var form = document.createElement('form');
  form.className = 'sites-at';
  form.noValidate = true;
  var label = document.createElement('label');
  label.htmlFor = 'history-at';
  label.textContent = 'What did this page say on ';
  form.appendChild(label);
  var input = document.createElement('input');
  input.type = 'date';
  input.id = 'history-at';
  input.className = 'input input--short';
  input.max = new Date().toISOString().slice(0, 10);
  form.appendChild(input);
  var timeInput = document.createElement('input');
  timeInput.type = 'time';
  timeInput.id = 'history-at-time';
  timeInput.className = 'input input--short';
  timeInput.setAttribute('aria-label', 'Time (UTC), optional');
  timeInput.title = 'Time (UTC), optional';
  form.appendChild(timeInput);
  var utc = document.createElement('span');
  utc.className = 'sites-hint';
  utc.textContent = 'UTC, time optional';
  form.appendChild(utc);
  var show = document.createElement('button');
  show.type = 'submit';
  show.className = 'btn btn--primary btn--sm';
  show.textContent = 'Show';
  form.appendChild(show);
  var answer = document.createElement('p');
  answer.setAttribute('role', 'status');
  answer.className = 'sites-at__answer';
  form.appendChild(answer);
  form.addEventListener('submit', function(e) {
    e.preventDefault();
    if (!input.value) { answer.textContent = 'Pick a day.'; return; }
    var time = timeInput.value;
    apiFetch(sites_historyPath(host, url, sites_atQuery(input.value, time))).then(function(res) {
      return res && res.ok ? res.json() : null;
    }).then(function(d) {
      if (!d || !d.at) { answer.textContent = 'Could not answer that.'; return; }
      sites_renderAt(answer, d.at, input.value, time, h);
    }).catch(function() { answer.textContent = 'Connection failed.'; });
  });
  if (h.versions.length) body.appendChild(form);

  if (h.truncated) sites_message(body, 'This page has more than 5,000 captures. The history shows the latest 5,000.');

  h.versions.forEach(function(v, i) {
    var section = document.createElement('section');
    section.className = 'sites-version';
    var head = document.createElement('h2');
    head.textContent = sites_versionLabel(v);
    section.appendChild(head);
    var line = document.createElement('p');
    line.className = 'sites-meta';
    line.appendChild(document.createTextNode('First seen '));
    line.appendChild(sites_timeEl(v.firstSeenAt, true));
    line.appendChild(document.createTextNode(' \\u00b7 last seen '));
    line.appendChild(sites_timeEl(v.lastSeenAt, true));
    line.appendChild(document.createTextNode(' \\u00b7 ' + sites_plural(v.captures.length, 'capture')));
    if (v.changeFromPrevious) {
      line.appendChild(document.createTextNode(' \\u00b7 '));
      var cmp = document.createElement('a');
      cmp.href = '#/diff/' + v.changeFromPrevious.baseId + '/' + v.changeFromPrevious.targetId;
      cmp.textContent = 'Compare with version ' + (v.number - 1);
      line.appendChild(cmp);
    }
    section.appendChild(line);
    var ul = document.createElement('ul');
    ul.className = 'sites-rows';
    // A version with one capture shows it in place of "Show 1 capture" (UX re-review, P3).
    var shown = i === 0 || v.captures.length === 1 ? v.captures : [];
    shown.forEach(function(c) { ul.appendChild(sites_captureRow(c)); });
    if (i > 0 && v.captures.length > 1) {
      var more = document.createElement('button');
      more.type = 'button';
      more.className = 'btn btn--ghost btn--sm';
      more.setAttribute('aria-expanded', 'false');
      more.textContent = 'Show ' + sites_plural(v.captures.length, 'capture');
      ul.id = 'sites-version-captures-' + i;
      ul.hidden = true;
      more.setAttribute('aria-controls', ul.id);
      more.addEventListener('click', function() {
        if (!ul.firstChild) v.captures.forEach(function(c) { ul.appendChild(sites_captureRow(c)); });
        ul.hidden = !ul.hidden;
        more.setAttribute('aria-expanded', String(!ul.hidden));
        more.textContent = ul.hidden
          ? 'Show ' + sites_plural(v.captures.length, 'capture')
          : 'Hide ' + sites_plural(v.captures.length, 'capture');
      });
      section.appendChild(more);
    }
    section.appendChild(ul);
    body.appendChild(section);
  });

  if (h.withoutPage && h.withoutPage.length) {
    var without = document.createElement('section');
    without.className = 'sites-version';
    var wh = document.createElement('h2');
    wh.textContent = 'Captures without the page';
    without.appendChild(wh);
    var wp = document.createElement('p');
    wp.className = 'sites-meta';
    wp.textContent = 'The site refused WRL or showed only a login form, so these are no version of the page.';
    without.appendChild(wp);
    var wul = document.createElement('ul');
    wul.className = 'sites-rows';
    h.withoutPage.slice(0, 50).forEach(function(c) { wul.appendChild(sites_captureRow(c)); });
    without.appendChild(wul);
    body.appendChild(without);
  }

  if (h.attempts.length) {
    var att = document.createElement('section');
    att.className = 'sites-version';
    var ah = document.createElement('h2');
    ah.textContent = 'Attempts that did not complete';
    att.appendChild(ah);
    var aul = document.createElement('ul');
    aul.className = 'sites-rows';
    h.attempts.slice(0, 50).forEach(function(x) {
      var li = document.createElement('li');
      li.className = 'sites-page sites-page--attempt';
      li.appendChild(sites_timeEl(x.createdAt, true));
      li.appendChild(document.createTextNode(' ' + sites_attemptText(x)));
      if (x.status === 'failed') {
        li.appendChild(document.createTextNode(' '));
        var attWhy = document.createElement('a');
        attWhy.href = SITES_DOCS + '/limits/#why-captures-fail';
        attWhy.className = 'sites-why';
        attWhy.textContent = 'Why?';
        attWhy.setAttribute('aria-label', 'Why the capture failed');
        sites_docsLink(attWhy);
        li.appendChild(attWhy);
      }
      aul.appendChild(li);
    });
    att.appendChild(aul);
    body.appendChild(att);
  }
  sites_announce(sites_historyAnnouncement(h));
}

function sites_renderAt(el, at, day, time, h) {
  el.textContent = '';
  var when = sites_atWhen(day, time);
  var b = at.before;
  var a = at.after;
  if (!b && !a) { el.textContent = 'No capture.'; return; }
  if (!b) {
    el.appendChild(document.createTextNode('WRL has no capture of this page by ' + when.by + '. The first one is from '));
    el.appendChild(sites_timeEl(a.completedAt, true));
    el.appendChild(document.createTextNode('.'));
    return;
  }
  el.appendChild(document.createTextNode('The last capture by ' + when.by + ' is from '));
  el.appendChild(sites_timeEl(b.completedAt, true));
  el.appendChild(document.createTextNode(', version ' + b.version + (sites_window(b.viewport) ? ', in a window of ' + sites_window(b.viewport) : '') + '. '));
  // With captures in several sizes, the next one is the next of the same size.
  var sizes = {};
  ((h && h.versions) || []).forEach(function(v) { sizes[sites_window(v.viewport)] = true; });
  var next = Object.keys(sizes).length > 1 ? ' in a window of the same size' : '';
  var bStatus = h ? sites_captureStatus(h, b.id) : null;
  if (bStatus >= 400) {
    el.appendChild(document.createTextNode('It shows an error answer of the site (HTTP ' + bStatus + '), not the page. '));
    var good = sites_lastPageBefore(h, b.completedAt);
    if (good) {
      el.appendChild(document.createTextNode('The last capture of the page before it is from '));
      el.appendChild(sites_timeEl(good.completedAt, true));
      el.appendChild(document.createTextNode('. '));
    }
  }
  if (!a) {
    el.appendChild(document.createTextNode('There is no later capture. '));
  } else if (at.sameText === null) {
    // sites PR 22: one of the two has no text hash yet, so WRL can't say.
    el.appendChild(document.createTextNode('WRL has not compared the text of this capture and the next one, from '));
    el.appendChild(sites_timeEl(a.completedAt, true));
    el.appendChild(document.createTextNode('. '));
    var cmpUnknown = document.createElement('a');
    cmpUnknown.href = '#/diff/' + b.id + '/' + a.id;
    cmpUnknown.textContent = 'Compare the two';
    el.appendChild(cmpUnknown);
    el.appendChild(document.createTextNode(' '));
  } else if (at.sameText) {
    el.appendChild(document.createTextNode('The next one' + next + ', from '));
    el.appendChild(sites_timeEl(a.completedAt, true));
    el.appendChild(document.createTextNode(', shows the same text. '));
  } else {
    el.appendChild(document.createTextNode('The page changed before the next capture' + next + ', from '));
    el.appendChild(sites_timeEl(a.completedAt, true));
    el.appendChild(document.createTextNode('. '));
    var cmp = document.createElement('a');
    cmp.href = '#/diff/' + b.id + '/' + a.id;
    cmp.textContent = 'Compare the two';
    el.appendChild(cmp);
    el.appendChild(document.createTextNode(' '));
  }
  // The links to send to someone without an account (UX review, finding 9).
  var verify = document.createElement('a');
  verify.href = '/v1/verify/' + encodeURIComponent(b.id);
  verify.target = '_blank';
  verify.rel = 'noopener';
  verify.textContent = a ? 'Verification page of the earlier capture' : 'Verification page';
  sites_newTabHint(verify);
  el.appendChild(verify);
  if (a) {
    el.appendChild(document.createTextNode(' \u00b7 '));
    var verifyAfter = document.createElement('a');
    verifyAfter.href = '/v1/verify/' + encodeURIComponent(a.id);
    verifyAfter.target = '_blank';
    verifyAfter.rel = 'noopener';
    verifyAfter.textContent = 'Verification page of the later capture';
    sites_newTabHint(verifyAfter);
    el.appendChild(verifyAfter);
  }
  el.appendChild(document.createTextNode(' \u00b7 '));
  var open = document.createElement('a');
  open.href = '#/captures/' + encodeURIComponent(b.id);
  open.textContent = 'Open that capture';
  el.appendChild(open);
}
`;
