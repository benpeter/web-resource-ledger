// tva
// Combined capture submission form + capture list view.
// Exports a JS string constant for inline use in the HTML shell.
import { readableUrl } from '../readable-url.js';
import { knownSite } from '../site-note.js';

export const SUBMIT_VIEW_JS = `
// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function safeUrl(urlStr) {
  try {
    var u = new URL(urlStr);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
  } catch (e) {
    if (urlStr && urlStr.indexOf('://') === -1) {
      try {
        var u2 = new URL('https://' + urlStr);
        if (u2.protocol === 'https:') return u2.href;
      } catch (e2) { /* fall through */ }
    }
  }
  return null;
}

// The rule the API uses too, from src/site-note.js
var submit_knownSite = ${knownSite.toString()};

// An address to read, from src/readable-url.js. Links keep the exact one.
var submit_readableUrl = ${readableUrl.toString()};

// What to know about the address in the URL field. '' when there is nothing.
function submit_siteNoteFor(raw) {
  var known = submit_knownSite(bulk_parseList(raw).urls[0] || '');
  return known ? known.note : '';
}

// The offer wherever WRL can't capture a page (phase 0332): the user saves it,
// and WRL signs the file. Opens Your files with the address filled in, and with
// the case the page belongs in, if there is one.
function submit_ownFileLink(url, caseId) {
  var link = document.createElement('a');
  link.className = 'btn btn--ghost btn--sm';
  link.textContent = 'Sign my own screenshot or PDF';
  link.href = '#/records?page=' + encodeURIComponent(url || '') + (caseId ? '&case=' + caseId : '');
  return link;
}

// Under the address box, next to a note about the site. Hidden without one.
function submit_ownFileOffer() {
  var el = document.createElement('p');
  el.id = 'capture-own-file';
  el.className = 'capture-own-file';
  el.hidden = true;
  return el;
}

function submit_showOwnFileOffer(el, url) {
  el.hidden = !url;
  el.textContent = '';
  if (!url) return;
  el.appendChild(document.createTextNode('You can also save the page yourself and have WRL sign the file. '));
  el.appendChild(submit_ownFileLink(url, cases_fromHash()));
}

function submit_formatDate(isoStr) {
  if (!isoStr) return '';
  try {
    return new Date(isoStr).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch (e) {
    return isoStr;
  }
}

function submit_quotaMessage(data) {
  var quota = (data && data.quota) || {};
  var resetDate = quota.resetsAt ? submit_formatDate(quota.resetsAt) : '';
  // The monthly limit of the account: the API says what it is and what helps
  if (quota.resource === 'cost') return data.detail.replace(/ Resets .*$/, resetDate ? ' It starts on ' + resetDate + '.' : '');
  var needsPayment = !!(data && typeof data.detail === 'string' && data.detail.indexOf('Add a payment method') !== -1);
  return (quota.resource === 'storage' ? 'Monthly storage limit reached.' : 'Monthly capture limit reached.') +
    (resetDate ? ' Your quota resets on ' + resetDate + '.' : '') +
    (needsPayment ? ' Add a payment method in Settings to keep capturing.' : ' View usage in Settings.');
}

function relativeTime(isoStr) {
  if (!isoStr) return '';
  var diff = Math.floor((Date.now() - new Date(isoStr).getTime()) / 1000);
  if (diff < 5)   return 'just now';
  if (diff < 60)  return diff + 's ago';
  if (diff < 3600) return Math.floor(diff / 60) + 'm ago';
  if (diff < 86400) return Math.floor(diff / 3600) + 'h ago';
  return Math.floor(diff / 86400) + 'd ago';
}

function truncate(str, max) {
  if (!str) return '';
  return str.length > max ? str.slice(0, max) + '...' : str;
}

// ---------------------------------------------------------------------------
// Module-level state
// ---------------------------------------------------------------------------

// Loaded captures and pagination
var _captures = [];
var _totalCount = 0;
var _scheduleFilter = null; // schedule id when the list shows one schedule's captures
var _hasMore = false;
var _currentOffset = 0;
var _listEl = null;    // the capture-list element
var _countEl = null;   // the count display element
var _moreBtn = null;   // "Load more" button
var _submitNoteEl = null;  // the line under the list: loading, waiting or what went wrong
var _submitFilter = null;  // what the list shows, from submit_filterFrom()
var _submitTurn = 0;       // counts up when another list is shown, so late answers are dropped
var _submitLoading = false;
var _submitLists = {};     // list id -> its rows and place, for the way back
var _submitListId = 0;     // the list on screen; the browser history has it as state.list
var _submitLastId = 0;
var _submitWanted = 0;     // the list that a "Back to captures" link leads to
var _submitHash = '';      // the address of the list on screen
var _submitSinceEl = null;  // the line about the time since the last visit
var _submitNews = {};      // time of a last visit -> how many captures are new, failed and changed since
var _submitControlsEl = null;
var _liveEl = null;    // aria-live region
var _elapsedTimers = {}; // captureId -> intervalId for "Capturing... Ns" labels
var _scheduleNudgeShown = false; // the schedule hint shows at most once per page load

// ---------------------------------------------------------------------------
// Elapsed time ticker for pending items
// ---------------------------------------------------------------------------

function startElapsedTimer(captureId, enqueuedAt, badgeEl) {
  stopElapsedTimer(captureId);
  var startedAt = enqueuedAt || Date.now();
  _elapsedTimers[captureId] = setInterval(function() {
    var secs = Math.floor((Date.now() - startedAt) / 1000);
    badgeEl.textContent = 'Capturing... ' + secs + 's';
  }, 1000);
}

function stopElapsedTimer(captureId) {
  if (_elapsedTimers[captureId]) {
    clearInterval(_elapsedTimers[captureId]);
    delete _elapsedTimers[captureId];
  }
}

function stopAllElapsedTimers() {
  var ids = Object.keys(_elapsedTimers);
  for (var i = 0; i < ids.length; i++) {
    clearInterval(_elapsedTimers[ids[i]]);
  }
  _elapsedTimers = {};
}

// ---------------------------------------------------------------------------
// Build a single capture list item element
// ---------------------------------------------------------------------------

function buildCaptureItem(capture) {
  var item = document.createElement('a');
  item.className = 'capture-item';
  item.setAttribute('href', '#/captures/' + capture.id);
  item.dataset.captureId = capture.id;

  // URL cell
  var urlCell = document.createElement('span');
  urlCell.className = 'capture-url';
  urlCell.title = capture.url || '';

  var urlSpan = document.createElement('span');
  urlSpan.dir = 'ltr';
  urlSpan.textContent = capture.url ? submit_readableUrl(capture.url) : '(unknown URL)';
  urlCell.appendChild(urlSpan);

  if (capture.scheduleId) {
    var scheduledLabel = document.createElement('span');
    scheduledLabel.className = 'capture-scheduled-label';
    scheduledLabel.textContent = 'Scheduled';
    urlCell.appendChild(scheduledLabel);
  }

  item.appendChild(urlCell);

  // Time cell
  var timeCell = document.createElement('span');
  timeCell.className = 'capture-time';
  var ts = capture.completedAt || capture.failedAt || capture.createdAt;
  if (ts) {
    timeCell.textContent = relativeTime(ts);
    timeCell.title = ts;
  } else {
    timeCell.textContent = '';
  }
  item.appendChild(timeCell);

  // Badge cell
  var badgeCell = document.createElement('span');
  badgeCell.className = 'capture-badge';

  var badge = document.createElement('span');
  if (capture.status === 'complete') {
    badge.className = 'badge badge--pass';
    badge.textContent = 'Complete';
  } else if (capture.status === 'failed') {
    badge.className = 'badge badge--fail';
    badge.textContent = 'Failed';
  } else {
    badge.className = 'badge badge--skip';
    badge.textContent = 'Pending';
  }
  badge.dataset.badge = '1';
  badgeCell.appendChild(badge);

  // Change badge: shown when changeSummary is present and status is complete
  if (capture.status === 'complete' && capture.changeSummary) {
    var cs = capture.changeSummary;
    var changed = pageChanged(cs);
    if (changed === true && cs.previousCaptureId) {
      var changeBadge = document.createElement('a');
      changeBadge.className = 'badge badge--change-link';
      changeBadge.href = '#/diff/' + cs.previousCaptureId + '/' + capture.id;
      changeBadge.textContent = 'Changed';
      changeBadge.setAttribute('aria-label', 'View changes from previous capture');
      // Prevent capture item link navigation when clicking the badge
      changeBadge.addEventListener('click', function(e) { e.stopPropagation(); });
      badgeCell.appendChild(changeBadge);
    } else if (changed === false) {
      var unchangedBadge = document.createElement('span');
      unchangedBadge.className = 'badge badge--unchanged';
      unchangedBadge.textContent = 'Unchanged';
      badgeCell.appendChild(unchangedBadge);
    }
  }

  item.appendChild(badgeCell);

  submit_addWarnings(badgeCell, capture.warnings);

  var failReason = submit_failReason(capture);
  if (failReason) item.appendChild(submit_failReasonEl(failReason));
  if (capture.snippet) item.appendChild(submit_snippetEl(capture.snippet));

  return item;
}

// The words of a page around what a search found
function submit_snippetEl(snippet) {
  var el = document.createElement('span');
  el.className = 'capture-snippet';
  el.appendChild(document.createTextNode(snippet.before));
  var mark = document.createElement('mark');
  mark.textContent = snippet.match;
  el.appendChild(mark);
  el.appendChild(document.createTextNode(snippet.after));
  return el;
}

// Why a capture failed, for the capture list. null when it did not fail.
// Did the page change since the previous capture? The text level when the
// change summary has one (since phase 0221), else the overall flag.
function pageChanged(cs) {
  if (!cs) return null;
  return cs.text ? cs.text.changed : cs.changed;
}

// What is wrong with a complete capture, as badges next to Complete. The API
// sends the words (src/capture-warnings.js), and none for other captures.
function submit_addWarnings(parent, warnings) {
  (warnings || []).forEach(function(warning) {
    var badge = document.createElement('span');
    badge.className = 'badge badge--warn';
    badge.title = warning.text;
    badge.textContent = warning.label;
    parent.appendChild(badge);
  });
}

function submit_failReason(capture) {
  if (!capture || capture.status !== 'failed') return null;
  return capture.error || 'No reason was recorded.';
}

function submit_failReasonEl(text) {
  var el = document.createElement('span');
  el.className = 'capture-fail-reason';
  el.textContent = text;
  // The row opens the page of the capture, which has the ways on (phase 0332)
  el.appendChild(document.createTextNode(' '));
  var more = document.createElement('span');
  more.className = 'capture-fail-more';
  more.textContent = 'See what you can do';
  el.appendChild(more);
  return el;
}

// ---------------------------------------------------------------------------
// Update an existing item row in-place after polling resolves
// ---------------------------------------------------------------------------

function updateCaptureItem(captureId, statusData) {
  stopElapsedTimer(captureId);

  var item = _listEl && _listEl.querySelector('[data-capture-id="' + captureId + '"]');
  if (!item) return;

  var badge = item.querySelector('[data-badge]');
  if (!badge) return;

  var timeCell = item.querySelector('.capture-time');

  // For the way back to this list
  var capture = _captures.filter(function(c) { return c.id === captureId; })[0];
  if (capture && (statusData.status === 'complete' || statusData.status === 'failed')) {
    capture.status = statusData.status;
    capture.httpStatus = statusData.httpStatus;
    capture.warnings = statusData.warnings;
    capture.error = statusData.error;
    capture[statusData.status === 'complete' ? 'completedAt' : 'failedAt'] = new Date().toISOString();
  }

  if (statusData.status === 'complete') {
    badge.className = 'badge badge--pass';
    badge.textContent = 'Complete';
    if (timeCell) {
      timeCell.textContent = relativeTime(new Date().toISOString());
      timeCell.title = new Date().toISOString();
    }
    submit_addWarnings(badge.parentNode, statusData.warnings);
    announce(['Capture complete.'].concat((statusData.warnings || []).map(function(w) { return w.text; })).join(' '));
    submit_maybeShowScheduleNudge(captureId);
  } else if (statusData.status === 'failed') {
    badge.className = 'badge badge--fail';
    badge.textContent = 'Failed';
    if (timeCell) {
      timeCell.textContent = relativeTime(new Date().toISOString());
      timeCell.title = new Date().toISOString();
    }
    var reason = submit_failReason({ status: 'failed', error: statusData.error });
    if (!item.querySelector('.capture-fail-reason')) item.appendChild(submit_failReasonEl(reason));
    announce('Capture failed: ' + reason);
  } else if (statusData.status === 'timeout') {
    badge.className = 'badge badge--skip';
    badge.textContent = 'Pending';
    announce('Capture is taking longer than expected. ID: ' + captureId);
    var msg = document.createElement('span');
    msg.className = 'capture-timeout-note';
    msg.textContent = 'Taking longer than expected. Capture ID: ' + captureId;
    item.appendChild(msg);
  } else if (statusData.status === 'poll_error') {
    badge.className = 'badge badge--skip';
    badge.textContent = 'Pending';
  }
}

// ---------------------------------------------------------------------------
// aria-live announcements
// ---------------------------------------------------------------------------

function announce(message) {
  if (!_liveEl) return;
  // Clear then set so screen readers re-announce identical strings
  _liveEl.textContent = '';
  setTimeout(function() { _liveEl.textContent = message; }, 50);
}

// ---------------------------------------------------------------------------
// Update the count line
// ---------------------------------------------------------------------------

function updateCount() {
  many_updateBar();
  if (!_countEl) return;
  var shown = _captures.length;
  if (_totalCount > 0) {
    _countEl.textContent = 'Showing ' + shown + ' of ' + _totalCount + ' capture' + (_totalCount !== 1 ? 's' : '') +
      (submit_hasTime(_submitFilter.from) ? ' since ' + submit_timeText(_submitFilter.from) : '');
    _countEl.style.display = '';
  } else {
    _countEl.textContent = '';
    _countEl.style.display = 'none';
  }
}

// ---------------------------------------------------------------------------
// Prepend a pending item (optimistic UI) and start polling
// ---------------------------------------------------------------------------

function prependPendingItem(captureId, url) {
  var fakeCapture = { id: captureId, url: url, status: 'pending', createdAt: new Date().toISOString() };
  _captures.unshift(fakeCapture);
  _totalCount++;

  var item = buildCaptureItem(fakeCapture);
  var badge = item.querySelector('[data-badge]');

  if (_listEl) {
    // Remove empty state guidance if present
    var guidance = _listEl.querySelector('.capture-empty');
    if (guidance) guidance.remove();

    _listEl.insertBefore(many_row(item, fakeCapture), _listEl.firstChild);
  }

  updateCount();

  // Start elapsed timer on the badge
  if (badge) {
    badge.textContent = 'Capturing... 0s';
    startElapsedTimer(captureId, Date.now(), badge);
  }

  // Poll for resolution
  startPolling(captureId, function(statusData) {
    updateCaptureItem(captureId, statusData);
  });
}

// ---------------------------------------------------------------------------
// Append page of captures
// ---------------------------------------------------------------------------

function appendCaptures(items) {
  if (!_listEl) return;
  for (var i = 0; i < items.length; i++) {
    var item = buildCaptureItem(items[i]);
    _listEl.appendChild(many_row(item, items[i]));

    // Start polling for any pending items in the loaded list
    if (items[i].status === 'pending') {
      var badge = item.querySelector('[data-badge]');
      if (badge) {
        badge.textContent = 'Capturing... 0s';
        startElapsedTimer(items[i].id, Date.now(), badge);
      }
      (function(cid) {
        startPolling(cid, function(statusData) {
          updateCaptureItem(cid, statusData);
        });
      }(items[i].id));
    }
  }
}

// ---------------------------------------------------------------------------
// Load the initial page of captures
// ---------------------------------------------------------------------------

// The schedule id in a captures URL query ('?schedule=sch_...'), or null.
// Banner text above a captures list filtered to one schedule.
function capturesFilterText(schedule) {
  if (!schedule) return 'Showing captures from one schedule.';
  if (schedule.name) return 'Showing captures from the schedule \u201c' + schedule.name + '\u201d.';
  return 'Showing captures from the schedule for ' + schedule.url + '.';
}

// Empty-list text; the list of one schedule is empty because it hasn't run yet.
function capturesEmptyText(ofSchedule) {
  if (ofSchedule) return 'This schedule has not made any captures yet. Its first one runs at the next scheduled time.';
  return 'Capture a page to get a screenshot, its HTML and a WACZ web archive, signed and timestamped, with a public link anyone can use to check them.';
}

// What the empty captures list shows: its text and, for an account without
// captures, an example URL to fill in and the guides for capturing from code.
// why: 'filter' when nothing matches the filter, 'schedule' for the list of one
// schedule, '' for the whole account.
function submit_emptyState(why) {
  if (why === 'filter') return { text: 'No captures match.', example: null, links: [{ href: submit_filterHash({}, location.hash), text: 'Show all captures' }] };
  if (why === 'schedule') return { text: capturesEmptyText(true), example: null, links: [] };
  return {
    text: capturesEmptyText(false),
    example: { url: 'https://en.wikipedia.org/wiki/Link_rot', label: 'Try it with Wikipedia\u2019s \u201cLink rot\u201d article' },
    links: [
      { href: 'https://docs.webresourceledger.com/', text: 'API quick start' },
      { href: 'https://docs.webresourceledger.com/mcp/', text: 'MCP setup for AI assistants' },
    ],
  };
}

// Renders submit_emptyState into the list. The example button only fills the
// URL box; the capture starts when the user submits it.
function submit_renderEmptyState(listEl, why) {
  var state = submit_emptyState(why);
  var box = document.createElement('div');
  box.className = 'capture-empty';
  var text = document.createElement('p');
  text.textContent = state.text;
  box.appendChild(text);
  if (state.example) {
    var exampleRow = document.createElement('p');
    var exampleBtn = document.createElement('button');
    exampleBtn.type = 'button';
    exampleBtn.className = 'btn btn--ghost btn--sm';
    exampleBtn.textContent = state.example.label;
    exampleBtn.addEventListener('click', function() {
      var input = document.getElementById('capture-url-input');
      if (!input) return;
      input.value = state.example.url;
      input.focus();
    });
    exampleRow.appendChild(exampleBtn);
    box.appendChild(exampleRow);
  }
  if (state.links.length) {
    var linksRow = document.createElement('p');
    if (why !== 'filter') linksRow.appendChild(document.createTextNode('From code: '));
    state.links.forEach(function(link, i) {
      if (i) linksRow.appendChild(document.createTextNode(' \u00b7 '));
      var a = document.createElement('a');
      a.href = link.href;
      a.textContent = link.text;
      linksRow.appendChild(a);
    });
    box.appendChild(linksRow);
  }
  listEl.appendChild(box);
}

// The schedule nudge in the captures list: signed-in users whose account has
// no schedules yet (scheduleCount is null until the schedules have loaded).
function submit_showScheduleNudge(authMethod, scheduleCount) {
  return authMethod === 'session' && scheduleCount === 0;
}

// After a capture made here completes, suggest a schedule for its URL when the
// account has none. Inserted above the table, where the schedule filter goes.
function submit_maybeShowScheduleNudge(captureId) {
  if (_scheduleNudgeShown || _authMethod !== 'session' || !_listEl) return;
  if (document.querySelector('.schedule-nudge')) return; // the prompt for cases is there
  var capture = _captures.filter(function(c) { return c.id === captureId; })[0];
  var href = capture ? scheduleNudgeHref(capture.url) : null;
  if (!href) return;
  _scheduleNudgeShown = true;
  var listEl = _listEl;
  apiFetch('/v1/schedules').then(function(res) {
    return res && res.ok ? res.json() : null;
  }).then(function(body) {
    var count = body && Array.isArray(body.data) ? body.data.length : null;
    if (!submit_showScheduleNudge(_authMethod, count) || listEl !== _listEl || document.querySelector('.schedule-nudge')) return;
    var nudge = document.createElement('p');
    nudge.className = 'schedule-nudge';
    nudge.setAttribute('role', 'status');
    nudge.appendChild(document.createTextNode('To hear about it when ' + truncate(capture.url, 60) + ' changes, '));
    var link = document.createElement('a');
    link.href = href;
    link.textContent = 'watch this page';
    nudge.appendChild(link);
    nudge.appendChild(document.createTextNode('. '));
    var dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'btn btn--ghost btn--sm schedule-nudge-dismiss';
    dismiss.textContent = 'Not now';
    dismiss.addEventListener('click', function() { nudge.remove(); });
    nudge.appendChild(dismiss);
    var section = listEl.parentNode;
    section.insertBefore(nudge, section.querySelector('.capture-header-row') || listEl);
  }).catch(function() {
    _scheduleNudgeShown = false; // schedules didn't load: try again after the next capture
  });
}

function capturesScheduleFilter(query) {
  var m = /[?&]schedule=(sch_[a-f0-9]{32})(?:&|$)/.exec(query || '');
  return m ? m[1] : null;
}

// ---------------------------------------------------------------------------
// What the list shows (phase 0317). It is in the address of the page:
// #/captures?show=failed&find=example.com&from=2026-11-01&to=2026-11-30
// The line about the last visit puts its time into from (phase 0318).
// ---------------------------------------------------------------------------

var SUBMIT_ROWS = 100;       // rows per request, the most the API gives
var SUBMIT_MAX_WAIT = 60;    // seconds to wait for the rate limit without asking
var SUBMIT_TYPING_MS = 400;
var SUBMIT_BREAK_MS = 4 * 3600000; // a visit after a longer break than this is a new one
var SUBMIT_SHOWS = [['', 'All', ''], ['captured', 'Captured', '&status=complete'], ['failed', 'Failed', '&status=failed'], ['changed', 'Changed', '&changed=true']];

function submit_params(hash) {
  var at = (hash || '').indexOf('?');
  return new URLSearchParams(at < 0 ? '' : hash.slice(at + 1));
}

function submit_filterFrom(hash) {
  var params = submit_params(hash);
  function day(name) {
    var value = params.get(name) || '';
    return /^\\d{4}-\\d{2}-\\d{2}$/.test(value) && !isNaN(Date.parse(value)) ? value : '';
  }
  var show = params.get('show') || '';
  var from = params.get('from') || '';
  return {
    show: SUBMIT_SHOWS.some(function(s) { return s[0] === show; }) ? show : '',
    find: (params.get('find') || '').trim(),
    from: /^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$/.test(from) && !isNaN(Date.parse(from)) ? from : day('from'),
    to: day('to'),
  };
}

function submit_hasTime(from) {
  return from.length > 10;
}

function submit_isFiltered(filter) {
  return Boolean(filter.show || filter.find || filter.from || filter.to);
}

// The address of the page for a filter. A schedule and a case in it stay.
function submit_filterHash(filter, hash) {
  var old = submit_params(hash);
  var params = new URLSearchParams();
  ['schedule', 'case'].forEach(function(name) { if (old.get(name)) params.set(name, old.get(name)); });
  ['show', 'find', 'from', 'to'].forEach(function(name) { if (filter[name]) params.set(name, filter[name]); });
  var query = params.toString();
  return '#/captures' + (query ? '?' + query : '');
}

// The same for GET /v1/captures. Days are in UTC, and the last one counts too.
function submit_filterQuery(filter) {
  return SUBMIT_SHOWS.filter(function(s) { return s[0] === filter.show; })[0][2] +
    (filter.find ? '&q=' + encodeURIComponent(filter.find) : '') +
    (filter.from ? '&created_after=' + (submit_hasTime(filter.from) ? filter.from : filter.from + 'T00:00:00.000Z') : '') +
    (filter.to ? '&created_before=' + new Date(Date.parse(filter.to) + 86400000).toISOString() : '');
}

// Extra query for the captures API: the schedule in the address and the filter.
function capturesFilterQuery() {
  return (_scheduleFilter ? '&schedule_id=' + encodeURIComponent(_scheduleFilter) : '') + submit_filterQuery(_submitFilter);
}

// Shows other captures without building the page again, so the focus stays.
// A search that goes on typing stays one step in the browser history.
function submit_setFilter(filter) {
  var old = _submitFilter;
  var step = filter.show !== old.show || ['find', 'from', 'to'].some(function(name) { return !filter[name] !== !old[name]; });
  var hash = submit_filterHash(filter, location.hash);
  if (step) {
    submit_keepList();
    _submitListId = ++_submitLastId;
    window.history.pushState({ list: _submitListId }, '', hash);
  } else {
    window.history.replaceState({ list: _submitListId }, '', hash);
  }
  _submitFilter = filter;
  submit_loadList();
}

// ---------------------------------------------------------------------------
// What is new since the last visit (phase 0318). The browser keeps the time.
// ---------------------------------------------------------------------------

// Notes that the captures are on screen now. Returns when they were before the
// last long break, or '' when that is not known.
function submit_lastVisit() {
  if (_authMethod !== 'session' || !_wrlUser) return '';
  var key = 'wrl-last-visit:' + _wrlUser.tenantId;
  try {
    var visit = JSON.parse(localStorage.getItem(key)) || {};
    if (Date.now() - Date.parse(visit.seen) > SUBMIT_BREAK_MS) visit.since = visit.seen;
    visit.seen = new Date().toISOString();
    localStorage.setItem(key, JSON.stringify(visit));
    return visit.since || '';
  } catch (e) {
    return ''; // the browser does not let the page keep anything
  }
}

// In UTC, as the days of the filter are
function submit_timeText(iso) {
  var time = new Date(iso);
  var options = { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' };
  if (time.getUTCFullYear() !== new Date().getUTCFullYear()) options.year = 'numeric';
  return time.toLocaleString(undefined, options) + ' UTC';
}

function submit_countSince(since, query) {
  return apiFetch('/v1/captures?limit=1' + query + '&created_after=' + since, { own429: true }).then(function(res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }).then(function(body) { return body.pagination.total; });
}

function submit_showNews(cameBack) {
  var since = submit_lastVisit();
  if (!since || _scheduleFilter) return;
  var el = _submitSinceEl;
  if (_submitNews[since]) submit_renderNews(el, since, _submitNews[since]);
  if (_submitNews[since] && cameBack) return;
  submit_countSince(since, '').then(function(total) {
    return total === 0 ? [0, 0, 0] : Promise.all([total, submit_countSince(since, '&status=failed'), submit_countSince(since, '&changed=true')]);
  }).then(function(counts) {
    _submitNews[since] = counts;
    submit_renderNews(el, since, counts);
  }).catch(function() { /* the list says what is wrong, and the line is tried again with the next list */ });
}

function submit_renderNews(el, since, counts) {
  if (counts[0] === 0) return;
  el.textContent = 'Since ' + submit_timeText(since) + ': ';
  [['', counts[0] === 1 ? ' new capture' : ' new captures'], ['failed', ' failed'], ['changed', ' changed']].forEach(function(entry, i) {
    if (counts[i] === 0) return;
    if (i > 0) el.appendChild(document.createTextNode(', '));
    var filter = { show: entry[0], find: '', from: since, to: '' };
    var link = document.createElement('a');
    link.href = submit_filterHash(filter, '');
    link.textContent = counts[i] + entry[1];
    link.addEventListener('click', function(e) {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return; // it opens elsewhere
      e.preventDefault();
      submit_setFilter(filter);
      _submitControlsEl.fill();
    });
    el.appendChild(link);
  });
  el.appendChild(document.createTextNode('.'));
  el.hidden = false;
}

// ---------------------------------------------------------------------------
// The way back to the list: its rows and its place are kept while the page is open
// ---------------------------------------------------------------------------

// Called before another view or another filter replaces the list.
function submit_keepList() {
  if (!_listEl || !_listEl.isConnected || _captures.length === 0) return;
  _submitLists[_submitListId] = {
    hash: submit_filterHash(_submitFilter, _submitHash),
    captures: _captures, total: _totalCount, offset: _currentOffset, hasMore: _hasMore,
    y: window.scrollY,
    opened: (/cap_[a-f0-9]{32}$/.exec(location.hash) || [''])[0],
  };
}

// For the "Back to captures" links
function submit_backHash() {
  var kept = _submitLists[_submitListId];
  return kept ? kept.hash : '#/captures';
}

function submit_wantList(e) {
  if (!e.ctrlKey && !e.metaKey && !e.shiftKey) _submitWanted = _submitListId; // else it opens elsewhere
}

// Shows the rows from before, when the browser went back to them. The browser
// keeps the number of a list even when the page was loaded again in between,
// so the address has to be the same too.
function submit_restoreList(id) {
  var kept = _submitLists[id];
  if (!kept || kept.hash !== submit_filterHash(_submitFilter, location.hash)) return false;
  _submitListId = id;
  _captures = kept.captures;
  _totalCount = kept.total;
  _currentOffset = kept.offset;
  _hasMore = kept.hasMore;
  appendCaptures(_captures);
  updateCount();
  updateMoreBtn();
  window.scrollTo(0, kept.y);
  var opened = kept.opened && _listEl.querySelector('[data-capture-id="' + kept.opened + '"]');
  if (opened) opened.focus({ preventScroll: true });
  return true;
}

// ---------------------------------------------------------------------------
// Loading rows
// ---------------------------------------------------------------------------

function submit_loadList() {
  stopAllPolling();
  stopAllElapsedTimers();
  _submitTurn++;
  _submitLoading = false;
  _captures = [];
  _totalCount = 0;
  _currentOffset = 0;
  _hasMore = false;
  _listEl.textContent = '';
  updateCount();
  updateMoreBtn();
  if (_submitFilter.from && _submitFilter.to && _submitFilter.from.slice(0, 10) > _submitFilter.to) {
    _submitNoteEl.textContent = 'The first day is after the last day.';
    return;
  }
  submit_loadRows();
}

// One request for the next rows. When the rate limit is used up and the wait is
// short, it waits and asks again. Resolves with null when another list is shown.
function submit_fetchRows(turn) {
  return apiFetch('/v1/captures?limit=' + SUBMIT_ROWS + '&offset=' + _currentOffset + capturesFilterQuery(), { own429: true }).then(function(res) {
    if (turn !== _submitTurn) return null;
    if (res.ok) return res.json();
    if (res.status !== 429) throw new Error('Could not load the captures. Check your connection and try again.');
    var seconds = parseInt(res.headers.get('Retry-After'), 10);
    if (!(seconds > 0 && seconds <= SUBMIT_MAX_WAIT)) throw new Error('Too many requests. Try again later.');
    _submitNoteEl.textContent = 'That was a lot of requests in one minute. This goes on by itself in less than a minute.';
    return submit_wait(seconds, turn).then(function() { return turn === _submitTurn ? submit_fetchRows(turn) : null; });
  });
}

function submit_wait(seconds, turn) {
  return new Promise(function(resolve) {
    (function tick(left) {
      if (left === 0 || turn !== _submitTurn) { resolve(); return; }
      _moreBtn.textContent = 'Waiting ' + left + ' s...';
      _moreBtn.style.display = '';
      setTimeout(function() { tick(left - 1); }, 1000);
    }(seconds));
  });
}

function submit_loadRows() {
  if (_submitLoading) return;
  _submitLoading = true;
  var turn = _submitTurn;
  var first = _currentOffset === 0;
  // Not disabled: a disabled button would lose the focus
  _moreBtn.setAttribute('aria-disabled', 'true');
  _moreBtn.textContent = 'Loading...';
  _submitNoteEl.textContent = first ? 'Loading captures...' : '';

  submit_fetchRows(turn).then(function(body) {
    if (!body || turn !== _submitTurn) return;
    var items = body.data || [];
    // A capture made since the last request moves the rows, so one can come twice
    var have = {};
    _captures.forEach(function(c) { have[c.id] = true; });
    var fresh = items.filter(function(c) { return !have[c.id]; });
    _totalCount = (body.pagination && body.pagination.total) || items.length;
    _hasMore = (body.pagination && body.pagination.hasMore) || false;
    _currentOffset += items.length;
    _captures = _captures.concat(fresh);
    appendCaptures(fresh);
    submit_doneLoading('Load more', '');
    updateCount();
    if (first) {
      var filtered = submit_isFiltered(_submitFilter);
      if (_captures.length === 0) submit_renderEmptyState(_listEl, filtered ? 'filter' : _scheduleFilter ? 'schedule' : '');
      _submitControlsEl.hidden = _captures.length === 0 && !filtered && !_scheduleFilter;
      cases_maybePrompt();
    }
    if (!first || submit_isFiltered(_submitFilter)) announce(_countEl.textContent || 'No captures match.');
  }).catch(function(err) {
    if (turn !== _submitTurn) return;
    _hasMore = true;
    submit_doneLoading(first ? 'Try again' : 'Load more', /^(Could|Too)/.test(err.message)
      ? err.message : 'Could not load the captures. Check your connection and try again.');
  });
}

function submit_doneLoading(buttonText, note) {
  _submitLoading = false;
  _moreBtn.removeAttribute('aria-disabled');
  _moreBtn.textContent = buttonText;
  _submitNoteEl.textContent = note;
  updateMoreBtn();
}

function updateMoreBtn() {
  if (!_moreBtn) return;
  _moreBtn.style.display = _hasMore ? '' : 'none';
}

// The search box, the buttons and the dates above the list, as on the page of a crawl.
function submit_controls() {
  var box = document.createElement('div');
  box.className = 'captures-controls';
  var controls = document.createElement('div');
  controls.className = 'sites-controls';

  function field(type, id, text, className) {
    var label = document.createElement('label');
    label.htmlFor = id;
    label.textContent = text;
    var input = document.createElement('input');
    input.type = type;
    input.id = id;
    input.className = className;
    input.addEventListener('input', changed);
    return { label: label, input: input };
  }
  var timer = null;
  function apply(show) {
    clearTimeout(timer);
    if (!box.isConnected) return;
    var filter = { show: show === undefined ? _submitFilter.show : show, find: find.input.value.trim(), from: from.input.value, to: to.input.value };
    if (filter.from === _submitFilter.from.slice(0, 10)) filter.from = _submitFilter.from; // the field has no time
    if (submit_filterHash(filter, '') === submit_filterHash(_submitFilter, '')) return;
    submit_setFilter(filter);
    press();
  }
  // Shows the filter of the page, when something else than a field changed it
  box.fill = function() {
    clearTimeout(timer);
    find.input.value = _submitFilter.find;
    from.input.value = _submitFilter.from.slice(0, 10);
    to.input.value = _submitFilter.to;
    press();
  };
  function changed() {
    clearTimeout(timer);
    timer = setTimeout(function() { apply(); }, SUBMIT_TYPING_MS);
  }

  var find = field('search', 'captures-find', 'Find by word or address', 'input sites-search');
  find.label.className = 'sr-only';
  find.input.placeholder = 'Find by word or address';
  find.input.maxLength = 2048;
  find.input.autocomplete = 'off';
  controls.appendChild(find.label);
  controls.appendChild(find.input);

  var filters = document.createElement('div');
  filters.className = 'sites-filters';
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', 'Captures to show');
  var buttons = SUBMIT_SHOWS.map(function(entry) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn--ghost btn--sm sites-filter';
    button.textContent = entry[1];
    button.addEventListener('click', function() { apply(entry[0]); });
    filters.appendChild(button);
    return button;
  });
  function press() {
    buttons.forEach(function(button, i) { button.setAttribute('aria-pressed', String(SUBMIT_SHOWS[i][0] === _submitFilter.show)); });
  }
  controls.appendChild(filters);

  var dates = document.createElement('div');
  dates.className = 'captures-dates';
  dates.setAttribute('role', 'group');
  dates.setAttribute('aria-label', 'Days, in UTC');
  var from = field('date', 'captures-from', 'From', 'input');
  var to = field('date', 'captures-to', 'To', 'input');
  box.fill();
  [from, to].forEach(function(day) {
    dates.appendChild(day.label);
    dates.appendChild(day.input);
  });
  controls.appendChild(dates);
  box.appendChild(controls);

  var bySite = document.createElement('p');
  bySite.className = 'captures-filter';
  bySite.appendChild(document.createTextNode('To see your captures by website, open '));
  var sitesLink = document.createElement('a');
  sitesLink.href = '#/sites';
  sitesLink.textContent = 'Sites';
  bySite.appendChild(sitesLink);
  bySite.appendChild(document.createTextNode('.'));
  box.appendChild(bySite);
  return box;
}

// ---------------------------------------------------------------------------
// Form submission handler
// ---------------------------------------------------------------------------

// The POST /v1/captures body; the qualified timestamp choice and the case only when one was chosen.
function submit_captureBody(url, qualified, caseId) {
  var body = qualified === null ? { url: url } : { url: url, qualifiedTimestamp: qualified };
  if (caseId) body.caseId = caseId;
  return body;
}

function handleSubmit(urlInput, submitBtn, formErrorEl, qualified, caseId) {
  var raw = urlInput.value.trim();

  // Clear previous error
  formErrorEl.style.display = 'none';
  urlInput.classList.remove('input--error');

  // Validate URL. A row pasted from a spreadsheet counts as its address.
  var parsed = bulk_parseList(raw);
  var safe = parsed.urls[0];
  if (!safe) {
    formErrorEl.textContent = parsed.spaced.length
      ? 'There is a space in this address. Take it out, or write %20 if it belongs there.'
      : 'Enter a valid URL (e.g. example.com or https://example.com).';
    formErrorEl.style.display = '';
    urlInput.classList.add('input--error');
    urlInput.focus();
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Capturing...';

  apiFetch('/v1/captures', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(submit_captureBody(safe, qualified, caseId)),
  }).then(function(res) {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Capture';

    if (res.status === 201 || res.status === 202) {
      return res.json().then(function(data) {
        var captureId = data && data.id;
        if (!captureId) return;

        // Clear input; keep focus for rapid multi-submission
        urlInput.value = '';
        urlInput.dispatchEvent(new Event('input'));
        urlInput.focus();
        formErrorEl.style.display = 'none';

        prependPendingItem(captureId, safe);
        announce('Capture submitted.');
      });
    }

    // Error response: show detail from Problem Details JSON
    return res.json().then(function(data) {
      var detail;
      // 429 with limitType: 'quota' means a monthly capture or storage limit was reached
      if (res.status === 429 && data && data.limitType === 'quota') {
        detail = submit_quotaMessage(data);
      } else if (data && data.limitType === 'case_captures') {
        detail = cases_fullText(caseId);
      } else {
        detail = (data && data.detail) ? truncate(data.detail, 200) : 'Request failed (HTTP ' + res.status + ').';
      }
      formErrorEl.textContent = detail;
      formErrorEl.style.display = '';
      urlInput.focus();
    }).catch(function() {
      formErrorEl.textContent = 'Request failed (HTTP ' + res.status + ').';
      formErrorEl.style.display = '';
      urlInput.focus();
    });
  }).catch(function() {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Capture';
    formErrorEl.textContent = 'Connection failed.';
    formErrorEl.style.display = '';
    urlInput.focus();
  });
}


// ---------------------------------------------------------------------------
// Bulk capture (phase 0130): a pasted URL list or a sitemap, submitted in
// batches paced by the per-minute rate limit the API reports.
// ---------------------------------------------------------------------------

var BULK_MAX_URLS = 200;
var BULK_MAX_BATCH = 20;
var BULK_DEFAULT_PER_MINUTE = 10;

// The rows of a pasted list, as { address, note }. Excel and Google Sheets put
// a tab between the cells of a row, and quotes around a cell with a line break.
// The first cell that is an address is taken, the others are the note.
function bulk_rows(text) {
  var plain = String(text || '').replace(/\\t"((?:[^"]|"")*)"(?=\\t|\\r?\\n|$)/g, function(_, cell) {
    return '\\t' + cell.replace(/""/g, '"').replace(/\\s+/g, ' ');
  });
  return plain.split(/\\r?\\n/).map(function(line) {
    var cells = line.split('\\t').map(function(cell) { return cell.trim(); }).filter(Boolean);
    function first(re) { return cells.filter(function(cell) { return re.test(cell) && safeUrl(cell); })[0]; }
    var address = cells.length < 2 ? cells[0]
      : first(/^https?:\\/\\/\\S+$/i) || first(/^[^\\s\\/:@]+\\.[\\p{L}][\\p{L}\\d-]+([:\\/?#]\\S*)?$/u) || first(/^https?:\\/\\//i);
    if (!address) return { address: cells.join(' | '), note: '' };
    cells.splice(cells.indexOf(address), 1);
    return { address: address, note: cells.join('\\n') };
  }).filter(function(row) { return row.address; });
}

// The address of each row, for the forms of crawls and schedules too
function bulk_lines(text) {
  return bulk_rows(text).map(function(row) { return row.address; });
}

// The addresses of a list with their notes. Addresses with a space in them are
// set apart, because the space can also be the start of a remark.
function bulk_parseList(text, keepSpaces) {
  var urls = [];
  var invalid = [];
  var spaced = [];
  var notes = {};
  var seen = {};
  var capped = false;
  bulk_rows(text).forEach(function(row) {
    var safe = safeUrl(row.address);
    if (!safe) { invalid.push(row.address); return; }
    if (!keepSpaces && /\\s/.test(row.address)) { spaced.push(row.address); return; }
    if (!seen[safe]) {
      if (urls.length >= BULK_MAX_URLS) { capped = true; return; }
      seen[safe] = true;
      urls.push(safe);
    }
    if (row.note && notes[safe] !== row.note && !(notes[safe] || '').endsWith('\\n' + row.note)) {
      notes[safe] = (notes[safe] ? notes[safe] + '\\n' : '') + row.note;
    }
  });
  return { urls: urls, invalid: invalid, spaced: spaced, notes: notes, capped: capped };
}

// The list with the address that shows what the user means in the place of each
// one that doesn't. Everything else in it stays as it is.
function bulk_withInstead(text) {
  return text.replace(/[^\\t\\r\\n]+/g, function(cell) {
    var known = submit_knownSite(safeUrl(cell.trim()) || '');
    return known && known.instead ? known.instead : cell;
  });
}

// 'a, b, c and 4 more'
function bulk_some(texts) {
  return texts.slice(0, 5).join(', ') + (texts.length > 5 ? ' and ' + (texts.length - 5) + ' more' : '');
}

// What to know about a list before it is sent: where the other cells go, and
// which addresses a site is known to refuse or to hide. '' and no button when
// there is nothing. useInstead() is called by the button.
function bulk_showCheck(box, parsed, caseId, useInstead) {
  var parts = [];
  if (Object.keys(parsed.notes).length) {
    parts.push([caseId ? 'The other cells of a row go into the note of its capture.'
      : 'Only the addresses are used. To keep the other cells as notes, capture the list into a case.']);
  }
  var groups = {};
  var others = 0;
  parsed.urls.forEach(function(url) {
    var known = submit_knownSite(url);
    if (!known) return;
    if (!groups[known.about]) {
      groups[known.about] = [];
      parts.push([known.about, groups[known.about]]);
    }
    if (known.instead) others += 1;
    groups[known.about].push(known.instead ? url + ' (' + known.hint + ' ' + known.instead + ')' : url);
  });
  // The box is read out when it changes, so it changes only with its content
  var key = JSON.stringify(parts);
  if (box.dataset.shown === key) return;
  box.dataset.shown = key;
  box.textContent = '';
  parts.forEach(function(part) {
    box.appendChild(cases_el('p', 'bulk-capture__hint', part[0]));
    if (!part[1]) return;
    var ul = cases_el('ul', 'bulk-capture__known');
    part[1].slice(0, 5).forEach(function(line) { ul.appendChild(cases_el('li', '', line)); });
    if (part[1].length > 5) ul.appendChild(cases_el('li', '', 'and ' + (part[1].length - 5) + ' more'));
    box.appendChild(ul);
  });
  if (others) {
    box.appendChild(cases_button(others === 1 ? 'Use the other address' : 'Use the other ' + others + ' addresses', 'btn--ghost btn--sm', useInstead));
  }
}

// Asks about the addresses with a space in them. answer(true) when the space is
// part of the address.
function bulk_askSpaces(box, spaced, answer) {
  var one = spaced.length === 1;
  box.textContent = '';
  var question = cases_el('div', 'settings-confirm');
  question.setAttribute('role', 'group');
  question.setAttribute('aria-label', 'Addresses with a space');
  question.appendChild(cases_el('span', 'settings-confirm-text', (one ? 'This address has a space in it: ' : 'These addresses have a space in them: ') +
    bulk_some(spaced) + '. ' + (one ? 'Is the space part of the address?' : 'Are the spaces part of the addresses?')));
  function reply(text, keep) {
    var button = cases_button(text, 'btn--ghost btn--sm', function() { box.textContent = ''; answer(keep); });
    question.appendChild(button);
    return button;
  }
  reply(one ? 'Yes, capture it' : 'Yes, capture them', true);
  var no = reply(one ? 'No, leave it out' : 'No, leave them out', false);
  box.appendChild(question);
  no.focus();
}

// How many URLs to send next and how long to wait first, from the rate-limit
// headers of the previous batch response.
function bulk_nextStep(headers) {
  var limit = parseInt(headers.get('X-RateLimit-Limit'), 10);
  var remaining = parseInt(headers.get('X-RateLimit-Remaining'), 10);
  var reset = parseInt(headers.get('X-RateLimit-Reset'), 10);
  var perMinute = limit > 0 ? limit : BULK_DEFAULT_PER_MINUTE;
  var full = Math.min(perMinute, BULK_MAX_BATCH);
  if (isNaN(remaining)) return { chunk: full, waitSeconds: 0 };
  if (remaining <= 0) return { chunk: full, waitSeconds: reset > 0 ? reset : 60 };
  return { chunk: Math.min(remaining, BULK_MAX_BATCH), waitSeconds: 0 };
}

function bulk_batchBody(urls, qualified, caseId) {
  var body = { urls: urls.map(function(u) { return { url: u }; }) };
  if (qualified !== null) body.qualifiedTimestamp = qualified;
  if (caseId) body.caseId = caseId;
  return body;
}

// Writes the notes of captures that were just accepted, one after the other.
// items: [captureId, url, note] each. failed gets a line for each one not saved.
function bulk_saveNotes(caseId, items, failed) {
  return items.reduce(function(before, item) {
    return before.then(function() {
      return cases_send('PATCH', '/v1/cases/' + caseId + '/captures/' + item[0], { note: item[2] });
    }).then(function(result) {
      if (!result.ok) failed.push(item[1] + ': The capture runs, but its note was not saved. ' + cases_detailOf(result, 'Add it on the page of the case.'));
    });
  }, Promise.resolve());
}

// notes: the note of each address, for a list that goes into a case
function bulk_run(urls, notes, qualified, caseId, ui) {
  var index = 0;
  var accepted = 0;
  var failed = [];
  var unsaved = [];
  var stopped = false;
  var timer = null;
  var step = { chunk: Math.min(BULK_DEFAULT_PER_MINUTE, BULK_MAX_BATCH), waitSeconds: 0 };

  function done(message) {
    if (timer) { clearInterval(timer); timer = null; }
    ui.finish(message, failed.concat(unsaved));
  }

  function wait(seconds, then) {
    var left = seconds;
    ui.status('Submitted ' + accepted + ' of ' + urls.length + '. Waiting ' + left + ' s for the rate limit...');
    timer = setInterval(function() {
      if (stopped) { clearInterval(timer); timer = null; return done('Stopped. ' + accepted + ' of ' + urls.length + ' submitted.'); }
      left -= 1;
      if (left <= 0) { clearInterval(timer); timer = null; then(); return; }
      ui.status('Submitted ' + accepted + ' of ' + urls.length + '. Waiting ' + left + ' s for the rate limit...');
    }, 1000);
  }

  function next() {
    if (stopped) return done('Stopped. ' + accepted + ' of ' + urls.length + ' submitted.');
    if (index >= urls.length) {
      return done('Done: ' + accepted + ' of ' + urls.length + ' submitted' + (failed.length ? ', ' + failed.length + ' refused.' : '.'));
    }
    if (step.waitSeconds > 0) {
      var w = step.waitSeconds;
      step.waitSeconds = 0;
      return wait(w, next);
    }
    var part = urls.slice(index, index + step.chunk);
    ui.status('Submitting ' + (index + 1) + '-' + (index + part.length) + ' of ' + urls.length + '...');
    apiFetch('/v1/captures/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bulk_batchBody(part, qualified, caseId)),
    }).then(function(res) {
      return res.json().catch(function() { return null; }).then(function(data) {
        if (res.status === 429 && data && data.limitType === 'quota') {
          return done(submit_quotaMessage(data) + ' ' + accepted + ' of ' + urls.length + ' submitted.');
        }
        if (res.status === 429) {
          var retry = parseInt(res.headers.get('Retry-After'), 10) || 60;
          return wait(retry, next);
        }
        if (res.status !== 207 && res.status !== 202 && res.status !== 200) {
          var detail = (data && data.detail) ? truncate(data.detail, 200) : 'HTTP ' + res.status;
          return done('Stopped: ' + detail + '. ' + accepted + ' of ' + urls.length + ' submitted.');
        }
        var quotaHit = null;
        var noted = [];
        ((data && data.items) || []).forEach(function(item, i) {
          if (item.status === 202 && item.id) {
            prependPendingItem(item.id, item.url || part[i]);
            accepted += 1;
            if (caseId && notes[part[i]]) noted.push([item.id, part[i], notes[part[i]]]);
          } else {
            if (item.status === 429 && item.limitType === 'quota') quotaHit = item;
            failed.push((item.url || part[i]) + ': ' + (item.detail ? truncate(item.detail, 160) : 'HTTP ' + item.status));
          }
        });
        index += part.length;
        step = bulk_nextStep(res.headers);
        return bulk_saveNotes(caseId, noted, unsaved).then(function() {
          if (quotaHit) return done(submit_quotaMessage(quotaHit) + ' ' + accepted + ' of ' + urls.length + ' submitted.');
          next();
        });
      });
    }).catch(function() {
      done('Connection failed. ' + accepted + ' of ' + urls.length + ' submitted.');
    });
  }

  ui.stop = function() { stopped = true; };
  next();
}

// ---------------------------------------------------------------------------
// renderCaptures() -- builds DOM for the combined view
// ---------------------------------------------------------------------------

function renderCaptures() {
  stopAllPolling();
  stopAllElapsedTimers();

  // Reset module state
  _captures = [];
  _totalCount = 0;
  _hasMore = false;
  _currentOffset = 0;
  _listEl = null;
  _countEl = null;
  _moreBtn = null;
  _submitTurn++;
  _submitLoading = false;
  _submitHash = location.hash;
  _submitFilter = submit_filterFrom(location.hash);
  var hashQuery = (location.hash || '').split('?')[1];
  _scheduleFilter = capturesScheduleFilter(hashQuery ? '?' + hashQuery : '');

  var view = document.getElementById('view');
  // Safe: clearing the static view container; no user or API data involved
  view.innerHTML = '';

  document.title = 'Captures - Web Resource Ledger';

  // aria-live region for status announcements (sr-only, not visible)
  var liveEl = document.createElement('div');
  liveEl.setAttribute('aria-live', 'polite');
  liveEl.setAttribute('aria-atomic', 'true');
  liveEl.className = 'sr-only';
  liveEl.id = 'captures-live';
  view.appendChild(liveEl);
  _liveEl = liveEl;

  // Page heading
  var h1 = document.createElement('h1');
  h1.className = 'captures-heading';
  h1.tabIndex = -1;
  h1.textContent = 'Captures';
  view.appendChild(h1);

  // --- Submit form section ---
  var formSection = document.createElement('section');
  formSection.className = 'captures-form-section';
  formSection.setAttribute('aria-label', 'Submit a new capture');

  var form = document.createElement('form');
  form.id = 'capture-form';
  form.noValidate = true;

  var inputRow = document.createElement('div');
  inputRow.className = 'capture-form-row';

  var urlInput = document.createElement('input');
  urlInput.type = 'url';
  urlInput.className = 'input';
  urlInput.placeholder = 'https://example.com';
  urlInput.setAttribute('aria-label', 'URL to capture');
  urlInput.autocomplete = 'url';
  urlInput.id = 'capture-url-input';
  inputRow.appendChild(urlInput);

  var submitBtn = document.createElement('button');
  submitBtn.type = 'submit';
  submitBtn.className = 'btn btn--primary';
  submitBtn.textContent = 'Capture';
  inputRow.appendChild(submitBtn);

  form.appendChild(inputRow);

  // Known before the capture runs, so said before it (phase 0306)
  var siteNoteEl = document.createElement('p');
  siteNoteEl.id = 'capture-site-note';
  siteNoteEl.className = 'capture-site-note';
  siteNoteEl.setAttribute('role', 'status');
  form.appendChild(siteNoteEl);
  urlInput.setAttribute('aria-describedby', siteNoteEl.id);
  var ownFileEl = submit_ownFileOffer();
  form.appendChild(ownFileEl);
  var siteUseBtn = cases_button('Use this address', 'btn--ghost btn--sm', function() {
    urlInput.value = bulk_withInstead(urlInput.value);
    showSiteNote();
    urlInput.focus();
  });
  siteUseBtn.style.display = 'none';
  form.appendChild(siteUseBtn);
  function showSiteNote() {
    var note = submit_siteNoteFor(urlInput.value);
    if (siteNoteEl.textContent !== note) siteNoteEl.textContent = note;
    submit_showOwnFileOffer(ownFileEl, note ? bulk_parseList(urlInput.value).urls[0] : null);
    siteUseBtn.style.display = note && bulk_withInstead(urlInput.value) !== urlInput.value ? '' : 'none';
  }
  urlInput.addEventListener('input', showSiteNote);

  var qualifiedSelect = qualified_select('capture-qualified', null);
  form.appendChild(qualified_row(qualifiedSelect));

  var formErrorEl = document.createElement('div');
  formErrorEl.className = 'alert alert--error capture-form-error';
  formErrorEl.setAttribute('role', 'alert');
  formErrorEl.setAttribute('aria-live', 'polite');
  formErrorEl.style.display = 'none';
  form.appendChild(formErrorEl);

  formSection.appendChild(form);

  // --- Bulk capture: a pasted list or a sitemap ---
  var bulk = document.createElement('details');
  bulk.className = 'bulk-capture';
  var bulkSummary = document.createElement('summary');
  bulkSummary.textContent = 'Capture a list of URLs or a sitemap';
  bulk.appendChild(bulkSummary);

  var crawlHint = document.createElement('p');
  crawlHint.className = 'bulk-capture__hint';
  crawlHint.appendChild(document.createTextNode("For a whole website, or if you don't want to keep this page open, "));
  var crawlLink = document.createElement('a');
  crawlLink.href = '#/crawls';
  crawlLink.textContent = 'start a crawl';
  crawlHint.appendChild(crawlLink);
  crawlHint.appendChild(document.createTextNode('.'));
  bulk.appendChild(crawlHint);

  var bulkLabel = document.createElement('label');
  bulkLabel.htmlFor = 'bulk-urls';
  bulkLabel.className = 'bulk-capture__label';
  bulkLabel.textContent = 'URLs, one per line (up to 200)';
  bulk.appendChild(bulkLabel);

  var bulkText = document.createElement('textarea');
  bulkText.id = 'bulk-urls';
  bulkText.className = 'input bulk-capture__list';
  bulkText.rows = 8;
  bulkText.placeholder = 'https://example.com/\\nhttps://example.com/about';
  bulk.appendChild(bulkText);

  var bulkCheck = cases_el('div', 'bulk-capture__check');
  bulkCheck.id = 'bulk-check';
  bulkCheck.setAttribute('role', 'status');
  bulk.appendChild(bulkCheck);

  var sitemapRow = document.createElement('div');
  sitemapRow.className = 'capture-form-row bulk-capture__sitemap';
  var sitemapInput = document.createElement('input');
  sitemapInput.type = 'url';
  sitemapInput.className = 'input';
  sitemapInput.placeholder = 'https://example.com/sitemap.xml';
  sitemapInput.setAttribute('aria-label', 'Sitemap URL');
  sitemapRow.appendChild(sitemapInput);
  var sitemapBtn = document.createElement('button');
  sitemapBtn.type = 'button';
  sitemapBtn.className = 'btn btn--ghost';
  sitemapBtn.textContent = 'Load sitemap';
  sitemapRow.appendChild(sitemapBtn);
  bulk.appendChild(sitemapRow);

  var bulkQualified = qualified_select('bulk-qualified', null);
  bulk.appendChild(qualified_row(bulkQualified));

  var bulkHint = document.createElement('p');
  bulkHint.className = 'bulk-capture__hint';
  bulkHint.textContent = 'URLs are submitted at your rate limit (10 captures a minute unless raised), so keep this page open until they are all submitted. Each accepted URL counts against your monthly captures.';
  bulk.appendChild(bulkHint);

  // Sites PR 35: a site owner importing their own sitemap here gets one-off
  // captures; Sites keeps the record current.
  var sitesHint = document.createElement('p');
  sitesHint.className = 'bulk-capture__hint';
  sitesHint.appendChild(document.createTextNode('Recording your own site? '));
  var sitesLink = document.createElement('a');
  sitesLink.href = '#/sites';
  sitesLink.textContent = 'Add it under Sites';
  sitesHint.appendChild(sitesLink);
  sitesHint.appendChild(document.createTextNode(' and WRL keeps the record current with a daily check or a capture on each publish.'));
  bulk.appendChild(sitesHint);

  var bulkActions = document.createElement('div');
  bulkActions.className = 'bulk-capture__actions';
  var bulkStart = document.createElement('button');
  bulkStart.type = 'button';
  bulkStart.className = 'btn btn--primary';
  bulkStart.textContent = 'Capture all';
  bulkActions.appendChild(bulkStart);
  var bulkStop = document.createElement('button');
  bulkStop.type = 'button';
  bulkStop.className = 'btn btn--ghost';
  bulkStop.textContent = 'Stop';
  bulkStop.style.display = 'none';
  bulkActions.appendChild(bulkStop);
  // A long list takes minutes here with the page open. A crawl captures it in the background.
  var bulkCrawl = document.createElement('button');
  bulkCrawl.type = 'button';
  bulkCrawl.className = 'btn btn--ghost';
  bulkCrawl.textContent = 'Run this list as a crawl';
  bulkCrawl.hidden = true;
  bulkCrawl.addEventListener('click', function() {
    crawls_openForm({ urls: bulk_lines(bulkText.value), scope: 'list', qualifiedTimestamp: qualified_fromValue(bulkQualified.value) });
  });
  bulkActions.appendChild(bulkCrawl);
  bulk.appendChild(bulkActions);
  var bulkAsk = cases_el('div');
  bulk.appendChild(bulkAsk);

  function bulkChanged() {
    bulkCrawl.hidden = bulk_lines(bulkText.value).length <= BULK_MAX_BATCH;
    bulkAsk.textContent = '';
    bulk_showCheck(bulkCheck, bulk_parseList(bulkText.value), cases_chosen('bulk-case'), function() {
      bulkText.value = bulk_withInstead(bulkText.value);
      bulkChanged();
      bulkText.focus();
    });
  }
  bulkText.addEventListener('input', bulkChanged);
  bulk.addEventListener('change', bulkChanged); // the case, too

  var bulkStatus = document.createElement('p');
  bulkStatus.className = 'bulk-capture__status';
  bulkStatus.setAttribute('role', 'status');
  bulkStatus.setAttribute('aria-live', 'polite');
  bulk.appendChild(bulkStatus);

  var bulkErrors = document.createElement('ul');
  bulkErrors.className = 'bulk-capture__errors';
  bulk.appendChild(bulkErrors);

  function bulkShowErrors(lines) {
    // Safe: textContent only
    bulkErrors.innerHTML = '';
    lines.slice(0, 50).forEach(function(line) {
      var li = document.createElement('li');
      li.textContent = line;
      bulkErrors.appendChild(li);
    });
    if (lines.length > 50) {
      var more = document.createElement('li');
      more.textContent = '... and ' + (lines.length - 50) + ' more';
      bulkErrors.appendChild(more);
    }
  }

  sitemapBtn.addEventListener('click', function() {
    var sitemapUrl = safeUrl(sitemapInput.value.trim());
    if (!sitemapUrl) { bulkStatus.textContent = 'Enter the sitemap URL, for example https://example.com/sitemap.xml.'; return; }
    sitemapBtn.disabled = true;
    bulkStatus.textContent = 'Reading the sitemap...';
    apiFetch('/v1/sitemap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: sitemapUrl }),
    }).then(function(res) {
      return res.json().catch(function() { return null; }).then(function(data) {
        sitemapBtn.disabled = false;
        if (!res.ok || !data || !Array.isArray(data.urls)) {
          bulkStatus.textContent = (data && data.detail) ? truncate(data.detail, 200) : 'Could not read the sitemap (HTTP ' + res.status + ').';
          return;
        }
        bulkText.value = data.urls.join('\\n');
        bulkChanged();
        bulkStatus.textContent = data.truncated
          ? 'Loaded the first ' + data.urls.length + ' of ' + data.total + ' URLs. Remove the ones you do not need, then capture.'
          : 'Loaded ' + data.urls.length + ' URLs. Remove the ones you do not need, then capture.';
      });
    }).catch(function() {
      sitemapBtn.disabled = false;
      bulkStatus.textContent = 'Connection failed.';
    });
  });

  var bulkUi = null;
  bulkStart.addEventListener('click', function() {
    var parsed = bulk_parseList(bulkText.value);
    if (!parsed.spaced.length) { bulkBegin(parsed); return; }
    bulkStatus.textContent = '';
    bulk_askSpaces(bulkAsk, parsed.spaced, function(keep) {
      bulkStart.focus();
      bulkBegin(bulk_parseList(bulkText.value, keep));
    });
  });
  function bulkBegin(parsed) {
    var leftOut = parsed.invalid.map(function(line) { return 'Not a URL: ' + line; })
      .concat(parsed.spaced.map(function(line) { return 'Left out, has a space in it: ' + line; }));
    bulkShowErrors(leftOut);
    if (parsed.urls.length === 0) { bulkStatus.textContent = 'Paste at least one URL, or load a sitemap.'; return; }
    bulkStart.disabled = true;
    sitemapBtn.disabled = true;
    bulkStop.style.display = '';
    bulkStop.focus();
    bulkUi = {
      status: function(text) { bulkStatus.textContent = text; },
      finish: function(text, failed) {
        bulkStatus.textContent = text + (parsed.capped ? ' Only the first 200 URLs were used.' : '');
        bulkShowErrors(leftOut.concat(failed));
        bulkStart.disabled = false;
        sitemapBtn.disabled = false;
        if (document.activeElement === bulkStop) bulkStart.focus({ preventScroll: true });
        bulkStop.style.display = 'none';
        announce(text);
      },
    };
    bulk_run(parsed.urls, parsed.notes, qualified_fromValue(bulkQualified.value), cases_chosen('bulk-case'), bulkUi);
  }
  bulkStop.addEventListener('click', function() {
    if (bulkUi && bulkUi.stop) bulkUi.stop();
    bulkStatus.textContent = 'Stopping after the current batch...';
  });

  formSection.appendChild(bulk);
  view.appendChild(auth_canCapture() ? formSection : auth_lookOnly());

  // --- List section ---
  var listSection = document.createElement('section');
  listSection.className = 'captures-list-section';
  listSection.setAttribute('aria-label', 'Captures list');

  // Column header row (hidden on mobile via CSS)
  var headerRow = document.createElement('div');
  headerRow.className = 'capture-header-row';
  headerRow.setAttribute('aria-hidden', 'true');

  var hUrl = document.createElement('span');
  hUrl.className = 'capture-url';
  hUrl.textContent = 'URL';
  headerRow.appendChild(hUrl);

  var hTime = document.createElement('span');
  hTime.className = 'capture-time';
  hTime.textContent = 'Time';
  headerRow.appendChild(hTime);

  var hBadge = document.createElement('span');
  hBadge.className = 'capture-badge';
  hBadge.textContent = 'Status';
  headerRow.appendChild(hBadge);

  // Filter banner above the table when showing one schedule's captures
  if (_scheduleFilter) {
    var filterBar = document.createElement('p');
    filterBar.className = 'captures-filter';
    var filterText = document.createElement('span');
    filterText.textContent = capturesFilterText(null) + ' ';
    filterBar.appendChild(filterText);
    var clearLink = document.createElement('a');
    clearLink.href = '#/captures';
    clearLink.textContent = 'Show all captures';
    filterBar.appendChild(clearLink);
    listSection.appendChild(filterBar);
    apiFetch('/v1/schedules/' + encodeURIComponent(_scheduleFilter)).then(function(res) {
      return res && res.ok ? res.json() : null;
    }).then(function(sched) {
      if (sched) filterText.textContent = capturesFilterText(sched) + ' ';
    }).catch(function() {});
  }

  _submitSinceEl = document.createElement('p');
  _submitSinceEl.className = 'captures-since';
  _submitSinceEl.hidden = true;
  listSection.appendChild(_submitSinceEl);

  _submitControlsEl = submit_controls();
  listSection.appendChild(_submitControlsEl);
  listSection.appendChild(many_bar());
  listSection.appendChild(headerRow);

  // Count line
  var countEl = document.createElement('p');
  countEl.className = 'captures-count';
  listSection.appendChild(countEl);
  _countEl = countEl;

  // List container
  var listEl = document.createElement('div');
  listEl.className = 'capture-list';
  listEl.setAttribute('role', 'list');
  listSection.appendChild(listEl);
  _listEl = listEl;

  // What the list is doing or what went wrong, next to the button
  var noteEl = document.createElement('p');
  noteEl.className = 'captures-note';
  noteEl.setAttribute('role', 'status');
  listSection.appendChild(noteEl);
  _submitNoteEl = noteEl;

  // "Load more" button
  var moreBtn = document.createElement('button');
  moreBtn.type = 'button';
  moreBtn.className = 'btn btn--ghost captures-more-btn';
  moreBtn.textContent = 'Load more';
  moreBtn.style.display = 'none';
  listSection.appendChild(moreBtn);
  _moreBtn = moreBtn;

  view.appendChild(listSection);

  // Stash refs on form element so mountCaptures can retrieve them
  form._urlInput = urlInput;
  form._submitBtn = submitBtn;
  form._formErrorEl = formErrorEl;
  form._qualifiedSelect = qualifiedSelect;

  h1.focus();
}

// ---------------------------------------------------------------------------
// mountCaptures() -- wire events and start initial data load
// ---------------------------------------------------------------------------

function mountCaptures() {
  if (!document.getElementById('captures-live')) return;
  var form = document.getElementById('capture-form');
  if (form) {
    form.addEventListener('submit', function(e) {
      e.preventDefault();
      handleSubmit(form._urlInput, form._submitBtn, form._formErrorEl, qualified_fromValue(form._qualifiedSelect.value), cases_chosen('capture-case'));
    });
    qualified_loadAccount();
    cases_mountChoices();
  }

  if (_moreBtn) {
    _moreBtn.addEventListener('click', submit_loadRows);
  }

  var state = window.history.state;
  var id = _submitWanted || (state && state.list) || 0;
  _submitWanted = 0;
  var restored = submit_restoreList(id);
  if (!restored) {
    _submitListId = ++_submitLastId;
    submit_loadList();
  }
  window.history.replaceState({ list: _submitListId }, '');
  submit_showNews(restored);
}
`;
