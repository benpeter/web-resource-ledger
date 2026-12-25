// tva
// Crawls (phase 0293): the form that starts one, the list, and the page of a
// crawl. Exports a JS string constant for inline use in the HTML shell.
// Every name starts with crawls_, _crawls, CRAWLS_, renderCrawl or mountCrawl.
//
// Tests: test/ui-crawls.test.js

import { PAGE_REASON_TEXT } from '../crawl-reasons.js';

export const CRAWLS_JS = `
var CRAWLS_REASONS = ${JSON.stringify(PAGE_REASON_TEXT)};
var CRAWLS_ID_RE = /^crl_[a-f0-9]{32}$/;
var CRAWLS_POLL_MS = 15000;
var CRAWLS_ESTIMATE_DELAY_MS = 600;
// The estimate reads robots.txt and the sitemaps while the user waits
var CRAWLS_ESTIMATE_TIMEOUT_MS = 40000;
var CRAWLS_MAX_PAGES = 10000;
var CRAWLS_ROWS = 200;        // pages shown at a time
var CRAWLS_ALL_ROWS = 5000;   // the most one request answers with
var CRAWLS_LIST = 50;
var CRAWLS_SCOPES = [['host', 'This website: pages on the same host'], ['subdomains', 'This website and its subdomains']];
// The signed list comes with the end, or up to 10 minutes later when the timestamp service is down
var CRAWLS_SIGNING_MS = 15 * 60000;

var _crawlsLiveEl = null;
// Settings for the form, when another view or another crawl opens it
var _crawlsPrefill = null;
var _crawlsSchedule = null; // the list shows only the runs of this schedule

// ---------------------------------------------------------------------------
// Texts
// ---------------------------------------------------------------------------

// '28 Dec 2026, 09:14' and its parts, in UTC
function crawls_date(isoStr, parts) {
  var options = { timeZone: 'UTC' };
  if (parts !== 'time') { options.day = 'numeric'; options.month = 'short'; options.year = 'numeric'; }
  if (parts !== 'day') { options.hour = '2-digit'; options.minute = '2-digit'; options.hourCycle = 'h23'; }
  return new Date(isoStr).toLocaleString('en-GB', options);
}

function crawls_duration(minutes) {
  if (minutes < 120) return schedules_count(minutes, 'minute');
  if (minutes < 48 * 60) return schedules_count(Math.round(minutes / 60), 'hour');
  return schedules_count(Math.round(minutes / 1440), 'day');
}

function crawls_is(n) {
  return n === 1 ? ' is' : ' are';
}

function crawls_hosts(crawl) {
  var hosts = [];
  crawl.startUrls.forEach(function(url) {
    var host = new URL(url).host;
    if (hosts.indexOf(host) === -1) hosts.push(host);
  });
  return hosts;
}

function crawls_title(crawl) {
  if (crawl.name) return crawl.name;
  var hosts = crawls_hosts(crawl);
  return hosts[0] + (hosts.length > 1 ? ' and other sites' : '');
}

function crawls_status(crawl) {
  if (crawl.status === 'complete') return { text: crawl.endReason === 'page_limit' ? 'Page limit reached' : 'Done', cls: 'badge--pass' };
  if (crawl.status === 'stopped') return { text: 'Stopped', cls: 'badge--fail' };
  return { text: { running: 'Running', waiting: 'Waiting', cancelled: 'Cancelled' }[crawl.status], cls: 'badge--skip' };
}

// The numbers of a crawl that goes on. It can only find more pages below its limit.
function crawls_progress(crawl) {
  var c = crawl.counts;
  var known = c.captured + c.failed + c.capturing + c.queued;
  var total = Math.min(known, crawl.maxPages);
  return {
    done: c.captured + c.failed,
    total: total,
    left: total - c.captured - c.failed - c.capturing,
    canGrow: crawl.scope !== 'list' && known < crawl.maxPages,
  };
}

function crawls_rowText(crawl) {
  var captured = schedules_number(crawl.counts.captured);
  if (crawl.status === 'running') return captured + ' of ' + (crawl.scope === 'list' ? '' : 'up to ') + schedules_count(crawl.maxPages, 'page');
  if (crawl.status === 'waiting') return captured + ' captured, at least ' + schedules_number(crawls_progress(crawl).left) + ' left';
  return captured + ' captured' + (crawl.compared ? '. ' + schedules_comparedText(crawl.compared) : '');
}

// The line under the heading of a crawl. account: what GET /v1/account/usage says, for a crawl that waits.
function crawls_statusText(crawl, now, account) {
  var counts = crawl.counts;
  var captured = schedules_count(counts.captured, 'page') + crawls_is(counts.captured) + ' captured';
  var left = crawl.leftOutReasons[crawl.endReason] || 0;
  if (crawl.status === 'running') {
    var line = 'Running since ' + crawls_date(crawl.createdAt) + ' UTC.';
    if (crawl.waitingForOthers) return line + ' Waiting for other captures.';
    if (!crawl.estimatedEndAt) return line;
    return line + ' About ' + crawls_duration(Math.max(1, Math.round((Date.parse(crawl.estimatedEndAt) - now) / 60000))) + ' left.';
  }
  if (crawl.status === 'waiting') {
    var more = crawls_progress(crawl).left;
    var month = new Date(now);
    var reset = Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1);
    var paying = Boolean(account && account.hasPaymentMethod);
    var monthly = paying && account.billing ? account.billing.monthlyLimit : null;
    var goesOn = [];
    if (!paying) goesOn.push('when you add a payment method');
    if (monthly) goesOn.push('when you raise the limit');
    if (reset < Date.parse(crawl.waitingUntil)) goesOn.push('when a new month starts on ' + crawls_date(new Date(reset).toISOString(), 'day'));
    var ends = crawls_date(crawl.waitingUntil, 'day');
    return 'Waiting. ' + (monthly ? 'The monthly limit of ' + schedules_eur(monthly.amount) + ' is reached. ' : paying ? 'The captures of this account for this month are used up. ' : 'The free captures of this month are used up. ') +
      captured + ', at least ' + schedules_number(more) + crawls_is(more) + ' left. ' +
      (goesOn.length === 0 ? 'The crawl ends on ' + ends + '.'
        : 'The crawl goes on ' + goesOn.join(' or ') + (reset < Date.parse(crawl.waitingUntil) ? '.' : ', or ends on ' + ends + '.'));
  }
  if (crawl.status === 'cancelled') {
    return 'Cancelled. ' + captured + (counts.capturing ? ', ' + schedules_number(counts.capturing) + crawls_is(counts.capturing) + ' still being captured' : '') + '.';
  }
  if (crawl.endReason === 'page_limit') return 'Page limit reached. ' + schedules_count(counts.captured, 'page') + ' captured. WRL found ' + schedules_number(left) + ' more ' + (left === 1 ? 'page' : 'pages') + '.';
  if (crawl.status === 'complete') {
    var sameDay = crawls_date(crawl.createdAt, 'day') === crawls_date(crawl.finishedAt, 'day');
    return 'Done. ' + schedules_count(counts.captured, 'page') + ' captured from ' + (sameDay
      ? crawls_date(crawl.createdAt, 'time') + ' to ' + crawls_date(crawl.finishedAt, 'time') + ' UTC on ' + crawls_date(crawl.finishedAt, 'day')
      : crawls_date(crawl.createdAt) + ' UTC to ' + crawls_date(crawl.finishedAt) + ' UTC') + '.';
  }
  if (crawl.endReason === 'site_refused') {
    return 'Stopped. ' + crawl.hosts.filter(function(host) { return host.refused; }).map(crawls_refusedText).join(' ') + ' ' + captured + '.';
  }
  if (crawl.endReason === 'quota') return 'Stopped after waiting 7 days for free captures. ' + captured + ', at least ' + schedules_number(left) + crawls_is(left) + ' not.';
  if (crawl.endReason === 'time_limit') return 'Stopped after 7 days. ' + captured + ', ' + schedules_number(left) + crawls_is(left) + ' not.';
  return "Stopped. This account can't capture at the moment.";
}

function crawls_refusedText(host) {
  return host.host + ' refused 5 pages in a row, the last one ' + (host.refused.httpStatus ? 'with HTTP ' + host.refused.httpStatus : 'without an answer') + '.';
}

function crawls_aboutText(crawl) {
  if (crawl.scope === 'list') return 'A list of ' + schedules_count(crawl.maxPages, 'page') + '.';
  var others = crawl.startUrls.length - 1;
  var one = others === 0;
  var only = [];
  if (crawl.pathPrefix) only.push('only pages below ' + crawl.pathPrefix);
  if (crawl.maxDepth) only.push('at most ' + schedules_count(crawl.maxDepth, 'link') + ' from the start');
  var text = 'Starts at ' + crawl.startUrls[0] + (one ? '' : ' and ' + schedules_number(others) + ' more ' + (others === 1 ? 'address' : 'addresses')) + '. ' +
    (one ? 'This website' : 'These websites') + (crawl.scope === 'host' ? ' only' : ' and ' + (one ? 'its' : 'their') + ' subdomains') +
    ', at most ' + schedules_count(crawl.maxPages, 'page') + '.';
  if (only.length) text += ' ' + only.join(', ').replace(/^./, function(c) { return c.toUpperCase(); }) + '.';
  if (crawl.linksOutsideScope === 1) text += ' 1 link leads to other websites and is not followed.';
  else if (crawl.linksOutsideScope) text += ' ' + schedules_number(crawl.linksOutsideScope) + ' links lead to other websites and are not followed.';
  return text;
}

// What kept pages out of the crawl, by host
function crawls_notes(crawl) {
  var notes = [];
  crawl.hosts.forEach(function(host) {
    if (host.robots.startAllowed === false) {
      var read = host.robots.status >= 200 && host.robots.status < 300;
      notes.push((read ? 'robots.txt of ' + host.host + ' does not allow WRL to follow links there.' : 'WRL could not read robots.txt of ' + host.host + ', so it followed no links there.') +
        ' Only the pages you named were captured.');
    }
    if (host.sitemapError) notes.push('WRL could not read a sitemap of ' + host.host + ', so it only followed links there.');
    if (host.refused && crawl.endReason !== 'site_refused') notes.push(crawls_refusedText(host) + ' WRL left its other pages out.');
  });
  if (crawl.notListed) notes.push(schedules_number(crawl.notListed) + ' more ' + (crawl.notListed === 1 ? 'address was found and is' : 'addresses were found and are') + ' not in the list.');
  return notes;
}

// Whether the signed list of a crawl that has ended is still to come. Runs of a schedule with a list of pages have none.
function crawls_isSigning(crawl, now) {
  return Boolean(crawl.finishedAt) && !crawl.verifyUrl && !(crawl.scheduleId && crawl.scope === 'list') && now - Date.parse(crawl.finishedAt) < CRAWLS_SIGNING_MS;
}

function crawls_path(url) {
  var u = new URL(url);
  return u.pathname + u.search;
}

function crawls_reasonText(page) {
  if (page.reason === 'duplicate' && page.duplicateOf) return 'Same page as ' + crawls_path(page.duplicateOf);
  return CRAWLS_REASONS[page.reason] || CRAWLS_REASONS.not_started;
}

function crawls_pageText(page) {
  if (page.change === 'gone') return page.reason === 'not_linked' ? CRAWLS_REASONS.not_linked : 'Answers HTTP ' + page.httpStatus + ' now';
  if (page.state === 'queued') return 'Waiting';
  if (page.state === 'capturing') return 'Being captured';
  if (page.state === 'failed') return 'Failed: ' + (page.error || crawls_reasonText(page));
  if (page.state === 'left_out') return 'Left out: ' + crawls_reasonText(page);
  if (page.httpStatus >= 400) return 'HTTP ' + page.httpStatus;
  var host = page.finalUrl ? new URL(page.finalUrl).host : '';
  return 'Captured' + (host && host !== new URL(page.url).host ? ', redirected to ' + host : '') + (page.change ? ', ' + page.change : '');
}

function crawls_csv(pages) {
  var rows = [['url', 'state', 'reason', 'depth', 'found_on', 'capture_id', 'captured_at', 'http_status', 'bundle_hash', 'verify_url']].concat(pages.map(function(p) {
    return [p.url, p.state, p.reason, p.depth, p.foundOn, p.captureId, p.capturedAt, p.httpStatus, p.bundleHash, p.verifyUrl];
  }));
  return rows.map(function(row) {
    return row.map(function(value) {
      var text = value === null || value === undefined ? '' : String(value);
      return /[",\\r\\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    }).join(',') + '\\r\\n';
  }).join('');
}

// ---------------------------------------------------------------------------
// The cost before the start, from POST /v1/crawls/estimate
// ---------------------------------------------------------------------------

function crawls_canStart(estimate) {
  return estimate.hasPaymentMethod || estimate.free.leftThisMonth > 0;
}

function crawls_startLabel(estimate) {
  if (!estimate || !estimate.hasPaymentMethod || estimate.cost.amount <= 0) return 'Start crawl';
  return 'Start crawl, ' + (estimate.atMost ? 'at most ' : '') + schedules_eur(estimate.cost.amount);
}

function crawls_costText(estimate) {
  if (!crawls_canStart(estimate)) return 'The free captures of this month are used up. Add a payment method to start a crawl.';
  var atMost = estimate.atMost ? 'at most ' : '';
  var left = estimate.free.leftThisMonth;
  var free = 'You have ' + schedules_number(left) + ' free ' + (left === 1 ? 'capture' : 'captures') + ' left this month.';
  var what = estimate.atMost ? 'At most ' + schedules_count(estimate.captures, 'capture') : schedules_count(estimate.captures, 'page');
  var qualified = estimate.cost.qualifiedTimestamps;
  var rest = estimate.captures - left;
  var price = schedules_eur(estimate.cost.amount - qualified);

  // 10 a minute, unless the time says otherwise: the last minute is seldom full
  var perMinute = estimate.captures / estimate.minutes;
  if (perMinute <= 10 && (estimate.minutes === 1 || estimate.captures / (estimate.minutes - 1) > 10)) perMinute = 10;
  var time = Math.round(perMinute) < 1 ? ' in about ' + crawls_duration(estimate.minutes) + '. '
    : ', about ' + schedules_number(Math.round(perMinute)) + ' a minute, so about ' + crawls_duration(estimate.minutes) + '. ';

  var text;
  if (rest <= 0) text = what + time + free;
  else if (!estimate.hasPaymentMethod) {
    text = what + '. ' + free + ' WRL captures ' + schedules_count(left, 'page') + " and then waits up to 7 days for a payment method or for next month's free captures. " +
      'With a payment method the other ' + schedules_number(rest) + (rest === 1 ? ' costs ' : ' cost ') + atMost + price + '.';
  } else {
    text = what + time + (left > 0 ? schedules_number(left) + (left === 1 ? ' is' : ' are') + ' free this month, the others cost ' : 'They cost ') + atMost + price + '.';
  }
  if (qualified > 0) text += ' Qualified timestamps: 50 a month are free, the others cost \\u20ac0.10 each, ' + atMost + schedules_eur(qualified) + ' for this crawl.';
  return text;
}

function crawls_robotsNotes(estimate) {
  var notes = [];
  estimate.robots.forEach(function(robots) {
    var of = 'robots.txt of ' + robots.host;
    if (robots.startAllowed === null) notes.push('WRL could not read ' + of + '. If that is still so when the crawl starts, only the pages you list are captured.');
    else if (!robots.startAllowed) notes.push(of + ' does not allow WRL to follow links here. A crawl captures only the pages you list.');
    else if (robots.crawlDelay) notes.push(of + ' asks for ' + schedules_count(robots.crawlDelay, 'second') + ' between pages. This crawl takes about ' + crawls_duration(estimate.minutes) + '.');
  });
  return notes;
}

// The fields as the form names them
function crawls_errorText(detail) {
  return String(detail)
    .replace(/^Field 'crawl\\./, "Field '")
    .replace(/^urls\\[(\\d+)\\]: /, function(all, i) { return 'Address ' + (Number(i) + 1) + ': '; })
    .replace(/^Field 'maxPages'/, 'Page limit')
    .replace(/^Field 'pathPrefix'/, 'The path')
    .replace(/^Field 'maxDepth'/, 'The number of links')
    .replace(/^Field 'name'/, 'The name');
}

// ---------------------------------------------------------------------------
// #/crawls
// ---------------------------------------------------------------------------

function crawls_announce(message) {
  if (!_crawlsLiveEl) return;
  _crawlsLiveEl.textContent = '';
  setTimeout(function() { if (_crawlsLiveEl) _crawlsLiveEl.textContent = message; }, 50);
}

function crawls_view(title) {
  document.title = title + ' - Web Resource Ledger';
  var view = document.getElementById('view');
  view.textContent = '';
  _crawlsLiveEl = cases_el('div', 'sr-only');
  _crawlsLiveEl.setAttribute('role', 'status');
  _crawlsLiveEl.setAttribute('aria-live', 'polite');
  view.appendChild(_crawlsLiveEl);
  return view;
}

// Opens the form with settings: urls, scope, name and the other fields of POST /v1/crawls
function crawls_openForm(settings) {
  _crawlsPrefill = settings;
  location.hash = '#/crawls';
}

// The schedule in '/crawls?schedule=sch_...', whose runs the list shows, or null
function crawls_scheduleOf(path) {
  var m = /[?&]schedule=(sch_[a-f0-9]{32})(&|$)/.exec(path);
  return m ? m[1] : null;
}

function renderCrawls(settings, scheduleId) {
  var prefill = settings || _crawlsPrefill;
  _crawlsPrefill = null;
  _crawlsSchedule = scheduleId || null;
  var view = crawls_view('Crawls');
  var h1 = cases_heading('Crawls');
  view.appendChild(h1);
  var intro = cases_el('p', 'sites-intro', scheduleId ? '' : 'A crawl captures a whole website: it starts at one page and follows the links.');
  intro.id = 'crawls-intro';
  view.appendChild(intro);
  if (!scheduleId) {
    var form = cases_el('div');
    form.id = 'crawls-new';
    form.appendChild(crawls_form(prefill));
    view.appendChild(form);
  }
  var list = cases_el('div');
  list.id = 'crawls-list';
  list.appendChild(cases_el('p', 'sites-empty', 'Loading crawls...'));
  view.appendChild(list);
  h1.focus();
}

function mountCrawls() {
  crawls_loadList();
  if (_crawlsSchedule) return; // without the form
  qualified_loadAccount();
  if (_authMethod === 'session') {
    cases_send('GET', '/v1/account/notifications').then(function(result) {
      var prefs = result.ok ? result.data : {};
      var mail = document.getElementById('crawls-mail');
      if (mail && prefs.email && prefs.emailVerified && prefs.notifications && prefs.notifications.crawl_finished) {
        mail.textContent = 'You can close this page while the crawl runs. WRL emails you when it is done, if it takes longer than 5 minutes.';
      }
    });
    return;
  }
  // An empty request captures nothing, and says whether the key may start a crawl
  var box = document.getElementById('crawls-new');
  cases_send('POST', '/v1/crawls/estimate', {}).then(function(result) {
    if (result.status !== 403) return;
    box.textContent = '';
    box.appendChild(cases_el('p', 'sites-empty', 'This key can read crawls but not start them.'));
  });
}

function crawls_row(crawl) {
  var li = cases_el('li', 'sites-row');
  li.appendChild(cases_link('#/crawls/' + crawl.id, crawls_title(crawl), 'sites-host'));
  var status = crawls_status(crawl);
  li.appendChild(cases_el('span', 'badge ' + status.cls, status.text));
  li.appendChild(cases_el('span', 'sites-meta', crawls_rowText(crawl)));
  li.appendChild(cases_el('span', 'sites-meta', crawls_date(crawl.createdAt)));
  return li;
}

function crawls_loadList() {
  var box = document.getElementById('crawls-list');
  var path = '/v1/crawls?limit=' + CRAWLS_LIST + (_crawlsSchedule ? '&schedule_id=' + _crawlsSchedule : '');
  var ofSchedule = Boolean(_crawlsSchedule);
  cases_send('GET', path).then(function(result) {
    if (!box || !box.isConnected) return;
    box.textContent = '';
    if (!result.ok) {
      box.appendChild(cases_el('p', 'sites-empty', 'Could not load your crawls. Check your connection.'));
      box.appendChild(cases_button('Try again', 'btn--ghost', crawls_loadList));
      return;
    }
    var crawls = result.data.data;
    if (ofSchedule) {
      var intro = document.getElementById('crawls-intro');
      intro.textContent = crawls[0] && crawls[0].name ? 'Runs of the schedule ' + crawls[0].name + '. ' : 'Runs of one schedule. ';
      intro.appendChild(cases_link('#/crawls', 'Show all crawls'));
      if (crawls.length === 0) { box.appendChild(cases_el('p', 'sites-empty', 'This schedule has not run yet.')); return; }
    }
    if (crawls.length === 0) {
      box.appendChild(cases_el('p', 'sites-empty', 'No crawls yet. A crawl starts at one page, follows its links and captures each page it finds.'));
      var details = document.querySelector('.crawls-add');
      if (details) details.open = true;
      return;
    }
    var ul = cases_el('ul', 'sites-rows');
    crawls.forEach(function(crawl) { ul.appendChild(crawls_row(crawl)); });
    box.appendChild(ul);
    var next = result.data.next;
    var more = cases_button('Load more', 'btn--ghost btn--sm sites-more', function() {
      more.disabled = true;
      cases_send('GET', path + '&before=' + encodeURIComponent(next)).then(function(older) {
        more.disabled = false;
        if (!older.ok) { crawls_announce('Could not load more crawls.'); return; }
        older.data.data.forEach(function(crawl) { ul.appendChild(crawls_row(crawl)); });
        next = older.data.next;
        if (!next) more.remove();
      });
    });
    if (next) box.appendChild(more);
    // Not while older crawls are on the screen: a fresh list would drop them
    if (crawls.some(function(crawl) { return !crawl.finishedAt; })) {
      setTimeout(function() { if (box.isConnected && ul.children.length === crawls.length) crawls_loadList(); }, CRAWLS_POLL_MS);
    }
  });
}

function crawls_addresses(text) {
  return bulk_lines(text).map(function(line) {
    return /^[a-z][a-z0-9+.-]*:\\/\\//i.test(line) ? line : 'https://' + line;
  });
}

function crawls_fieldRow(parent, control, id, label, check) {
  var el = cases_el('div', 'sites-field' + (check ? ' sites-field--check' : ''));
  var labelEl = cases_el('label', '', label);
  control.id = id;
  labelEl.htmlFor = id;
  el.appendChild(check ? control : labelEl);
  el.appendChild(check ? labelEl : control);
  if (parent) parent.appendChild(el);
  return el;
}

function crawls_input(type, className) {
  var el = cases_el('input', className || '');
  el.type = type;
  el.autocomplete = 'off';
  return el;
}

// Radio buttons under one question. options: [value, label] each
function crawls_choice(id, question, options, chosen) {
  var el = cases_el('fieldset', 'crawls-scope');
  el.appendChild(cases_el('legend', '', question));
  var radios = options.map(function(option) {
    var radio = crawls_input('radio');
    radio.name = id;
    radio.value = option[0];
    radio.checked = option[0] === chosen;
    crawls_fieldRow(el, radio, id + '-' + option[0], option[1], true);
    return radio;
  });
  return {
    el: el,
    radios: radios,
    value: function() { return radios.filter(function(radio) { return radio.checked; })[0].value; },
    set: function(value) { radios.forEach(function(radio) { radio.checked = radio.value === value; }); },
  };
}

// The settings of a crawl that follows links, for the crawl form and the schedule form
function crawls_linkFields(id) {
  var maxPages = crawls_input('number', 'input input--short');
  maxPages.min = 1;
  maxPages.max = CRAWLS_MAX_PAGES;
  var limit = crawls_fieldRow(null, maxPages, id + '-max-pages', 'Page limit');
  var hint = cases_el('p', 'sites-hint', 'WRL stops after this many pages. The highest value is ' + schedules_number(CRAWLS_MAX_PAGES) + '.');
  hint.id = id + '-max-pages-hint';
  maxPages.setAttribute('aria-describedby', hint.id);
  limit.appendChild(hint);

  var options = cases_el('div');
  var pathPrefix = crawls_input('text', 'input');
  pathPrefix.placeholder = '/blog/';
  crawls_fieldRow(options, pathPrefix, id + '-path', 'Only pages below this path');
  var maxDepth = crawls_input('number', 'input input--short');
  maxDepth.min = 1;
  maxDepth.placeholder = 'no limit';
  crawls_fieldRow(options, maxDepth, id + '-depth', 'Links to follow from the start page, at most');
  var sitemap = crawls_input('checkbox');
  crawls_fieldRow(options, sitemap, id + '-sitemap', 'Also capture the pages in the sitemap', true);
  var ignore = crawls_input('checkbox');
  crawls_fieldRow(options, ignore, id + '-robots', 'Ignore robots.txt (only for sites whose ownership you verified)', true);

  var fields = {
    limit: limit,
    options: options,
    maxPages: maxPages,
    ignore: ignore,
    texts: [maxPages, pathPrefix, maxDepth],
    checks: [sitemap, ignore],
    // As the API takes them
    read: function() {
      var values = { maxPages: Number(maxPages.value) };
      var path = pathPrefix.value.trim();
      if (path) values.pathPrefix = path.charAt(0) === '/' ? path : '/' + path;
      if (maxDepth.value) values.maxDepth = Number(maxDepth.value);
      values.sitemap = sitemap.checked;
      if (ignore.checked) values.robots = 'ignore';
      return values;
    },
    set: function(values) {
      maxPages.value = values.maxPages || 100;
      pathPrefix.value = values.pathPrefix || '';
      maxDepth.value = values.maxDepth || '';
      sitemap.checked = values.sitemap !== false;
      ignore.checked = values.robots === 'ignore';
    },
    // Whether something under More options is not as usual
    hasOptions: function() { return Boolean(pathPrefix.value || maxDepth.value || !sitemap.checked || ignore.checked); },
  };
  fields.set({});
  return fields;
}

function crawls_form(prefill) {
  var details = cases_el('details', 'sites-add crawls-add');
  var summary = cases_el('summary', 'btn btn--primary btn--sm sites-add__toggle', 'New crawl');
  details.appendChild(summary);
  details.addEventListener('toggle', function() { summary.textContent = details.open ? 'Close the form' : 'New crawl'; });

  var form = cases_el('form', 'sites-add__form crawls-form');
  form.noValidate = true;
  details.appendChild(form);

  var addresses = cases_el('textarea', 'input');
  addresses.rows = 2;
  addresses.placeholder = 'https://example.com/';
  crawls_fieldRow(form, addresses, 'crawl-urls', 'Start at (one address per line)');

  var scopes = crawls_choice('crawl-scope', 'What to capture', CRAWLS_SCOPES.concat([['list', 'Only the pages I list']]), (prefill && prefill.scope) || 'host');
  form.appendChild(scopes.el);
  var links = crawls_linkFields('crawl');
  form.appendChild(links.limit);

  var more = cases_el('details', 'crawls-more');
  more.appendChild(cases_el('summary', '', 'More options'));
  more.appendChild(links.options);
  var name = crawls_input('text', 'input');
  name.maxLength = 128;
  crawls_fieldRow(more, name, 'crawl-name', 'Name');
  var qualified = qualified_select('crawl-qualified', prefill && prefill.qualifiedTimestamp !== undefined ? prefill.qualifiedTimestamp : null);
  more.appendChild(qualified_row(qualified));
  form.appendChild(more);
  var intoCase = schedules_caseField('crawl-case', prefill && prefill.caseId, 'Each capture of the crawl goes into the case.', changed);
  form.appendChild(intoCase.el);
  intoCase.load();

  var answer = cases_el('div', 'crawls-estimate');
  answer.setAttribute('role', 'status');
  form.appendChild(answer);
  var errorEl = cases_el('p', 'cases-error');
  errorEl.setAttribute('role', 'alert');
  form.appendChild(errorEl);
  var start = cases_el('button', 'btn btn--primary', 'Start crawl');
  start.type = 'submit';
  form.appendChild(start);
  var mail = cases_el('p', 'sites-hint', 'You can close this page while the crawl runs. It appears in the list below.');
  mail.id = 'crawls-mail';
  form.appendChild(mail);

  // The body of POST /v1/crawls. The estimate needs no name.
  function body(withName) {
    var urls = crawls_addresses(addresses.value);
    if (urls.length === 0) return null;
    var fields = urls.length === 1 ? { url: urls[0] } : { urls: urls };
    fields.scope = scopes.value();
    if (withName && name.value.trim()) fields.name = name.value.trim();
    var stamps = qualified_fromValue(qualified.value);
    if (stamps !== null) fields.qualifiedTimestamp = stamps;
    if (intoCase.value()) fields.caseId = intoCase.value();
    return fields.scope === 'list' ? fields : Object.assign(fields, links.read());
  }
  function say(lines) {
    answer.textContent = '';
    lines.forEach(function(line) { answer.appendChild(cases_el('p', '', line)); });
  }

  var cost = schedules_estimator({
    path: '/v1/crawls/estimate',
    timeoutMs: CRAWLS_ESTIMATE_TIMEOUT_MS,
    delay: CRAWLS_ESTIMATE_DELAY_MS,
    values: function() { return body(false); },
    costs: function(estimate) { return estimate.cost.amount > 0; },
    outdated: function() {
      start.textContent = 'Start crawl';
      start.disabled = false;
      errorEl.textContent = '';
      say([scopes.value() === 'list' ? 'Calculating the cost...' : 'Reading robots.txt and the sitemap...']);
    },
    show: function(state) {
      var estimate = state.estimate;
      start.textContent = crawls_startLabel(estimate);
      start.disabled = Boolean(estimate && !crawls_canStart(estimate));
      errorEl.textContent = state.invalid ? crawls_errorText(state.invalid) : '';
      if (!estimate) {
        say(state.failed ? ['The cost could not be calculated. Press the button again to start without it.'] : []);
        return;
      }
      say((links.ignore.checked ? [] : crawls_robotsNotes(estimate)).concat(estimate.sitemapPages ? ['The sitemap lists ' + schedules_count(estimate.sitemapPages, 'page') + '. '] : [], crawls_costText(estimate)));
      var paragraphs = answer.querySelectorAll('p');
      if (estimate.sitemapPages > state.values.maxPages) {
        var pages = Math.min(estimate.sitemapPages, CRAWLS_MAX_PAGES);
        paragraphs[paragraphs.length - 2].appendChild(cases_button('Use ' + schedules_number(pages) + ' as the page limit', 'btn--ghost btn--sm', function() {
          links.maxPages.value = pages;
          cost.changed();
          links.maxPages.focus();
        }));
      }
      if (_authMethod === 'session' && !estimate.hasPaymentMethod && estimate.captures > estimate.free.leftThisMonth) {
        var last = paragraphs[paragraphs.length - 1];
        last.appendChild(document.createTextNode(' '));
        last.appendChild(cases_link('#/billing', 'Add a payment method'));
      }
    },
  });

  function changed() {
    links.limit.hidden = links.options.hidden = scopes.value() === 'list';
    cost.changed();
  }
  [addresses].concat(links.texts).forEach(function(el) { el.addEventListener('input', changed); });
  scopes.radios.concat(links.checks, qualified).forEach(function(el) { el.addEventListener('change', changed); });

  form.addEventListener('submit', function(e) {
    e.preventDefault();
    if (start.disabled) return;
    if (!body(true)) { errorEl.textContent = 'Enter the address to start at.'; addresses.focus(); return; }
    start.disabled = true;
    cost.ready().then(function(ready) {
      if (!ready) return null; // the cost has just appeared: the button needs another press
      start.disabled = true;
      errorEl.textContent = '';
      return cases_send('POST', '/v1/crawls', body(true)).then(function(result) {
        start.disabled = false;
        if (result.ok) { location.hash = '#/crawls/' + result.data.id; return; }
        errorEl.textContent = result.data && result.data.detail ? crawls_errorText(result.data.detail) : 'The crawl was not started. Check your connection and try again.';
      });
    });
  });

  if (prefill) {
    addresses.value = prefill.urls.join('\\n');
    addresses.rows = Math.min(8, Math.max(2, prefill.urls.length));
    if (prefill.scope !== 'list') links.set(prefill);
    if (prefill.name) name.value = prefill.name;
    more.open = links.hasOptions() || Boolean(prefill.name);
    details.open = true;
    changed();
  }
  return details;
}

// ---------------------------------------------------------------------------
// #/crawls/{crawlId}
// ---------------------------------------------------------------------------

function renderCrawl() {
  var view = crawls_view('Crawl');
  view.appendChild(cases_link('#/crawls', 'Back to crawls', 'detail-back-link'));
  var box = cases_el('div');
  box.id = 'crawl';
  box.appendChild(cases_el('p', 'sites-empty', 'Loading the crawl...'));
  view.appendChild(box);
}

function mountCrawl(crawlId) {
  var box = document.getElementById('crawl');
  cases_send('GET', '/v1/crawls/' + crawlId).then(function(result) {
    if (!box.isConnected) return;
    box.textContent = '';
    if (result.status === 404) {
      box.appendChild(cases_heading('Crawl not found.'));
      return;
    }
    if (!result.ok) {
      box.appendChild(cases_el('p', 'sites-empty', 'Could not load this crawl. Check your connection.'));
      box.appendChild(cases_button('Try again', 'btn--ghost', function() { mountCrawl(crawlId); }));
      return;
    }
    crawls_buildPage(box, result.data);
  });
}

// All pages of a crawl that match a query such as '&state=failed'. Rejects when one request fails.
function crawls_allPages(crawlId, query) {
  var pages = [];
  function load(after) {
    return cases_send('GET', '/v1/crawls/' + crawlId + '/pages?limit=' + CRAWLS_ALL_ROWS + query + (after ? '&after=' + after : '')).then(function(result) {
      if (!result.ok) throw new Error('Could not load the pages.');
      pages = pages.concat(result.data.data);
      return result.data.next ? load(result.data.next) : pages;
    });
  }
  return load(0);
}

function crawls_pageRow(page, onlyHost) {
  var li = cases_el('li', 'sites-row crawls-page');
  var u = new URL(page.url);
  li.appendChild(cases_el('span', 'crawls-page__path', (u.host === onlyHost ? '' : u.host) + u.pathname + u.search));
  li.appendChild(cases_el('span', 'crawls-page__state' + (page.state === 'failed' || page.httpStatus >= 400 ? ' crawls-page__state--bad' : ''), crawls_pageText(page)));
  if (page.captureId && page.state !== 'left_out') li.appendChild(cases_link('#/captures/' + page.captureId, 'View capture'));
  return li;
}

function crawls_buildPage(box, first) {
  var crawl = first;
  var account = null;
  var hosts = crawls_hosts(first);
  var onlyHost = first.scope === 'host' && hosts.length === 1 ? hosts[0] : null;
  var canCapture = true;

  var heading = cases_heading(crawls_title(first));
  document.title = crawls_title(first) + ' - Web Resource Ledger';
  box.appendChild(heading);
  var statusEl = cases_el('p', 'crawls-status');
  box.appendChild(statusEl);
  var progressRow = cases_el('div', 'crawls-progress');
  var bar = cases_el('progress');
  bar.setAttribute('aria-label', 'Pages done');
  progressRow.appendChild(bar);
  var progressText = cases_el('span', 'sites-meta');
  progressRow.appendChild(progressText);
  box.appendChild(progressRow);
  var runEl = cases_el('p', 'sites-hint');
  runEl.hidden = !first.scheduleId;
  box.appendChild(runEl);
  var countsEl = cases_el('p', 'crawls-counts');
  box.appendChild(countsEl);
  var aboutEl = cases_el('p', 'sites-hint', crawls_aboutText(first));
  box.appendChild(aboutEl);
  var notesEl = cases_el('div');
  box.appendChild(notesEl);

  // Buttons
  var actions = cases_el('div', 'cases-actions');
  box.appendChild(actions);
  var question = cases_el('div', 'crawls-question');
  question.hidden = true;
  box.appendChild(question);
  var message = cases_el('p', 'cases-error');
  message.setAttribute('role', 'alert');
  box.appendChild(message);
  function action(text, className, onClick) {
    var button = cases_button(text, className, function() { message.textContent = ''; onClick(button); });
    actions.appendChild(button);
    return button;
  }
  // Loads pages for something that a button does, and says so when that fails
  function withPages(button, query, use) {
    button.disabled = true;
    crawls_allPages(crawl.id, query).then(use).catch(function() {
      message.textContent = 'Could not load the pages of this crawl. Check your connection and try again.';
    }).then(function() { button.disabled = false; });
  }
  var cancel = action('Cancel crawl', 'btn--ghost', function() { showQuestion(); });
  var pay = cases_link('#/billing', 'Add a payment method', 'btn btn--primary');
  actions.appendChild(pay);
  var others = action('', 'btn--primary', function(button) {
    withPages(button, '&state=left_out&reason=page_limit', function(pages) {
      crawls_openForm({ urls: pages.map(function(p) { return p.url; }), scope: 'list', name: crawl.name, qualifiedTimestamp: crawl.qualifiedTimestamp });
    });
  });
  var signedList = cases_link('/v1/verify/' + first.id, 'Signed list', 'btn btn--ghost');
  signedList.target = '_blank';
  signedList.rel = 'noopener';
  actions.appendChild(signedList);
  var csv = action('Download pages (CSV)', 'btn--ghost', function(button) {
    withPages(button, '', function(pages) {
      sites_saveCsv('wrl-crawl-' + hosts[0], crawls_csv(pages));
    });
  });
  var again = action('Crawl again', 'btn--ghost', function(button) {
    var settings = { scope: crawl.scope, name: crawl.name, maxPages: crawl.maxPages, pathPrefix: crawl.pathPrefix, maxDepth: crawl.maxDepth, sitemap: crawl.sitemap, robots: crawl.robots, qualifiedTimestamp: crawl.qualifiedTimestamp };
    if (crawl.scope !== 'list') { settings.urls = crawl.startUrls; crawls_openForm(settings); return; }
    // The crawl itself names the first 100 pages of a list
    withPages(button, '', function(pages) {
      settings.urls = pages.map(function(p) { return p.url; });
      crawls_openForm(settings);
    });
  });

  var schedule = action('Put on a schedule', 'btn--ghost', function(button) {
    if (crawl.scope !== 'list') { schedules_openForm({ urls: crawl.startUrls, name: crawl.name, qualifiedTimestamp: crawl.qualifiedTimestamp, crawl: crawl }); return; }
    withPages(button, '', function(pages) {
      schedules_openForm({ urls: pages.map(function(p) { return p.url; }), name: crawl.name, qualifiedTimestamp: crawl.qualifiedTimestamp, crawl: null });
    });
  });

  var intoCase = many_crawlButton(function() { return crawls_allPages(crawl.id, ''); });
  actions.appendChild(intoCase.button);
  box.appendChild(intoCase.panel);

  // The line of a schedule's run: what changed since the run before
  function showRun(record) {
    var compared = record.compared;
    runEl.textContent = record.name ? 'Run of the schedule ' + record.name + '. ' : 'Run of a schedule. ';
    if (compared) {
      runEl.appendChild(document.createTextNode('Compared with '));
      runEl.appendChild(cases_link('#/crawls/' + compared.previousCrawlId, 'the run of ' + crawls_date(compared.previousStartedAt) + ' UTC'));
      runEl.appendChild(document.createTextNode(': ' + schedules_comparedText(compared).toLowerCase() + '. '));
    } else if (record.verifyUrl) {
      runEl.appendChild(document.createTextNode('There is no earlier run with the same settings to compare it with. '));
    }
    runEl.appendChild(cases_link('#/crawls?schedule=' + record.scheduleId, 'All runs'));
  }

  function showQuestion() {
    var c = crawl.counts;
    var left = crawls_progress(crawl).left;
    question.textContent = '';
    question.appendChild(cases_el('p', '', 'Stop this crawl? ' +
      (c.capturing ? schedules_count(c.capturing, 'page') + crawls_is(c.capturing) + ' being captured and will finish. ' : '') +
      (left ? schedules_count(left, 'page') + ' will not be captured. ' : '') + 'The captures made so far stay.'));
    var buttons = cases_el('div', 'cases-actions');
    var stop = cases_button('Stop the crawl', 'btn--primary', function() {
      stop.disabled = true;
      cases_send('POST', '/v1/crawls/' + crawl.id + '/cancel').then(function(result) {
        closeQuestion();
        if (result.ok) { update(result.data); loadPages(); poll(); return; }
        canCapture = result.status !== 403;
        message.textContent = cases_detailOf(result, 'The crawl was not cancelled. Check your connection and try again.');
        refresh();
      });
    });
    buttons.appendChild(stop);
    buttons.appendChild(cases_button('Keep going', 'btn--ghost', function() { closeQuestion(); cancel.focus(); }));
    question.appendChild(buttons);
    question.hidden = false;
    stop.focus();
  }
  function closeQuestion() {
    question.textContent = '';
    question.hidden = true;
  }

  // The website itself, for a crawl of one
  if (first.scope !== 'list') {
    var sitesEl = cases_el('p', 'sites-hint', 'See these pages under Sites: ');
    hosts.slice(0, 5).forEach(function(host, i) {
      if (i) sitesEl.appendChild(document.createTextNode(', '));
      sitesEl.appendChild(cases_link('#/sites/' + encodeURIComponent(host), host));
    });
    box.appendChild(sitesEl);
  }

  // The list of pages
  var controls = cases_el('div', 'sites-controls');
  var filters = cases_el('div', 'sites-filters');
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', 'Pages to show');
  controls.appendChild(filters);
  var filter = '';
  var buttons = [['', 'All'], ['state=captured', 'Captured'], ['change=changed', 'Changed'], ['change=new', 'New'], ['change=gone', 'Gone'], ['state=failed', 'Failed'], ['state=queued', 'Waiting'], ['state=left_out', 'Left out']].map(function(entry) {
    var button = cases_button(entry[1], 'btn--ghost btn--sm sites-filter', function() {
      filter = entry[0];
      shown = CRAWLS_ROWS;
      found = null;
      buttons.forEach(function(b) { b.el.setAttribute('aria-pressed', String(b.el === button)); });
      loadPages();
    });
    button.setAttribute('aria-pressed', String(entry[0] === ''));
    filters.appendChild(button);
    return { el: button, filter: entry[0], label: entry[1] };
  });
  var searchLabel = cases_el('label', 'sr-only', 'Find a page');
  searchLabel.htmlFor = 'crawl-find';
  controls.appendChild(searchLabel);
  var search = cases_el('input', 'input sites-search');
  search.id = 'crawl-find';
  search.type = 'search';
  search.placeholder = 'Find a page';
  controls.appendChild(search);
  box.appendChild(controls);
  var emptyEl = cases_el('p', 'sites-empty', 'Loading the pages...');
  box.appendChild(emptyEl);
  var list = cases_el('ul', 'sites-rows crawls-pages');
  box.appendChild(list);
  var more = cases_button('Show more', 'btn--ghost btn--sm sites-more', function() { shown += CRAWLS_ROWS; loadPages(); });
  box.appendChild(more);

  var shown = CRAWLS_ROWS; // how many pages to show
  var found = null;        // all pages of the filter, once something was searched for
  var rows = {};           // n of a page -> { text, el }
  var latest = 0;
  var searchTimer = null;
  search.addEventListener('input', function() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function() { shown = CRAWLS_ROWS; loadPages(); }, 300);
  });

  // Rows that stay the same keep their element, and with it the focus
  function showRows(pages, hasMore) {
    var seen = {};
    pages.forEach(function(page, i) {
      seen[page.n] = true;
      var text = JSON.stringify(page);
      var row = rows[page.n];
      if (!row || row.text !== text) {
        if (row) row.el.remove();
        row = rows[page.n] = { text: text, el: crawls_pageRow(page, onlyHost) };
      }
      var at = list.children[i] || null;
      if (at !== row.el) list.insertBefore(row.el, at);
    });
    Object.keys(rows).forEach(function(n) {
      if (seen[n]) return;
      rows[n].el.remove();
      delete rows[n];
    });
    emptyEl.hidden = pages.length > 0;
    emptyEl.textContent = 'No page matches.';
    more.hidden = !hasMore;
  }

  function loadPages() {
    var request = ++latest;
    var query = filter ? '&' + filter : '';
    var text = search.value.trim().toLowerCase().replace(/^https?:\\/\\//, '');
    var loading;
    if (text) {
      loading = (found ? Promise.resolve(found) : crawls_allPages(crawl.id, query)).then(function(pages) {
        if (request !== latest) return;
        found = pages;
        var matches = pages.filter(function(page) { return page.url.toLowerCase().replace(/^https?:\\/\\//, '').indexOf(text) !== -1; });
        showRows(matches.slice(0, shown), matches.length > shown);
      });
    } else {
      loading = loadUpTo(shown, query).then(function(result) {
        if (request === latest) showRows(result.pages, result.hasMore);
      });
    }
    return loading.catch(function() {
      if (request !== latest) return;
      emptyEl.hidden = false;
      emptyEl.textContent = 'Could not load the pages. Check your connection and reload.';
    });
  }

  // The first pages of a filter. "Show more" asks only for those that are missing.
  var loaded = { query: null, pages: [], next: 0 };
  function loadUpTo(count, query) {
    if (loaded.query !== query) loaded = { query: query, pages: [], next: 0 };
    var current = loaded;
    if (current.next === null || current.pages.length >= count) return Promise.resolve({ pages: current.pages.slice(0, count), hasMore: current.next !== null || current.pages.length > count });
    return cases_send('GET', '/v1/crawls/' + crawl.id + '/pages?limit=' + Math.min(CRAWLS_ALL_ROWS, count - current.pages.length) + query + (current.next ? '&after=' + current.next : '')).then(function(result) {
      if (!result.ok) throw new Error('Could not load the pages.');
      current.pages = current.pages.concat(result.data.data);
      current.next = result.data.next;
      return loadUpTo(count, query);
    });
  }

  function update(record) {
    crawl = record;
    var c = record.counts;
    var active = record.status === 'running' || record.status === 'waiting';
    statusEl.textContent = crawls_statusText(record, Date.now(), account);
    var progress = crawls_progress(record);
    progressRow.hidden = !active;
    bar.max = progress.total || 1;
    bar.value = progress.done;
    progressText.textContent = schedules_number(progress.done) + ' of ' + (progress.canGrow ? 'at least ' : '') + schedules_count(progress.total, 'page');
    countsEl.textContent = '';
    [[c.captured, 'captured', true], [c.failed, 'failed'], [c.capturing, 'being captured'], [progress.left, 'waiting'], [c.queued - progress.left, 'over the page limit'], [c.leftOut, 'left out']].forEach(function(part) {
      if (part[0] || part[2]) countsEl.appendChild(cases_el('span', '', schedules_number(part[0]) + ' ' + part[1]));
    });
    aboutEl.textContent = crawls_aboutText(record);
    notesEl.textContent = '';
    crawls_notes(record).concat(crawls_isSigning(record, Date.now()) ? ['WRL is making the signed list of this crawl.'] : [])
      .forEach(function(note) { notesEl.appendChild(cases_el('p', 'sites-hint', note)); });

    cancel.hidden = !active || !canCapture;
    if (!active) closeQuestion();
    pay.hidden = record.status !== 'waiting' || _authMethod !== 'session' || !account || account.hasPaymentMethod;
    var rest = record.endReason === 'page_limit' ? record.leftOutReasons.page_limit || 0 : 0;
    others.hidden = rest === 0;
    others.textContent = rest === 1 ? 'Capture the other page' : 'Capture the other ' + schedules_number(rest) + ' pages';
    csv.hidden = again.hidden = !record.finishedAt;
    schedule.hidden = !record.finishedAt || Boolean(record.scheduleId) || _authMethod !== 'session';
    signedList.hidden = !record.verifyUrl;
    if (record.scheduleId) showRun(record);
    var compared = record.compared || {};
    var changes = { 'change=changed': compared.changedPages || 0, 'change=new': compared.newPages || 0, 'change=gone': compared.gonePages || 0 };
    var numbers = Object.assign({ 'state=failed': c.failed, 'state=left_out': c.leftOut }, changes);
    // These filters are there only when they have a page
    var optional = Object.assign({ 'state=queued': c.queued }, changes);
    buttons.forEach(function(b) {
      b.el.textContent = b.label + (numbers[b.filter] ? ' (' + schedules_number(numbers[b.filter]) + ')' : '');
      b.el.hidden = optional[b.filter] === 0 && filter !== b.filter;
    });
    if (record.status === 'waiting' && !account) {
      cases_send('GET', '/v1/account/usage').then(function(result) {
        if (!result.ok || account) return;
        account = result.data;
        update(crawl);
      });
    }
  }

  function refresh() {
    return cases_send('GET', '/v1/crawls/' + crawl.id).then(function(result) {
      if (!box.isConnected || !result.ok) return;
      var ended = !crawl.finishedAt && result.data.finishedAt;
      update(result.data);
      loaded.query = null;
      found = null;
      loadPages();
      if (ended) crawls_announce(statusEl.textContent);
    });
  }
  // Captures of a cancelled crawl still finish, so the end is finishedAt
  var timer = null;
  function poll() {
    clearTimeout(timer);
    if (crawl.finishedAt && !crawls_isSigning(crawl, Date.now())) return;
    timer = setTimeout(function() {
      if (box.isConnected) refresh().then(poll);
    }, CRAWLS_POLL_MS);
  }

  update(first);
  loadPages();
  poll();
  heading.focus();
}
`;
