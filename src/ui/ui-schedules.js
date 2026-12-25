// tva
// Schedule management view for WRL.
// Exports a JS string constant for inline use in the HTML shell.

export const SCHEDULES_JS = `
// ---------------------------------------------------------------------------
// Schedules module state
// ---------------------------------------------------------------------------

var _schedulesLiveEl = null;
var _schedules = [];
var _scheduleLimit = null; // set by the operator, for some accounts only
var SCHEDULE_MAX_PAGES = 10000;
var SCHEDULE_MAX_STARTS = 100; // of a crawl
// Settings for the form, when the page of a crawl opens it
var _schedulesPrefill = null;
var SCHEDULE_CASE_HINT = 'The first capture of each page goes into the case, and after that each one whose text has changed. A case holds 500 captures. When it is full, the schedule goes on without it.';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function schedulesAnnounce(message) {
  if (!_schedulesLiveEl) return;
  _schedulesLiveEl.textContent = '';
  setTimeout(function() { _schedulesLiveEl.textContent = message; }, 50);
}

var SCHEDULE_FREQUENCIES = [
  { cron: '* * * * *',    label: 'Every minute',      phrase: 'every minute' },
  { cron: '*/5 * * * *',  label: 'Every 5 minutes',   phrase: 'every 5 minutes' },
  { cron: '*/15 * * * *', label: 'Every 15 minutes',  phrase: 'every 15 minutes' },
  { cron: '*/30 * * * *', label: 'Every 30 minutes',  phrase: 'every 30 minutes' },
  { cron: '0 * * * *',    label: 'Every hour',        phrase: 'every hour' },
  { cron: '0 */6 * * *',  label: 'Every 6 hours',     phrase: 'every 6 hours' },
  { cron: '0 */12 * * *', label: 'Every 12 hours',    phrase: 'every 12 hours' },
  { cron: '0 0 * * *',    label: 'Daily at midnight', phrase: 'once a day' },
  { cron: '0 0 * * 1',    label: 'Weekly on Monday',  phrase: 'once a week' },
];
// Fits into the free captures. Every hour would be 720 captures a month.
var SCHEDULE_DEFAULT_CRON = '0 0 * * *';

function schedules_frequency(cron) {
  for (var i = 0; i < SCHEDULE_FREQUENCIES.length; i++) {
    if (SCHEDULE_FREQUENCIES[i].cron === cron) return SCHEDULE_FREQUENCIES[i];
  }
  return null;
}

function cronToLabel(cron) {
  var known = schedules_frequency(cron);
  return known ? known.label : (cron || '');
}

function schedules_number(n) {
  return n.toLocaleString('en-US');
}

function schedules_count(n, word) {
  return schedules_number(n) + ' ' + word + (n === 1 ? '' : 's');
}

function schedules_eur(amount) {
  return '\\u20ac' + amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// '26 Dec, 00:00', in UTC like the cron expressions
function schedules_shortTime(isoStr) {
  return new Date(isoStr).toLocaleString('en-GB', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC',
  });
}

// ---------------------------------------------------------------------------
// The cost before saving, from POST /v1/schedules/estimate
// ---------------------------------------------------------------------------

// How long the free captures of a month last at this pace
function schedules_freeLastText(estimate) {
  var days = estimate.free.perMonth / (estimate.allSchedules.captures / estimate.days);
  if (days >= 2) return schedules_count(Math.round(days), 'day');
  if (days * 24 >= 2) return schedules_count(Math.round(days * 24), 'hour');
  return schedules_count(Math.max(1, Math.round(days * 24 * 60)), 'minute');
}

function schedules_costLines(estimate, cron) {
  var all = estimate.allSchedules;
  var paying = estimate.hasPaymentMethod;
  var free = schedules_number(estimate.free.perMonth);
  var qualified = estimate.cost.qualifiedTimestamps;
  var captureCost = estimate.cost.amount - qualified;
  var known = schedules_frequency(cron);
  var fits = paying ? captureCost <= 0 : all.captures <= estimate.free.perMonth;
  // A crawl counts with its page limit
  var about = estimate.atMost ? 'at most ' : 'about ';

  var first = (estimate.atMost ? 'At most ' : 'About ') + schedules_count(estimate.captures, 'capture') + ' a month (' +
    (estimate.atMost ? 'up to ' : '') + schedules_count(estimate.capturesPerRun, 'page') +
    ', ' + (known && !estimate.atMost ? known.phrase : schedules_count(estimate.runs, 'run')) + '). ';
  if (fits) first += 'They fit into the ' + free + ' free captures a month.';
  else if (paying) first += free + ' a month are free, the others cost ' + about + schedules_eur(captureCost) + '.';
  else {
    first += 'Only ' + free + ' a month are free' + (estimate.atMost ? '. When they are used up, the schedule stops capturing until the next month.'
      : ', so this schedule stops capturing after about ' + schedules_freeLastText(estimate) + ' each month.') +
      ' With a payment method a month costs ' + about + schedules_eur(captureCost) + '.';
  }

  var lines = [first];
  if (qualified > 0) {
    lines.push('Qualified timestamps: 50 a month are free' + (paying ? ', the others cost ' : '. With a payment method the others cost ') + about +
      schedules_eur(qualified) + '.');
  }
  if (all.captures > estimate.captures) {
    lines.push('With your other schedules: ' + (all.atMost ? 'at most ' : 'about ') + schedules_count(all.captures, 'capture') +
      (paying ? ' and ' + schedules_eur(all.amount) : '') + ' a month.');
  }
  var limit = estimate.monthlyLimit;
  if (paying && limit !== null && limit !== undefined && all.amount > limit) {
    lines.push('That is more than your monthly limit of ' + schedules_eur(limit) + '. Raise the limit on the Billing page, or capture less.');
  }
  return lines.concat(estimate.notes);
}

function schedules_hasCost(estimate) {
  return Boolean(estimate && estimate.hasPaymentMethod && estimate.cost.amount > 0);
}

function schedules_buttonText(verb, estimate) {
  return schedules_hasCost(estimate) ? verb + (estimate.atMost ? ', at most ' : ', about ') + schedules_eur(estimate.cost.amount) + ' a month' : verb;
}

// Asks for an estimate while a form is filled in, and keeps the form from saving
// a cost that was not on the screen. For schedules and crawls. options:
//   path, timeoutMs  the API that estimates
//   delay            milliseconds after the last change of the form
//   values()         the body of the request, or null when there is nothing to estimate
//   costs(estimate)  whether the user has to see this estimate before saving
//   outdated()       the form has changed, so the amount on the screen is not its cost
//   show(state)      state: { estimate, values }, { invalid: text }, { failed: true } or {}
function schedules_estimator(options) {
  var shownFor = ''; // the values that the state on the screen belongs to
  var shown = {};
  var timer = null;
  var latest = 0;
  var stale = false; // the form has changed since

  function currentValues() {
    var values = options.values();
    return values ? JSON.stringify(values) : '';
  }

  function show(values, state) {
    shownFor = values;
    shown = state;
    stale = false;
    options.show(shown);
  }

  // Resolves to 'free', 'cost', 'invalid' or 'unknown'
  function load() {
    clearTimeout(timer);
    var request = ++latest;
    var values = currentValues();
    if (!values) {
      show('', {});
      return Promise.resolve('free');
    }
    function unknown() {
      if (request === latest) show(values, { failed: true });
      return 'unknown';
    }
    return apiFetch(options.path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: values,
      timeoutMs: options.timeoutMs,
    }).then(function(res) {
      if (!res) return 'unknown'; // 401 handled by apiFetch
      if (!res.ok && [400, 403, 409].indexOf(res.status) < 0) return unknown();
      return res.json().then(function(data) {
        if (request !== latest) return 'unknown'; // the form has changed since
        if (!res.ok) {
          show(values, { invalid: data.detail || '' });
          return 'invalid';
        }
        show(values, { estimate: data, values: JSON.parse(values) });
        return options.costs(data) ? 'cost' : 'free';
      });
    }).catch(unknown);
  }

  return {
    load: load,
    paint: function() { options.show(shown); },
    // For the input events of the form
    changed: function() {
      clearTimeout(timer);
      latest++; // an answer still on its way belongs to the values before
      if (currentValues() === shownFor) {
        // Not on each letter of a name: a screen reader would read it all again
        if (stale) show(shownFor, shown);
        return;
      }
      stale = true;
      options.outdated();
      timer = setTimeout(load, options.delay);
    },
    // Resolves to true when the form may be saved. If its cost was not on the
    // screen yet, this shows it, and the user presses the button again.
    ready: function() {
      if (currentValues() === shownFor) return Promise.resolve(true);
      return load().then(function(result) { return result === 'free' || result === 'invalid'; });
    },
  };
}

// Writes a live region only when the text is another one, or it is read again
function schedules_say(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

// The estimate of a schedule form. parts: the elements lines, nextRuns and button,
// the verb of the button, and values().
function schedules_costBox(parts) {
  return schedules_estimator({
    path: '/v1/schedules/estimate',
    delay: 400,
    values: parts.values,
    costs: schedules_hasCost,
    outdated: function() { parts.button.textContent = parts.verb; },
    show: function(state) {
      var estimate = state.estimate || null;
      var runs = estimate ? estimate.nextRuns.map(function(run) { return schedules_shortTime(run).replace(',', ''); }) : [];
      schedules_say(parts.lines, estimate ? schedules_costLines(estimate, state.values.cron).join('\\n')
        : state.failed ? 'The cost could not be calculated. Press the button again to save without it.' : '');
      schedules_say(parts.nextRuns, runs.length ? 'Next runs: ' + runs.join(', ') : state.invalid ? crawls_errorText(state.invalid) : '');
      parts.button.textContent = schedules_buttonText(parts.verb, estimate);
    },
  });
}

function schedules_tooLongText(pages, isCrawl) {
  if (isCrawl) {
    return pages <= SCHEDULE_MAX_STARTS ? '' : 'A crawl can start at up to ' + SCHEDULE_MAX_STARTS + ' addresses. This list has ' + schedules_number(pages) + '.';
  }
  if (pages <= SCHEDULE_MAX_PAGES) return '';
  return 'A schedule can capture up to ' + schedules_number(SCHEDULE_MAX_PAGES) + ' pages. This list has ' + schedules_number(pages) + '.';
}

function schedules_limitText(count, limit) {
  return limit === null ? '' : count + ' of ' + limit + ' schedules';
}

// ---------------------------------------------------------------------------
// The last run, the second line of a row
// ---------------------------------------------------------------------------

function schedules_leftOutReason(endReason, count) {
  if (endReason === 'quota') return 'no captures were left this month';
  if (endReason === 'cancelled') return 'the schedule was paused';
  if (endReason === 'time_limit') return 'the run took 7 days';
  if (endReason === 'account') return 'the account could not capture';
  return (count === 1 ? 'it was' : 'they were') + ' flagged as unsafe';
}

// Why a run that crawls ended before it had all pages
var SCHEDULE_CRAWL_ENDS = {
  page_limit: 'It reached its page limit.',
  quota: 'It stopped because no captures were left this month.',
  cancelled: 'It was cancelled.',
  time_limit: 'It stopped after 7 days.',
  account: 'It stopped because the account could not capture.',
  site_refused: 'It stopped because the site refused WRL.',
};

// What changed between two runs that crawl: '3 changed, 2 new, 1 gone'
function schedules_comparedText(compared) {
  var parts = [[compared.changedPages, 'changed'], [compared.newPages, 'new'], [compared.gonePages, 'gone']]
    .filter(function(part) { return part[0] > 0; });
  return parts.length ? parts.map(function(part) { return schedules_number(part[0]) + ' ' + part[1]; }).join(', ') : 'Nothing changed';
}

function schedules_lastRunText(schedule) {
  var run = schedule.lastRun;
  if (schedule.lastCaptureStatus === 'skipped' && schedule.lastRunAt && (!run || schedule.lastRunAt > run.startedAt)) {
    return 'Skipped ' + schedules_shortTime(schedule.lastRunAt) + ': no captures left this month.';
  }
  if (!run) return '';
  var counts = run.counts;
  if (run.status === 'running') {
    // How many pages a crawl will find is not known before its end
    var pages = schedule.crawl ? schedules_number(counts.captured) + ' captured so far'
      : schedules_number(counts.found - counts.queued) + ' of ' + schedules_count(counts.found, 'page');
    if (run.skippedStarts === 0) return 'Running: ' + pages + '.';
    return 'The run before is still going: ' + pages + (schedule.crawl ? '. ' : ' started. ') + schedules_count(run.skippedStarts, 'start') +
      (run.skippedStarts === 1 ? ' was' : ' were') + ' skipped.';
  }
  var parts = [schedules_number(counts.captured) + ' captured'];
  if (counts.failed > 0) parts.push(schedules_number(counts.failed) + ' failed');
  if (schedule.crawl) {
    return ['Last run ' + schedules_shortTime(run.startedAt) + ': ' + parts.join(', ') + '.', SCHEDULE_CRAWL_ENDS[run.endReason],
      run.compared && schedules_comparedText(run.compared) + '.'].filter(Boolean).join(' ');
  }
  if (counts.leftOut > 0) {
    parts.push(schedules_number(counts.leftOut) + ' left out because ' + schedules_leftOutReason(run.endReason, counts.leftOut));
  }
  return 'Last run ' + schedules_shortTime(run.startedAt) + ': ' + parts.join(', ') + '.' +
    (run.changed > 0 ? ' ' + schedules_number(run.changed) + ' changed.' : '');
}

// What the schedule of the nudge below makes: one capture each Monday
var SCHEDULE_NUDGE_COST = '4 or 5 captures a month. 200 a month are free.';

// Link that opens this view with the create form filled in: the URL, each Monday,
// and the weekly email about changes. The schedule nudge on capture pages and in the
// captures list. Null for non-http(s) URLs.
function scheduleNudgeHref(url) {
  if (!/^https?:/i.test(url || '')) return null;
  return '#/schedules?url=' + encodeURIComponent(url) + '&cron=' + encodeURIComponent('0 0 * * 1') + '&notify=weekly';
}

// The URL to fill in from a schedules query ('?url=...'), or '' when there is
// none, its encoding is broken, or it isn't http(s).
function schedulePrefillUrl(query) {
  var m = /[?&]url=([^&]*)/.exec(query || '');
  if (!m) return '';
  var url;
  try {
    url = decodeURIComponent(m[1]);
  } catch (e) {
    return ''; // broken percent-encoding: leave the field empty
  }
  return /^https?:/i.test(url) ? url : '';
}

// How often, from a schedules query ('?cron=...'), if the list has it.
function schedulePrefillCron(query) {
  var m = /[?&]cron=([^&]*)/.exec(query || '');
  var known = SCHEDULE_FREQUENCIES.filter(function(frequency) { return m && m[1] === encodeURIComponent(frequency.cron); })[0];
  return known ? known.cron : SCHEDULE_DEFAULT_CRON;
}

// The choice of emails about changes in a schedules query ('?notify=weekly').
function schedulePrefillEmail(query) {
  var m = /[?&]notify=(weekly|daily|immediate)(&|$)/.exec(query || '');
  return m ? m[1] : 'off';
}

// Next run column, in UTC like the cron expression. A paused schedule has no next run: resuming picks a new
// time from now (phase 0132), so the stored value would be misleading.
function scheduleNextRunText(schedule) {
  if (!schedule || schedule.paused) return '\u2014';
  return formatScheduleDatetime(schedule.nextRunAt);
}

function formatScheduleDatetime(isoStr) {
  if (!isoStr) return '\u2014';
  try {
    return new Date(isoStr).toLocaleString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC', timeZoneName: 'short',
    });
  } catch (e) {
    return isoStr;
  }
}

// What the status badge says. The API sends lastCaptureStatus; until phase
// 0132 this read lastRunStatus, which doesn't exist, so it never said Error.
function scheduleStatusLabel(schedule) {
  if (schedule.paused) return 'Paused';
  if (!schedule.lastRunAt) return 'Pending';
  if (schedule.lastCaptureStatus === 'failed') return 'Error';
  if (schedule.lastCaptureStatus === 'skipped') return 'Skipped';
  if (schedule.lastCaptureStatus === 'blocked') return 'Blocked';
  return 'Active';
}

var SCHEDULE_BADGE_CLASS = { Paused: 'badge--skip', Pending: 'badge--pass', Error: 'badge--fail', Skipped: 'badge--skip', Blocked: 'badge--fail', Active: 'badge--pass' };

function scheduleStatusBadge(schedule) {
  var badge = document.createElement('span');
  var label = scheduleStatusLabel(schedule);
  badge.className = 'badge ' + SCHEDULE_BADGE_CLASS[label];
  badge.textContent = label;
  if (label === 'Skipped') badge.title = 'The last run was skipped because the monthly capture limit was reached.';
  if (label === 'Blocked') badge.title = 'The last run was not captured because the URL was flagged as unsafe.';
  return badge;
}

// The URLs typed into a URL field, one per line: trimmed, blank lines left out.
// Of a row pasted from a spreadsheet, the address.
function scheduleUrlLines(text) {
  return bulk_lines(text);
}

// The URL part of a schedule body: url for one line, urls for a watch list.
function scheduleUrlFields(lines) {
  return lines.length === 1 ? { url: lines[0] } : { urls: lines };
}

// ---------------------------------------------------------------------------
// What a schedule captures: the pages of its list, or a website that it crawls
// ---------------------------------------------------------------------------

var SCHEDULE_PAGES_LABEL = 'Pages, one address per line';
var SCHEDULE_STARTS_LABEL = 'Start at (one address per line)';

// The choice and the settings of the crawl, for the create form and the edit form.
// setLabel(text) names the field with the addresses.
function schedules_whatFields(id, setLabel) {
  var what = crawls_choice(id + '-what', 'What to capture', [['list', 'Pages I list'], ['crawl', 'A website, by following its links']], 'list');
  var settings = cases_el('div', 'schedule-crawl');
  var scope = crawls_choice(id + '-scope', 'Which links to follow', CRAWLS_SCOPES, 'host');
  var links = crawls_linkFields(id);
  var more = cases_el('details', 'crawls-more');
  more.appendChild(cases_el('summary', '', 'More options'));
  more.appendChild(links.options);
  [scope.el, links.limit, more].forEach(function(el) { settings.appendChild(el); });

  function isCrawl() { return what.value() === 'crawl'; }
  function show() {
    settings.hidden = !isCrawl();
    setLabel(isCrawl() ? SCHEDULE_STARTS_LABEL : SCHEDULE_PAGES_LABEL);
  }
  what.radios.forEach(function(radio) { radio.addEventListener('change', show); });
  return {
    choice: what.el,
    settings: settings,
    isCrawl: isCrawl,
    // The field crawl of a schedule, null for a list
    read: function() { return isCrawl() ? Object.assign({ scope: scope.value() }, links.read()) : null; },
    set: function(crawl) {
      what.set(crawl ? 'crawl' : 'list');
      scope.set(crawl ? crawl.scope : 'host');
      links.set(crawl || {});
      more.open = links.hasOptions();
      show();
    },
  };
}

// 'Crawls this website, up to 500 pages'
function schedules_crawlText(crawl) {
  return 'Crawls this website' + (crawl.scope === 'subdomains' ? ' and its subdomains' : '') + ', up to ' + schedules_count(crawl.maxPages, 'page');
}

function schedules_sameCrawl(a, b) {
  function text(crawl) {
    return crawl ? JSON.stringify([crawl.scope, crawl.maxPages, crawl.pathPrefix || null, crawl.maxDepth || null, crawl.sitemap, crawl.robots || 'respect']) : '';
  }
  return text(a) === text(b);
}

// The choice of a case for the captures. Hidden until the account has one.
function schedules_caseField(id, chosen, hint, changed) {
  var el = cases_el('div', 'schedule-case');
  var label = cases_el('label', 'schedule-field-label', 'Put the captures into a case');
  label.htmlFor = id;
  el.appendChild(label);
  var select = cases_el('select', 'input cases-select');
  select.id = id;
  el.appendChild(select);
  var hintEl = cases_el('p', 'schedule-form-preview', hint);
  hintEl.id = id + '-hint';
  select.setAttribute('aria-describedby', hintEl.id);
  el.appendChild(hintEl);
  if (changed) select.addEventListener('change', changed);

  var known = false;
  function show(records) {
    var value = known ? select.value : chosen || '';
    known = true;
    select.textContent = '';
    [{ id: '', name: 'No case' }].concat(records).forEach(function(record) {
      var option = cases_el('option', '', record.name);
      option.value = record.id;
      select.appendChild(option);
    });
    select.value = value;
    el.hidden = records.length === 0;
  }
  show(chosen ? [{ id: chosen, name: 'The case you chose' }] : []);
  return {
    el: el,
    load: function() {
      return cases_send('GET', '/v1/cases').then(function(result) { if (result.ok) show(result.data.data); });
    },
    value: function() { return select.value || null; },
    set: function(value) { select.value = value || ''; },
  };
}

// Opens the create form with settings: urls, name, qualifiedTimestamp, crawl and caseId
function schedules_openForm(settings) {
  _schedulesPrefill = settings;
  location.hash = '#/schedules';
}

// The PATCH body for an edit: only fields whose trimmed value differs from the
// schedule. An empty name is left out, since the API needs 1-128 characters.
// values.url holds the URL field's text, one URL per line (backlog #59);
// values.qualifiedTimestamp is true, false or null for the account setting;
// values.changeNotifications is the body of changes_body(); values.crawl holds
// the settings of a crawl or null; values.caseId is a case or null.
function scheduleUpdateBody(schedule, values) {
  var body = {};
  var name = (values.name || '').trim();
  var lines = scheduleUrlLines(values.url);
  var current = schedule.urls || (schedule.url ? [schedule.url] : []);
  var cron = (values.cron || '').trim();
  if (name && name !== (schedule.name || '')) body.name = name;
  if (lines.length > 0 && lines.join('\\n') !== current.join('\\n')) {
    var urlFields = scheduleUrlFields(lines);
    if (urlFields.url) body.url = urlFields.url; else body.urls = urlFields.urls;
  }
  if (cron && cron !== (schedule.cron || '')) body.cron = cron;
  var currentQualified = typeof schedule.qualifiedTimestamp === 'boolean' ? schedule.qualifiedTimestamp : null;
  if (values.qualifiedTimestamp !== undefined && values.qualifiedTimestamp !== currentQualified) {
    body.qualifiedTimestamp = values.qualifiedTimestamp;
  }
  if (values.changeNotifications && changes_differs(schedule.changeNotifications, values.changeNotifications)) {
    body.changeNotifications = values.changeNotifications;
  }
  if (values.crawl !== undefined && !schedules_sameCrawl(schedule.crawl, values.crawl)) body.crawl = values.crawl;
  if (values.caseId !== undefined && values.caseId !== (schedule.caseId || null)) body.caseId = values.caseId;
  return body;
}

// Send a PATCH and hand back { ok, schedule } or { ok: false, message }.
function patchSchedule(scheduleId, body) {
  return apiFetch('/v1/schedules/' + encodeURIComponent(scheduleId), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(function(res) {
    if (!res) return { ok: false, message: '' };
    return res.json().catch(function() { return {}; }).then(function(data) {
      if (res.ok) return { ok: true, schedule: data };
      return { ok: false, message: data.detail || ('Could not update the schedule (HTTP ' + res.status + ').') };
    });
  }).catch(function() {
    return { ok: false, message: 'Connection failed updating the schedule. Check your network.' };
  });
}

// Replace a schedule in _schedules and re-render its row in place.
function replaceScheduleRow(row, updated, listEl) {
  for (var k = 0; k < _schedules.length; k++) {
    if (_schedules[k].id === updated.id) { _schedules[k] = updated; break; }
  }
  var fresh = buildScheduleRow(updated, listEl);
  row.replaceWith(fresh);
  return fresh;
}

// ---------------------------------------------------------------------------
// renderSchedules() -- builds DOM skeleton for the schedules view
// ---------------------------------------------------------------------------

function renderSchedules() {
  document.title = 'Schedules \u2014 WRL';

  var view = document.getElementById('view');
  // Safe: clearing the static view container; no user or API data involved
  view.textContent = '';

  // aria-live region for status announcements (sr-only, not visible)
  var liveEl = document.createElement('div');
  liveEl.setAttribute('aria-live', 'polite');
  liveEl.setAttribute('aria-atomic', 'true');
  liveEl.className = 'sr-only';
  liveEl.id = 'schedules-live';
  view.appendChild(liveEl);
  _schedulesLiveEl = liveEl;

  // Page heading
  var h1 = document.createElement('h1');
  h1.className = 'captures-heading';
  h1.tabIndex = -1;
  h1.textContent = 'Schedules';
  view.appendChild(h1);

  // --- Create form section ---
  var formSection = document.createElement('section');
  formSection.setAttribute('aria-label', 'Create new schedule');
  formSection.className = 'schedule-form-section card';

  var formH2 = document.createElement('h2');
  formH2.className = 'settings-section-heading';
  formH2.textContent = 'Create new schedule';
  formSection.appendChild(formH2);

  var form = document.createElement('form');
  form.id = 'schedule-create-form';
  form.className = 'schedule-form';
  form.noValidate = true;

  // A list of pages or a crawl, and the URL input for both
  var urlLabel = document.createElement('label');
  urlLabel.htmlFor = 'schedule-url';
  urlLabel.className = 'schedule-field-label';
  var what = schedules_whatFields('schedule-crawl', function(text) { urlLabel.textContent = text; });
  form.appendChild(what.choice);
  form.appendChild(urlLabel);

  var urlInput = document.createElement('textarea');
  urlInput.id = 'schedule-url';
  urlInput.className = 'input schedule-url-input';
  urlInput.rows = 3;
  urlInput.placeholder = 'https://example.com';
  urlInput.autocomplete = 'url';
  urlInput.required = true;
  var hashQuery = (location.hash || '').split('?')[1];
  var prefill = _schedulesPrefill || {};
  _schedulesPrefill = null;
  urlInput.value = prefill.urls ? prefill.urls.join('\\n') : schedulePrefillUrl(hashQuery ? '?' + hashQuery : '');
  form.appendChild(urlInput);
  what.set(prefill.crawl);
  form.appendChild(what.settings);

  // Frequency select
  var freqLabel = document.createElement('label');
  freqLabel.htmlFor = 'schedule-freq';
  freqLabel.className = 'schedule-field-label';
  freqLabel.textContent = 'How often (UTC)';
  form.appendChild(freqLabel);

  var freqSelect = document.createElement('select');
  freqSelect.id = 'schedule-freq';
  freqSelect.className = 'input';

  SCHEDULE_FREQUENCIES.concat({ cron: '__custom__', label: 'Custom' }).forEach(function(frequency) {
    var opt = document.createElement('option');
    opt.value = frequency.cron;
    opt.textContent = frequency.label;
    freqSelect.appendChild(opt);
  });
  freqSelect.value = schedulePrefillCron(hashQuery ? '?' + hashQuery : '');
  form.appendChild(freqSelect);

  // Custom cron input (hidden until Custom is selected)
  var customCronWrap = document.createElement('div');
  customCronWrap.id = 'schedule-cron-custom-wrap';
  customCronWrap.style.display = 'none';

  var customCronLabel = document.createElement('label');
  customCronLabel.htmlFor = 'schedule-cron-custom';
  customCronLabel.className = 'schedule-field-label';
  customCronLabel.textContent = 'Custom cron expression';
  customCronWrap.appendChild(customCronLabel);

  var customCronInput = document.createElement('input');
  customCronInput.type = 'text';
  customCronInput.id = 'schedule-cron-custom';
  customCronInput.className = 'input';
  customCronInput.placeholder = '0 8 * * 1-5';
  customCronInput.setAttribute('aria-describedby', 'schedule-cron-hint');
  customCronWrap.appendChild(customCronInput);

  var customCronHint = document.createElement('p');
  customCronHint.id = 'schedule-cron-hint';
  customCronHint.className = 'schedule-form-preview';
  customCronHint.textContent = '5 fields: minute, hour, day of month, month, day of week. Example: 0 8 * * 1-5 runs at 08:00 UTC from Monday to Friday. The shortest interval is 1 minute.';
  customCronWrap.appendChild(customCronHint);

  form.appendChild(customCronWrap);

  // The next runs, or what is wrong with a custom cron expression
  var previewEl = document.createElement('p');
  previewEl.id = 'schedule-next-preview';
  previewEl.className = 'schedule-form-preview';
  previewEl.setAttribute('aria-live', 'polite');
  form.appendChild(previewEl);

  // Emails about changes
  var changeFields = changes_fields('schedule-changes', { email: schedulePrefillEmail(hashQuery ? '?' + hashQuery : '') });
  form.appendChild(changeFields.el);

  // Name input
  var nameLabel = document.createElement('label');
  nameLabel.htmlFor = 'schedule-name';
  nameLabel.className = 'schedule-field-label';
  nameLabel.textContent = 'Name';
  form.appendChild(nameLabel);

  var nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.id = 'schedule-name';
  nameInput.className = 'input';
  nameInput.placeholder = 'e.g. Daily homepage check';
  nameInput.required = true;
  nameInput.maxLength = 128;
  nameInput.value = prefill.name || '';
  form.appendChild(nameInput);

  // Qualified timestamp choice
  var qualifiedLabel = document.createElement('label');
  qualifiedLabel.htmlFor = 'schedule-qualified';
  qualifiedLabel.className = 'schedule-field-label';
  qualifiedLabel.textContent = QUALIFIED_LABEL;
  form.appendChild(qualifiedLabel);

  var qualifiedSelect = qualified_select('schedule-qualified', null);
  qualifiedSelect.value = qualified_toValue(prefill.qualifiedTimestamp);
  qualifiedSelect.setAttribute('aria-describedby', 'schedule-qualified-price');
  form.appendChild(qualifiedSelect);

  var qualifiedPrice = document.createElement('p');
  qualifiedPrice.id = 'schedule-qualified-price';
  qualifiedPrice.className = 'schedule-form-preview';
  qualifiedPrice.textContent = QUALIFIED_PRICE;
  form.appendChild(qualifiedPrice);

  var caseField = schedules_caseField('schedule-case', prefill.caseId, SCHEDULE_CASE_HINT);
  form.appendChild(caseField.el);

  // What it costs, above the button
  var costEl = document.createElement('p');
  costEl.id = 'schedule-cost';
  costEl.className = 'schedule-cost';
  costEl.setAttribute('aria-live', 'polite');
  form.appendChild(costEl);

  // Form status region (success / error announcements)
  var statusEl = document.createElement('div');
  statusEl.id = 'schedule-form-status';
  statusEl.setAttribute('role', 'status');
  statusEl.setAttribute('aria-live', 'polite');
  statusEl.className = 'sr-only';
  form.appendChild(statusEl);

  // Inline error display
  var formErrorEl = document.createElement('div');
  formErrorEl.id = 'schedule-form-error';
  formErrorEl.className = 'alert alert--error';
  formErrorEl.setAttribute('role', 'alert');
  formErrorEl.style.display = 'none';
  form.appendChild(formErrorEl);

  // Submit button
  var createBtn = document.createElement('button');
  createBtn.type = 'submit';
  createBtn.id = 'schedule-create-btn';
  createBtn.className = 'btn btn--primary';
  createBtn.textContent = 'Create schedule';
  form.appendChild(createBtn);

  formSection.appendChild(form);
  view.appendChild(formSection);

  // --- Limit indicator ---
  var limitEl = document.createElement('p');
  limitEl.id = 'schedule-limit';
  limitEl.className = 'captures-count';
  limitEl.textContent = '';
  view.appendChild(limitEl);

  // --- List section ---
  var listSection = document.createElement('section');
  listSection.setAttribute('aria-label', 'Schedules list');
  listSection.tabIndex = -1;

  // Column header row
  var headerRow = document.createElement('div');
  headerRow.className = 'schedule-header-row';
  headerRow.setAttribute('aria-hidden', 'true');

  var hUrl = document.createElement('span');
  hUrl.className = 'schedule-col-url';
  hUrl.textContent = 'URL';
  headerRow.appendChild(hUrl);

  var hFreq = document.createElement('span');
  hFreq.className = 'schedule-col-freq';
  hFreq.textContent = 'Frequency';
  headerRow.appendChild(hFreq);

  var hNext = document.createElement('span');
  hNext.className = 'schedule-col-next';
  hNext.textContent = 'Next Run';
  headerRow.appendChild(hNext);

  var hActions = document.createElement('span');
  hActions.className = 'schedule-col-actions';
  hActions.textContent = 'Actions';
  headerRow.appendChild(hActions);

  listSection.appendChild(headerRow);

  // List container
  var listEl = document.createElement('div');
  listEl.id = 'schedule-list';
  listEl.className = 'schedule-list';
  listEl.setAttribute('role', 'list');

  var emptyEl = document.createElement('p');
  emptyEl.id = 'schedule-list-empty';
  emptyEl.className = 'capture-empty';
  emptyEl.textContent = 'No scheduled captures yet.';
  listEl.appendChild(emptyEl);

  listSection.appendChild(listEl);
  view.appendChild(listSection);

  // Stash refs on form for mountSchedules
  form._urlInput = urlInput;
  form._what = what;
  form._freqSelect = freqSelect;
  form._customCronWrap = customCronWrap;
  form._customCronInput = customCronInput;
  form._cost = schedules_costBox({
    lines: costEl,
    nextRuns: previewEl,
    button: createBtn,
    verb: 'Create schedule',
    values: function() {
      var cron = schedules_formCron(form);
      var pages = scheduleUrlLines(urlInput.value).length;
      if (!cron || schedules_tooLongText(pages, what.isCrawl())) return null;
      // Before the first address is typed the cost is that of one page
      var values = { cron: cron, urlCount: Math.max(1, pages), qualifiedTimestamp: qualified_fromValue(qualifiedSelect.value) };
      if (what.isCrawl()) values.crawl = what.read();
      return values;
    },
  });
  form._nameInput = nameInput;
  form._qualifiedSelect = qualifiedSelect;
  form._changeFields = changeFields;
  form._caseField = caseField;
  form._statusEl = statusEl;
  form._formErrorEl = formErrorEl;
  form._createBtn = createBtn;
  form._limitEl = limitEl;
  form._listEl = listEl;

  h1.focus();
}

// The cron expression of the create form, '' while the custom field is empty
function schedules_formCron(form) {
  return form._freqSelect.value === '__custom__' ? form._customCronInput.value.trim() : form._freqSelect.value;
}

// ---------------------------------------------------------------------------
// buildScheduleRow -- single schedule row with inline delete confirmation
// ---------------------------------------------------------------------------

function buildScheduleRow(schedule, listEl) {
  var row = document.createElement('div');
  row.className = 'schedule-item';
  row.setAttribute('role', 'listitem');
  row.dataset.scheduleId = schedule.id || '';

  // URL cell
  var urlCell = document.createElement('span');
  urlCell.className = 'schedule-col-url schedule-url-cell';
  // The list answer has the first 100 URLs of a schedule and the number of all
  var scheduleUrls = schedule.urls || (schedule.url ? [schedule.url] : []);
  var pageCount = schedule.urlCount || scheduleUrls.length;
  urlCell.title = scheduleUrls.slice(0, 100).join('\\n') + (pageCount > 100 ? '\\nand ' + schedules_number(pageCount - 100) + ' more' : '');

  var urlText = document.createElement('span');
  urlText.className = 'schedule-url-text';
  urlText.textContent = schedule.url || '(no URL)';
  urlCell.appendChild(urlText);

  // The number of pages on a line of its own, where a long address can't push it out
  [pageCount > 1 ? 'and ' + schedules_number(pageCount - 1) + ' more' : '', schedule.crawl ? schedules_crawlText(schedule.crawl) : '', schedule.name].forEach(function(text, i) {
    if (!text) return;
    var line = document.createElement('span');
    line.className = 'schedule-name-text' + (i === 1 ? ' schedule-crawl-text' : '');
    line.textContent = text;
    urlCell.appendChild(line);
  });

  // Status and change badges sit under the URL so the action buttons fit on one line
  var badges = document.createElement('span');
  badges.className = 'schedule-badges';
  urlCell.appendChild(badges);

  row.appendChild(urlCell);

  // Frequency cell
  var freqCell = document.createElement('span');
  freqCell.className = 'schedule-col-freq';
  freqCell.textContent = cronToLabel(schedule.cron);
  if (schedule.changeNotifications && schedule.changeNotifications.email !== 'off') {
    var changeEmails = document.createElement('span');
    changeEmails.className = 'schedule-change-emails';
    changeEmails.textContent = 'Change emails: ' + changes_howOften(schedule.changeNotifications.email);
    freqCell.appendChild(changeEmails);
  }
  row.appendChild(freqCell);

  // Next run cell
  var nextCell = document.createElement('span');
  nextCell.className = 'schedule-col-next';
  nextCell.textContent = scheduleNextRunText(schedule);
  row.appendChild(nextCell);

  if (schedule.caseId) {
    var caseLine = document.createElement('span');
    caseLine.className = 'schedule-name-text';
    caseLine.appendChild(document.createTextNode('Changed pages go into '));
    caseLine.appendChild(cases_link(cases_hash(schedule.caseId), 'a case'));
    urlCell.insertBefore(caseLine, badges);
  }

  // Second line of the row
  var lastRun = schedules_lastRunText(schedule);
  if (lastRun) {
    var lastRunEl = document.createElement('span');
    lastRunEl.className = 'schedule-last-run';
    lastRunEl.textContent = lastRun;
    row.appendChild(lastRunEl);
  }

  // Actions cell
  var actionsCell = document.createElement('div');
  actionsCell.className = 'schedule-col-actions schedule-actions';

  // Status badge
  badges.appendChild(scheduleStatusBadge(schedule));

  // Change badge: shown when schedule carries changeSummary from last capture. For a
  // crawl the second line says what changed
  if (schedule.changeSummary && schedule.lastCaptureId && !schedule.crawl) {
    var cs = schedule.changeSummary;
    var changed = cs.text ? cs.text.changed : cs.changed;
    if (changed === true && cs.previousCaptureId) {
      var changeBadge = document.createElement('a');
      changeBadge.className = 'badge badge--change-link';
      changeBadge.href = '#/diff/' + cs.previousCaptureId + '/' + schedule.lastCaptureId;
      changeBadge.textContent = 'Changed';
      changeBadge.setAttribute('aria-label', 'View changes from previous capture');
      badges.appendChild(changeBadge);
    } else if (changed === false) {
      var unchangedBadge = document.createElement('span');
      unchangedBadge.className = 'badge badge--unchanged';
      unchangedBadge.textContent = 'Unchanged';
      badges.appendChild(unchangedBadge);
    }
  }

  // View this schedule's captures (phase 0132)
  var viewLink = document.createElement('a');
  viewLink.className = 'btn btn--ghost btn--sm schedule-view-captures';
  viewLink.href = (schedule.crawl ? '#/crawls?schedule=' : '#/captures?schedule=') + encodeURIComponent(schedule.id || '');
  viewLink.textContent = schedule.crawl ? 'Runs' : 'Captures';
  viewLink.setAttribute('aria-label', 'View ' + (schedule.crawl ? 'the runs of' : 'captures made by') + ' the schedule for ' + (schedule.url || 'this URL'));
  actionsCell.appendChild(viewLink);

  // Pause / resume
  var pauseBtn = document.createElement('button');
  pauseBtn.type = 'button';
  pauseBtn.className = 'btn btn--ghost btn--sm schedule-pause-btn';
  pauseBtn.textContent = schedule.paused ? 'Resume' : 'Pause';
  pauseBtn.setAttribute('aria-label', (schedule.paused ? 'Resume' : 'Pause') + ' the schedule for ' + (schedule.url || 'this URL'));
  pauseBtn.addEventListener('click', function() {
    var wantPaused = !schedule.paused;
    pauseBtn.disabled = true;
    pauseBtn.textContent = wantPaused ? 'Pausing...' : 'Resuming...';
    patchSchedule(schedule.id || '', { paused: wantPaused }).then(function(result) {
      if (result.ok) {
        var fresh = replaceScheduleRow(row, result.schedule, listEl);
        var freshBtn = fresh.querySelector('.schedule-pause-btn');
        if (freshBtn) freshBtn.focus();
        schedulesAnnounce(wantPaused ? 'Schedule paused.' : 'Schedule resumed. Next run ' + formatScheduleDatetime(result.schedule.nextRunAt) + '.');
        return;
      }
      pauseBtn.disabled = false;
      pauseBtn.textContent = schedule.paused ? 'Resume' : 'Pause';
      if (result.message) schedulesAnnounce(result.message);
    });
  });
  actionsCell.appendChild(pauseBtn);

  // Edit: an inline form under the row
  var editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'btn btn--ghost btn--sm schedule-edit-btn';
  editBtn.textContent = 'Edit';
  editBtn.setAttribute('aria-label', 'Edit the schedule for ' + (schedule.url || 'this URL'));
  editBtn.setAttribute('aria-expanded', 'false');
  actionsCell.appendChild(editBtn);

  var editForm = document.createElement('form');
  editForm.className = 'schedule-edit-form';
  editForm.hidden = true;
  editForm.noValidate = true;

  function editField(labelText, value, placeholder, rows) {
    var wrap = document.createElement('label');
    wrap.className = 'schedule-edit-field';
    var caption = document.createElement('span');
    caption.className = 'schedule-field-label';
    caption.textContent = labelText;
    var input = document.createElement(rows ? 'textarea' : 'input');
    if (rows) input.rows = rows; else input.type = 'text';
    input.className = 'input';
    input.value = value || '';
    if (placeholder) input.placeholder = placeholder;
    wrap.appendChild(caption);
    wrap.appendChild(input);
    editForm.appendChild(wrap);
    return input;
  }
  var editWhat = schedules_whatFields('edit-crawl-' + (schedule.id || ''), function(text) {
    urlInput.parentNode.firstChild.textContent = text;
  });
  editForm.appendChild(editWhat.choice);
  var nameInput = editField('Name', schedule.name, 'Optional');
  var editUrls = schedule.urls || (schedule.url ? [schedule.url] : []);
  var urlInput = editField(SCHEDULE_PAGES_LABEL, editUrls.join('\\n'), 'https://', Math.min(Math.max(editUrls.length, 1), 8));
  var cronInput = editField('Cron (UTC, at most once a minute)', schedule.cron, '0 0 * * *');
  editWhat.set(schedule.crawl);
  editForm.appendChild(editWhat.settings);
  var editQualified = qualified_select('edit-qualified-' + (schedule.id || ''), schedule.qualifiedTimestamp);
  editForm.appendChild(qualified_row(editQualified));
  var editChanges = changes_fields('edit-changes-' + (schedule.id || ''), schedule.changeNotifications);
  editForm.appendChild(editChanges.el);
  var editCase = schedules_caseField('edit-case-' + (schedule.id || ''), schedule.caseId, SCHEDULE_CASE_HINT);
  editForm.appendChild(editCase.el);

  var editNextRuns = document.createElement('p');
  editNextRuns.className = 'schedule-cost';
  editNextRuns.setAttribute('aria-live', 'polite');
  editForm.appendChild(editNextRuns);
  var editCost = document.createElement('p');
  editCost.className = 'schedule-cost';
  editCost.setAttribute('aria-live', 'polite');
  editForm.appendChild(editCost);

  var editError = document.createElement('p');
  editError.className = 'schedule-edit-error';
  editError.setAttribute('role', 'alert');
  editForm.appendChild(editError);

  var editActions = document.createElement('div');
  editActions.className = 'schedule-edit-actions';
  var saveBtn = document.createElement('button');
  saveBtn.type = 'submit';
  saveBtn.className = 'btn btn--primary btn--sm';
  saveBtn.textContent = 'Save';
  var cancelEditBtn = document.createElement('button');
  cancelEditBtn.type = 'button';
  cancelEditBtn.className = 'btn btn--ghost btn--sm';
  cancelEditBtn.textContent = 'Cancel';
  editActions.appendChild(saveBtn);
  editActions.appendChild(cancelEditBtn);
  editForm.appendChild(editActions);

  function editValues() {
    return {
      name: nameInput.value, url: urlInput.value, cron: cronInput.value, qualifiedTimestamp: qualified_fromValue(editQualified.value),
      changeNotifications: editChanges.read().body, crawl: editWhat.read(), caseId: editCase.value(),
    };
  }
  var cost = schedules_costBox({
    lines: editCost,
    nextRuns: editNextRuns,
    button: saveBtn,
    verb: 'Save',
    // Only when the change can change the cost
    values: function() {
      var changes = scheduleUpdateBody(schedule, editValues());
      delete changes.name;
      delete changes.changeNotifications;
      delete changes.caseId;
      var pages = scheduleUrlLines(urlInput.value).length;
      if (Object.keys(changes).length === 0 || schedules_tooLongText(pages, editWhat.isCrawl())) return null;
      var values = { scheduleId: schedule.id, cron: changes.cron || schedule.cron };
      if (changes.url || changes.urls) values.urlCount = pages;
      if (changes.qualifiedTimestamp !== undefined) values.qualifiedTimestamp = changes.qualifiedTimestamp;
      if (changes.crawl !== undefined) values.crawl = changes.crawl;
      return values;
    },
  });
  editForm.addEventListener('input', cost.changed);

  // The list answer has only the first 100 URLs. Saving those would drop the others.
  function loadAllUrls() {
    urlInput.disabled = true;
    apiFetch('/v1/schedules/' + encodeURIComponent(schedule.id || '')).then(function(res) {
      if (!res) return null;
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json().then(function(full) {
        schedule.urls = full.urls;
        urlInput.value = full.urls.join('\\n');
        urlInput.disabled = false;
      });
    }).catch(function() {
      editError.textContent = 'Could not load all pages of this schedule. You can still change the other fields.';
    });
  }

  function closeEdit() {
    editForm.hidden = true;
    editBtn.setAttribute('aria-expanded', 'false');
    editError.textContent = '';
    editBtn.focus();
  }
  editBtn.addEventListener('click', function() {
    var opening = editForm.hidden;
    editForm.hidden = !opening;
    editBtn.setAttribute('aria-expanded', opening ? 'true' : 'false');
    if (opening) nameInput.focus();
    if (opening) editCase.load();
    if (opening && schedule.urls && pageCount > schedule.urls.length) loadAllUrls();
  });
  cancelEditBtn.addEventListener('click', closeEdit);
  // For a link to the setting of this schedule, from an email or the Notifications page
  row._openChanges = function() {
    editBtn.click();
    row.scrollIntoView();
    editChanges.focus();
  };
  editForm.addEventListener('submit', function(e) {
    e.preventDefault();
    var body = scheduleUpdateBody(schedule, editValues());
    editError.textContent = editChanges.read().error || schedules_tooLongText(scheduleUrlLines(urlInput.value).length, editWhat.isCrawl());
    if (editError.textContent) return;
    if (Object.keys(body).length === 0) { closeEdit(); return; }
    cost.ready().then(function(ready) {
      if (!ready) return;
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving...';
      patchSchedule(schedule.id || '', body).then(function(result) {
        if (result.ok) {
          var fresh = replaceScheduleRow(row, result.schedule, listEl);
          var freshEdit = fresh.querySelector('.schedule-edit-btn');
          if (freshEdit) freshEdit.focus();
          schedulesAnnounce('Schedule updated.');
          return;
        }
        saveBtn.disabled = false;
        cost.paint();
        editError.textContent = crawls_errorText(result.message);
      });
    });
  });

  // Delete button
  var deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.className = 'btn btn--ghost btn--sm schedule-delete-btn';
  deleteBtn.textContent = 'Delete';
  deleteBtn.setAttribute('aria-label', 'Delete schedule for ' + (schedule.url || 'this URL'));

  // Inline confirmation area
  var confirmArea = document.createElement('div');
  confirmArea.className = 'settings-confirm';
  confirmArea.style.display = 'none';
  confirmArea.setAttribute('role', 'group');
  confirmArea.setAttribute('aria-label', 'Confirm schedule deletion');

  var confirmText = document.createElement('span');
  confirmText.className = 'settings-confirm-text';
  confirmText.textContent = 'Delete this schedule?';
  confirmArea.appendChild(confirmText);

  var confirmBtn = document.createElement('button');
  confirmBtn.type = 'button';
  confirmBtn.className = 'btn btn--primary btn--sm schedule-confirm-delete';
  confirmBtn.textContent = 'Delete';
  confirmArea.appendChild(confirmBtn);

  var cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn btn--ghost btn--sm schedule-cancel-delete';
  cancelBtn.textContent = 'Cancel';
  confirmArea.appendChild(cancelBtn);

  // Show confirmation on delete click
  deleteBtn.addEventListener('click', function() {
    deleteBtn.style.display = 'none';
    confirmArea.style.display = '';
    // Focus Cancel -- safer action gets focus
    cancelBtn.focus();
  });

  // Cancel restores the delete button
  cancelBtn.addEventListener('click', function() {
    confirmArea.style.display = 'none';
    deleteBtn.style.display = '';
    deleteBtn.focus();
  });

  // Confirm deletes via API
  confirmBtn.addEventListener('click', function() {
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Deleting...';
    cancelBtn.disabled = true;

    var scheduleId = schedule.id || '';
    apiFetch('/v1/schedules/' + encodeURIComponent(scheduleId), {
      method: 'DELETE',
    }).then(function(res) {
      if (!res) return; // 401 handled by apiFetch

      if (res.ok || res.status === 204) {
        // Remove from _schedules array
        for (var k = 0; k < _schedules.length; k++) {
          if (_schedules[k].id === scheduleId) {
            _schedules.splice(k, 1);
            break;
          }
        }
        // Remove row from DOM
        row.remove();

        // Update count
        updateScheduleCount();

        // Show empty state if no schedules remain
        if (_schedules.length === 0) {
          var currentListEl = document.getElementById('schedule-list');
          if (currentListEl) {
            var empty = document.createElement('p');
            empty.id = 'schedule-list-empty';
            empty.className = 'capture-empty';
            empty.textContent = 'No scheduled captures yet.';
            currentListEl.appendChild(empty);
          }
        }

        focusBack(listEl.parentNode);
        schedulesAnnounce('Schedule deleted.');
        return;
      }

      // Error response
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Delete';
      cancelBtn.disabled = false;
      focusBack(confirmBtn);
      schedulesAnnounce('Could not delete schedule (HTTP ' + res.status + '). Try again.');
    }).catch(function() {
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Delete';
      cancelBtn.disabled = false;
      focusBack(confirmBtn);
      schedulesAnnounce('Connection failed deleting schedule. Check your network.');
    });
  });

  actionsCell.appendChild(deleteBtn);
  actionsCell.appendChild(confirmArea);
  row.appendChild(actionsCell);
  row.appendChild(editForm);

  return row;
}

// ---------------------------------------------------------------------------
// updateScheduleCount -- "N of M schedules", if the operator has set a limit
// ---------------------------------------------------------------------------

function updateScheduleCount() {
  var limitEl = document.getElementById('schedule-limit');
  if (!limitEl) return;
  limitEl.textContent = schedules_limitText(_schedules.length, _scheduleLimit);
}

// ---------------------------------------------------------------------------
// populateScheduleList -- render rows into the list element
// ---------------------------------------------------------------------------

function populateScheduleList(listEl, schedules) {
  // Remove empty state if present
  var existingEmpty = document.getElementById('schedule-list-empty');
  if (existingEmpty) existingEmpty.remove();

  if (!schedules || schedules.length === 0) {
    var emptyEl = document.createElement('p');
    emptyEl.id = 'schedule-list-empty';
    emptyEl.className = 'capture-empty';
    emptyEl.textContent = 'No scheduled captures yet.';
    listEl.appendChild(emptyEl);
    return;
  }

  for (var i = 0; i < schedules.length; i++) {
    listEl.appendChild(buildScheduleRow(schedules[i], listEl));
  }
}

// Opens the form of the schedule that the address names (?edit=sch_...)
function schedules_openLinked(listEl) {
  var m = /[?&]edit=(sch_[a-f0-9]{32})(&|$)/.exec(location.hash);
  var row = m && listEl.querySelector('[data-schedule-id="' + m[1] + '"]');
  if (row) row._openChanges();
}

// ---------------------------------------------------------------------------
// mountSchedules() -- wire events and fetch data
// ---------------------------------------------------------------------------

function mountSchedules() {
  var form = document.getElementById('schedule-create-form');
  if (!form) return;

  var listEl = form._listEl;
  qualified_loadAccount();
  changes_load();

  // Fetch existing schedules
  apiFetch('/v1/schedules').then(function(res) {
    if (!res) return; // 401 handled

    if (!res.ok) {
      schedulesAnnounce('Could not load schedules.');
      return;
    }

    return res.json().then(function(body) {
      _schedules = (body && body.data) ? body.data : (Array.isArray(body) ? body : []);
      _scheduleLimit = (body && body.limit) || null;

      populateScheduleList(listEl, _schedules);
      updateScheduleCount();
      schedules_openLinked(listEl);
    });
  }).catch(function() {
    schedulesAnnounce('Connection failed loading schedules. Check your network.');
    var errEl = document.createElement('p');
    errEl.className = 'capture-load-error';
    errEl.textContent = 'Could not load schedules. Check your connection.';
    listEl.appendChild(errEl);
  });

  // The custom field belongs to the last option of the frequency list
  form._freqSelect.addEventListener('change', function() {
    var isCustom = form._freqSelect.value === '__custom__';
    form._customCronWrap.style.display = isCustom ? '' : 'none';
    form._customCronInput.required = isCustom;
  });
  form.addEventListener('input', form._cost.changed);
  form._cost.load();
  form._caseField.load();

  // Wire form submission
  form.addEventListener('submit', function(e) {
    e.preventDefault();
    handleCreateSchedule(form);
  });
}

// ---------------------------------------------------------------------------
// handleCreateSchedule -- submit create schedule form
// ---------------------------------------------------------------------------

function handleCreateSchedule(form) {
  var urlInput = form._urlInput;
  var customCronInput = form._customCronInput;
  var nameInput = form._nameInput;
  var statusEl = form._statusEl;
  var formErrorEl = form._formErrorEl;

  // Clear previous error
  formErrorEl.style.display = 'none';
  formErrorEl.textContent = '';
  statusEl.textContent = '';

  // Validate the URLs, one per line
  var urlLines = scheduleUrlLines(urlInput.value);
  if (urlLines.length === 0) {
    formErrorEl.textContent = 'Enter the address of a page.';
    formErrorEl.style.display = '';
    urlInput.focus();
    return;
  }
  var tooLong = schedules_tooLongText(urlLines.length, form._what.isCrawl());
  if (tooLong) {
    formErrorEl.textContent = tooLong;
    formErrorEl.style.display = '';
    urlInput.focus();
    return;
  }
  for (var i = 0; i < urlLines.length; i++) {
    try {
      var parsed = new URL(urlLines[i]);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('bad protocol');
      }
    } catch (e) {
      formErrorEl.textContent = 'Enter a valid http:// or https:// URL' +
        (urlLines.length > 1 ? ' on line ' + (i + 1) + ': ' + urlLines[i] : '.');
      formErrorEl.style.display = '';
      urlInput.focus();
      return;
    }
  }

  var cron = schedules_formCron(form);
  if (!cron) {
    formErrorEl.textContent = 'Custom cron expression is required.';
    formErrorEl.style.display = '';
    customCronInput.focus();
    return;
  }

  // Validate name
  var name = nameInput.value.trim();
  if (!name) {
    formErrorEl.textContent = 'Enter a name.';
    formErrorEl.style.display = '';
    nameInput.focus();
    return;
  }

  var changes = form._changeFields.read();
  if (changes.error) {
    formErrorEl.textContent = changes.error;
    formErrorEl.style.display = '';
    form._changeFields.focus();
    return;
  }

  // Only when the operator has set a limit
  if (_scheduleLimit !== null && _schedules.length >= _scheduleLimit) {
    formErrorEl.textContent = 'Schedule limit reached (' + _scheduleLimit + '). Delete an existing schedule first.';
    formErrorEl.style.display = '';
    return;
  }

  var createBody = Object.assign(scheduleUrlFields(urlLines), { cron: cron, name: name });
  var qualified = qualified_fromValue(form._qualifiedSelect.value);
  if (qualified !== null) createBody.qualifiedTimestamp = qualified;
  if (changes.body.email !== 'off') createBody.changeNotifications = changes.body;
  if (form._what.isCrawl()) createBody.crawl = form._what.read();
  if (form._caseField.value()) createBody.caseId = form._caseField.value();

  form._cost.ready().then(function(ready) {
    if (ready) schedules_create(form, createBody);
  });
}

// Sends the create request once the cost is on the screen
function schedules_create(form, createBody) {
  var statusEl = form._statusEl;
  var formErrorEl = form._formErrorEl;
  var createBtn = form._createBtn;
  var listEl = form._listEl;

  createBtn.disabled = true;
  createBtn.textContent = 'Creating...';

  apiFetch('/v1/schedules', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(createBody),
  }).then(function(res) {
    createBtn.disabled = false;
    form._cost.paint();
    focusBack(createBtn);
    if (!res) return; // 401 handled by apiFetch

    if (res.status === 201 || res.status === 200) {
      return res.json().then(function(data) {
        var newSchedule = data || {};

        // Remove empty state
        var existingEmpty = document.getElementById('schedule-list-empty');
        if (existingEmpty) existingEmpty.remove();

        // Prepend to list and state
        _schedules.unshift(newSchedule);
        var newRow = buildScheduleRow(newSchedule, listEl);
        if (listEl.firstChild) {
          listEl.insertBefore(newRow, listEl.firstChild);
        } else {
          listEl.appendChild(newRow);
        }

        // Reset form
        form._urlInput.value = '';
        form._what.set(null);
        form._nameInput.value = '';
        form._freqSelect.value = SCHEDULE_DEFAULT_CRON;
        form._qualifiedSelect.value = 'account';
        form._changeFields.set(null);
        form._caseField.set(null);
        form._customCronWrap.style.display = 'none';
        form._customCronInput.value = '';
        form._cost.load();

        // Update count
        updateScheduleCount();

        // Announce success via status region
        statusEl.textContent = '';
        setTimeout(function() { statusEl.textContent = 'Schedule created.'; }, 50);
        schedulesAnnounce('Schedule created.');
      });
    }

    // Error response
    return res.json().then(function(data) {
      var detail;
      if (res.status === 429) {
        detail = (data && data.detail) ? data.detail : 'Schedule limit reached. Delete an existing schedule first.';
      } else if (res.status === 400) {
        detail = (data && data.detail) ? data.detail : 'Invalid schedule data. Check the URL and cron expression.';
      } else {
        detail = (data && data.detail) ? data.detail : 'Could not create schedule (HTTP ' + res.status + ').';
      }
      detail = crawls_errorText(detail);
      formErrorEl.textContent = detail.length > 200 ? detail.slice(0, 200) + '...' : detail;
      formErrorEl.style.display = '';
    }).catch(function() {
      formErrorEl.textContent = 'Could not create schedule (HTTP ' + res.status + ').';
      formErrorEl.style.display = '';
    });
  }).catch(function() {
    createBtn.disabled = false;
    form._cost.paint();
    focusBack(createBtn);
    formErrorEl.textContent = 'Connection failed. Check your network.';
    formErrorEl.style.display = '';
  });
}
`;
