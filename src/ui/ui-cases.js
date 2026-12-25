// tva
// Cases (phase 0300): the list, New case, the page of a case, the choice of a
// case in the capture forms, the row on a capture's page and the prompt above
// the captures. Exports a JS string constant for inline use in the HTML shell.
// Every name starts with cases_, _cases or CASES_.

import { FILE_TITLES, suppliedNotice } from '../case-files.js';

export const CASES_JS = `
var CASES_ID_RE = /^case_[a-f0-9]{32}$/;
var CASES_MAX = 200;
var CASES_MAX_CAPTURES = 500;
var CASES_MAX_NAME = 120;
var CASES_MAX_TEXT = 2000;
var CASES_NOTE_WARN = 1800;
var CASES_POLL_MS = 5000;
// A capture that WRL lost stays pending for a day. Stop asking after 5 minutes without a change.
var CASES_POLL_TRIES = 60;
var CASES_PROMPT_CAPTURES = 5;
var CASES_DAY_MS = 86400000;
var CASES_FILE_TITLES = ${JSON.stringify(FILE_TITLES)};
// The words of the shared page and the report too, from src/case-files.js
var cases_suppliedNotice = ${suppliedNotice.toString()};

var _casesLiveEl = null;
var _casesChoices = null;       // the account's cases, once loaded for the capture forms
var _casesPromptDone = false;   // the prompt shows at most once per page load

// ---------------------------------------------------------------------------
// Small parts
// ---------------------------------------------------------------------------

function cases_el(tag, className, text) {
  var el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function cases_link(href, text, className) {
  var a = cases_el('a', className, text);
  a.href = href;
  return a;
}

function cases_button(text, className, onClick) {
  var b = cases_el('button', 'btn ' + className, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function cases_hash(id) {
  return '#/cases/' + id;
}

function cases_captureHash(id) {
  return '#/captures?case=' + id;
}

function cases_length(text) {
  return Array.from(text).length;
}

function cases_announce(message) {
  if (!_casesLiveEl) return;
  _casesLiveEl.textContent = '';
  setTimeout(function() { if (_casesLiveEl) _casesLiveEl.textContent = message; }, 50);
}

function cases_view(title) {
  document.title = title + ' - Web Resource Ledger';
  var view = document.getElementById('view');
  view.textContent = '';
  _casesLiveEl = cases_el('div', 'sr-only');
  _casesLiveEl.setAttribute('role', 'status');
  _casesLiveEl.setAttribute('aria-live', 'polite');
  view.appendChild(_casesLiveEl);
  return view;
}

function cases_heading(text) {
  var h1 = cases_el('h1', 'captures-heading cases-wrap', text);
  h1.tabIndex = -1;
  return h1;
}

// Sends a request. Resolves with { ok, status, data } and never rejects.
function cases_send(method, path, body) {
  var options = { method: method };
  if (body !== undefined) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  return apiFetch(path, options).then(function(res) {
    if (res.status === 204) return { ok: true, status: 204, data: null };
    return res.json().catch(function() { return null; }).then(function(data) {
      return { ok: res.ok && data !== null, status: res.status, data: data };
    });
  }).catch(function() {
    return { ok: false, status: 0, data: null };
  });
}

function cases_detailOf(result, fallback) {
  return result.data && result.data.detail ? result.data.detail : fallback;
}

// '34 captures: 31 complete, 3 failed.' on the page of a case
function cases_countLine(counts, captures) {
  var flagged = (captures || []).filter(function(item) { return item.warnings && item.warnings.length; }).length;
  if (!counts.captures) return 'No captures yet.' + cases_fileCount(counts);
  var parts = [[counts.complete, 'complete'], [counts.pending, 'still running'], [counts.failed, 'failed'], [counts.quarantined, 'withheld']];
  return sites_plural(counts.captures, 'capture') + ': ' + parts.filter(function(p) { return p[0] > 0; })
    .map(function(p) { return p[0] + ' ' + p[1]; }).join(', ') + '.' +
    (flagged ? ' ' + sites_plural(flagged, 'capture') + (flagged === 1 ? ' has' : ' have') + ' a warning.' : '') + cases_fileCount(counts);
}

// ' 2 records of your own files.', '' without any
function cases_fileCount(counts) {
  return counts.fileRecords ? ' ' + sites_plural(counts.fileRecords, 'record') + ' of your own files.' : '';
}

// '34 captures, 3 failed.' in the list
function cases_rowLine(counts) {
  if (!counts.captures) return 'No captures yet.' + cases_fileCount(counts);
  return sites_plural(counts.captures, 'capture') + (counts.failed ? ', ' + counts.failed + ' failed' : '') + '.' + cases_fileCount(counts);
}

// Name and description, for New case and Edit. error() shows a text under the
// fields, values() gives what to send or null after it showed what is wrong.
function cases_fields(form, record) {
  function field(id, label, control, hint) {
    var row = cases_el('div', 'sites-field');
    var labelEl = cases_el('label', '', label);
    labelEl.htmlFor = id;
    row.appendChild(labelEl);
    control.id = id;
    control.className = 'input';
    row.appendChild(control);
    if (hint) {
      var hintEl = cases_el('p', 'sites-hint', hint);
      hintEl.id = id + '-hint';
      control.setAttribute('aria-describedby', hintEl.id);
      row.appendChild(hintEl);
    }
    form.appendChild(row);
    return control;
  }
  var name = document.createElement('input');
  name.type = 'text';
  name.autocomplete = 'off';
  field('case-name', 'Name', name, record ? '' : 'For example: Northwind Ltd, website and job ads');
  var description = document.createElement('textarea');
  description.rows = 4;
  field('case-description', 'Description (optional)', description, 'Only you see it, unless you put it in a report or show it on a shared page.');
  if (record) {
    name.value = record.name;
    description.value = record.description;
  }
  var errorEl = cases_el('p', 'cases-error');
  errorEl.setAttribute('role', 'alert');

  function fail(control, text) {
    errorEl.textContent = text;
    control.focus();
    return null;
  }
  return {
    name: name,
    errorEl: errorEl,
    values: function() {
      errorEl.textContent = '';
      var text = name.value.trim();
      if (!text) return fail(name, 'Enter a name.');
      if (cases_length(text) > CASES_MAX_NAME) return fail(name, 'The name can have up to ' + CASES_MAX_NAME + ' characters.');
      if (cases_length(description.value) > CASES_MAX_TEXT) return fail(description, 'The description can have up to 2,000 characters.');
      return { name: text, description: description.value };
    },
  };
}

// ---------------------------------------------------------------------------
// #/cases
// ---------------------------------------------------------------------------

function renderCases() {
  var view = cases_view('Cases');
  var h1 = cases_heading('Cases');
  view.appendChild(h1);
  view.appendChild(cases_el('p', 'sites-intro', 'A case keeps the captures about one subject together, with your notes, one report and one link to share.'));
  var list = cases_el('div');
  list.id = 'cases-list';
  view.appendChild(list);
  h1.focus();
}

function mountCases() {
  var list = document.getElementById('cases-list');
  list.textContent = '';
  list.appendChild(cases_el('p', 'sites-empty', 'Loading cases...'));
  cases_send('GET', '/v1/cases').then(function(result) {
    list.textContent = '';
    if (!result.ok) {
      list.appendChild(cases_el('p', 'sites-empty', 'Could not load your cases. Check your connection.'));
      list.appendChild(cases_button('Try again', 'btn--ghost', mountCases));
      cases_announce('Could not load your cases.');
      return;
    }
    var records = result.data.data;
    if (records.length === 0) {
      list.appendChild(cases_el('h2', 'sites-group-heading', 'You have no cases yet'));
      list.appendChild(cases_el('p', 'sites-intro', 'Make a case for one subject, such as a company, a dispute or a website that is going offline. You can add captures you already made.'));
    }
    list.appendChild(cases_link('#/cases/new', 'New case', 'btn btn--primary'));
    if (records.length === 0) return;
    var ul = cases_el('ul', 'sites-rows cases-list');
    records.forEach(function(record) {
      var li = cases_el('li', 'sites-row');
      li.appendChild(cases_link(cases_hash(record.id), record.name, 'sites-host'));
      if (record.share) li.appendChild(cases_el('span', 'badge badge--skip', 'Shared'));
      li.appendChild(cases_el('span', 'sites-meta sites-row__second', cases_rowLine(record.counts) + ' Changed ' + sites_formatDate(record.updatedAt) + '.'));
      ul.appendChild(li);
    });
    list.appendChild(ul);
    cases_announce(sites_plural(records.length, 'case') + '.');
  });
}

// ---------------------------------------------------------------------------
// #/cases/new
// ---------------------------------------------------------------------------

function renderNewCase() {
  var view = cases_view('New case');
  view.appendChild(cases_link('#/cases', 'Back to cases', 'detail-back-link'));
  view.appendChild(cases_heading('New case'));
  var form = cases_el('form', 'cases-form');
  form.id = 'case-form';
  form.noValidate = true;
  view.appendChild(form);
}

// The label of the checkbox for the captures of the last 24 hours.
function cases_recentLabel(total) {
  return total === 1 ? 'Add my capture from the last 24 hours' : 'Add my ' + total + ' captures from the last 24 hours';
}

// captureId: the capture whose page "New case" was pressed on, or undefined
function mountNewCase(captureId) {
  var form = document.getElementById('case-form');
  var fields = cases_fields(form, null);
  // Fixed now, so the number shown and the captures added are the same.
  var since = new Date(Date.now() - CASES_DAY_MS).toISOString();
  var recent = null;
  var made = null; // the case, once created

  var recentRow = cases_el('div', 'sites-field sites-field--check');
  form.appendChild(recentRow);
  form.appendChild(fields.errorEl);
  var actions = cases_el('div', 'cases-actions');
  var save = cases_el('button', 'btn btn--primary', 'Create case');
  save.type = 'submit';
  actions.appendChild(save);
  var cancel = cases_link('#/cases', 'Cancel', 'btn btn--ghost');
  actions.appendChild(cancel);
  form.appendChild(actions);
  fields.name.focus();

  if (captureId) {
    var along = cases_el('p', 'sites-intro cases-wrap', 'The capture you came from goes into this case.');
    form.parentNode.insertBefore(along, form);
    cases_send('GET', '/v1/captures/' + captureId).then(function(result) {
      if (result.ok) along.textContent = 'The capture of ' + submit_readableUrl(result.data.url) + ' goes into this case.';
      cases_announce(along.textContent);
    });
  }
  cases_send('GET', '/v1/captures?created_after=' + encodeURIComponent(since) + '&limit=1').then(function(result) {
    var total = result.ok && result.data.pagination ? result.data.pagination.total : 0;
    if (!total || (captureId && total === 1 && result.data.data[0].id === captureId)) return;
    var tooMany = total > CASES_MAX_CAPTURES;
    recent = document.createElement('input');
    recent.type = 'checkbox';
    recent.id = 'case-recent';
    recent.disabled = tooMany;
    recentRow.appendChild(recent);
    var label = cases_el('label', '', tooMany
      ? 'You made ' + total + ' captures in the last 24 hours. A case can hold ' + CASES_MAX_CAPTURES + '.'
      : cases_recentLabel(total));
    label.htmlFor = recent.id;
    recentRow.appendChild(label);
  });

  function busy(on) {
    save.disabled = on;
    save.textContent = on ? 'Creating...' : (made ? 'Try again' : 'Create case');
  }
  // One request after the other: the capture from before, then those of the last 24 hours
  function addCaptures(wanted) {
    if (wanted.length === 0) { location.hash = cases_hash(made.id); return; }
    cases_send('POST', '/v1/cases/' + made.id + '/captures', wanted[0]).then(function(result) {
      if (result.ok && result.data.notFound.length === 0) { addCaptures(wanted.slice(1)); return; }
      busy(false);
      cancel.textContent = 'Open the case without them';
      cancel.href = cases_hash(made.id);
      fields.errorEl.textContent = result.ok ? 'The case was created. This capture is not in your account, so it can\\u2019t go into a case.'
        : 'The case was created, but the captures could not be added. Try again.';
    });
  }
  function addAll() {
    addCaptures([].concat(captureId ? [{ captureIds: [captureId] }] : [], recent && recent.checked ? [{ createdAfter: since }] : []));
  }
  form.addEventListener('submit', function(e) {
    e.preventDefault();
    if (save.disabled) return;
    if (made) { fields.errorEl.textContent = ''; busy(true); addAll(); return; }
    var body = fields.values();
    if (!body) return;
    busy(true);
    cases_send('POST', '/v1/cases', body).then(function(result) {
      if (result.ok) { made = result.data; addAll(); return; }
      busy(false);
      fields.errorEl.textContent = result.status === 409
        ? 'You have ' + CASES_MAX + ' cases, the most an account can keep. Delete one first.'
        : cases_detailOf(result, 'The case was not created. Check your connection and try again.');
    });
  });
}

// ---------------------------------------------------------------------------
// #/cases/{caseId}
// ---------------------------------------------------------------------------

function renderCase() {
  var view = cases_view('Case');
  view.appendChild(cases_link('#/cases', 'Back to cases', 'detail-back-link'));
  var box = cases_el('div');
  box.id = 'case';
  box.appendChild(cases_el('p', 'sites-empty', 'Loading the case...'));
  view.appendChild(box);
}

function mountCase(caseId) {
  var box = document.getElementById('case');
  cases_send('GET', '/v1/cases/' + caseId).then(function(result) {
    if (!box.isConnected) return;
    box.textContent = '';
    if (result.status === 404) {
      box.appendChild(cases_heading('Case not found.'));
      return;
    }
    if (!result.ok) {
      box.appendChild(cases_el('p', 'sites-empty', 'Could not load this case. Check your connection.'));
      box.appendChild(cases_button('Try again', 'btn--ghost', function() { mountCase(caseId); }));
      return;
    }
    var page = cases_buildPage(box, result.data);
    page.update(result.data);
    page.poll();
    page.heading.focus();
  });
}

// The panels under the buttons of a case. Each builds its content into the
// element it gets and returns the control that gets the focus.
var CASES_PANELS = [
  { label: 'Make report', build: cases_reportPanel },
  { label: 'Make exhibits', build: function(page, panel) { return exhibits_casePanel(page, panel); } }, // ui-exhibits.js
  { label: 'Download bundles', build: cases_downloadPanel },
  // ui-many.js
  { label: 'Download list', build: function(page, panel) { return many_listPanel(page, panel); } },
  { label: 'Capture all again', build: function(page, panel) { return many_againPanel(page, panel); } },
  { label: 'Watch these pages', go: function(page) { many_watch(page); } },
  { label: 'Share', build: cases_sharePanel },
  { label: 'Edit', build: cases_editPanel },
  { label: 'Delete', build: cases_deletePanel },
];

function cases_buildPage(box, first) {
  var page = { id: first.id, record: first, box: box, rows: {} };

  page.heading = cases_heading(first.name);
  box.appendChild(page.heading);
  page.description = cases_el('p', 'cases-text');
  box.appendChild(page.description);
  page.countEl = cases_el('p', 'sites-summary');
  box.appendChild(page.countEl);
  page.sourcesEl = cases_el('div');
  box.appendChild(page.sourcesEl);
  page.captureLink = cases_link(cases_captureHash(first.id), 'Capture into this case', 'btn btn--primary cases-capture');
  box.appendChild(page.captureLink);
  page.fileLink = cases_link(cases_recordsHash(first.id), 'Add your own file', 'btn btn--ghost cases-capture');
  box.appendChild(page.fileLink);

  var actions = cases_el('div', 'cases-actions');
  var panel = cases_el('div', 'cases-panel');
  panel.id = 'case-panel';
  panel.hidden = true;
  var opened = null;
  page.closePanel = function(keepFocus) {
    if (!opened) return;
    var button = opened;
    opened = null;
    page.onUpdate = null;
    panel.textContent = '';
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (!keepFocus) button.focus();
  };
  CASES_PANELS.forEach(function(entry) {
    var button = cases_button(entry.label, 'btn--ghost', function() {
      if (entry.go) { entry.go(page); return; }
      if (opened === button) { page.closePanel(); return; }
      page.closePanel(true);
      opened = button;
      button.setAttribute('aria-expanded', 'true');
      panel.hidden = false;
      var focus = entry.build(page, panel);
      if (focus) focus.focus();
    });
    if (!entry.go) {
      button.setAttribute('aria-expanded', 'false');
      button.setAttribute('aria-controls', panel.id);
    }
    actions.appendChild(button);
  });
  panel.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') page.closePanel();
  });
  box.appendChild(actions);
  box.appendChild(panel);

  page.listHeading = cases_el('h2', 'sites-group-heading', 'Captures');
  box.appendChild(page.listHeading);
  page.emptyEl = cases_el('div');
  page.emptyEl.appendChild(cases_el('h2', 'sites-group-heading', 'This case has no captures yet'));
  page.emptyEl.appendChild(cases_el('p', 'sites-intro', 'Capture a page or a list of URLs into it. To add a capture you already made, open the capture and choose this case.'));
  page.emptyEl.appendChild(cases_link(cases_captureHash(first.id), 'Capture into this case', 'btn btn--primary cases-capture'));
  page.emptyEl.appendChild(cases_link(cases_recordsHash(first.id), 'Add your own file', 'btn btn--ghost cases-capture'));
  box.appendChild(page.emptyEl);
  page.findEl = cases_findBox(page);
  box.appendChild(page.findEl);
  page.list = cases_el('ul', 'sites-rows');
  box.appendChild(page.list);

  // Shows a fresh answer. Rows that are there stay the same elements, so an
  // open note editor and the focus survive. An open panel can follow with
  // page.onUpdate.
  page.update = function(record) {
    page.record = record;
    document.title = record.name + ' - Web Resource Ledger';
    page.heading.textContent = record.name;
    page.description.textContent = record.description;
    page.description.hidden = !record.description;
    page.countEl.textContent = cases_countLine(record.counts, record.captures);
    many_sources(page.sourcesEl, record);
    var repeats = many_repeats(record.captures);
    var items = cases_items(record);
    var empty = items.length === 0;
    page.countEl.hidden = empty;
    page.captureLink.hidden = page.fileLink.hidden = empty;
    page.listHeading.textContent = record.counts.fileRecords ? 'Captures and your files' : 'Captures';
    page.listHeading.hidden = empty;
    page.emptyEl.hidden = !empty;
    page.findEl.hidden = empty;
    var seen = {};
    items.forEach(function(item) {
      seen[item.id] = true;
      if (page.rows[item.id]) {
        page.rows[item.id].setStatus(item);
      } else {
        // By item number, and the newest is on top
        page.rows[item.id] = item.suppliedBy ? cases_buildFileRow(page, item) : cases_buildRow(page, item);
        page.list.insertBefore(page.rows[item.id].el, page.list.firstChild);
      }
      page.rows[item.id].setRepeat(repeats[item.id]);
    });
    Object.keys(page.rows).forEach(function(id) {
      if (seen[id]) return;
      page.rows[id].el.remove();
      delete page.rows[id];
    });
    if (page.onUpdate) page.onUpdate();
  };

  page.refresh = function() {
    return cases_send('GET', '/v1/cases/' + page.id).then(function(result) {
      if (result.ok && box.isConnected) page.update(result.data);
      return result;
    });
  };

  // Asks again while a capture runs
  var waiting = false;
  page.poll = function() {
    var tries = 0;
    var before = '';
    function next() {
      if (waiting || !box.isConnected || !(page.record.counts.pending || (page.record.crawls || []).length)) return;
      waiting = true;
      setTimeout(function() {
        waiting = false;
        if (!box.isConnected) return;
        if (document.visibilityState === 'hidden') { next(); return; }
        page.refresh().then(function() {
          var now = page.countEl.textContent;
          if (now !== before) { if (before) cases_announce(now); tries = 0; before = now; }
          tries += 1;
          if (tries < CASES_POLL_TRIES) next();
        });
      }, CASES_POLL_MS);
    }
    next();
  };
  return page;
}

// The search in a case (phase 0338). It hides the rows that don't match, so an
// open note editor stays as it is, and a capture that comes later shows.
function cases_findBox(page) {
  var box = cases_el('div', 'cases-find');
  var label = cases_el('label', 'sr-only', 'Find in this case');
  label.htmlFor = 'case-find';
  var input = cases_el('input', 'input sites-search');
  input.id = 'case-find';
  input.type = 'search';
  input.placeholder = 'Find in this case';
  input.maxLength = 2048;
  input.autocomplete = 'off';
  var result = cases_el('p', 'sites-meta');
  result.hidden = true;
  [label, input, result].forEach(function(el) { box.appendChild(el); });

  // found: the items that match, or null for all of them
  function show(found, text) {
    var byId = {};
    (found || []).forEach(function(item) { byId[item.id] = item; });
    Object.keys(page.rows).forEach(function(id) {
      page.rows[id].el.hidden = found !== null && !byId[id];
      page.rows[id].setSnippet(byId[id] && byId[id].snippet);
    });
    result.textContent = text;
    result.hidden = !text;
    if (text) cases_announce(text);
  }

  var timer = null;
  var turn = 0;
  var asked = '';
  input.addEventListener('input', function() {
    clearTimeout(timer);
    timer = setTimeout(function() {
      var q = input.value.trim();
      if (!box.isConnected || q === asked) return;
      asked = q;
      var mine = ++turn;
      if (!q) { show(null, ''); return; }
      cases_send('GET', '/v1/cases/' + page.id + '?q=' + encodeURIComponent(q)).then(function(answer) {
        if (mine !== turn || !box.isConnected) return;
        if (!answer.ok) { asked = ''; show(null, cases_detailOf(answer, 'The search did not work. Try again.')); return; }
        var found = cases_items(answer.data);
        var counts = answer.data.counts;
        var all = counts.fileRecords ? sites_plural(counts.captures + counts.fileRecords, 'item') : sites_plural(counts.captures, 'capture');
        show(found, found.length + ' of ' + all + (found.length === 1 ? ' matches.' : ' match.'));
      });
    }, SUBMIT_TYPING_MS);
  });
  return box;
}

// ---------------------------------------------------------------------------
// One capture of a case
// ---------------------------------------------------------------------------

var CASES_BADGES = {
  complete: ['badge--pass', 'Complete'],
  failed: ['badge--fail', 'Failed'],
  quarantined: ['badge--fail', 'Withheld'],
  pending: ['badge--skip', 'Capturing...'],
};

function cases_buildRow(page, item) {
  var path = '/v1/cases/' + page.id + '/captures/' + item.id;
  var li = cases_el('li', 'cases-item');
  var line = cases_el('div', 'cases-item__line');
  line.appendChild(cases_el('span', 'cases-no', String(item.itemNo)));
  var link = cases_link('#/captures/' + item.id, submit_readableUrl(item.url), 'sites-host');
  link.dir = 'ltr';
  link.title = item.url;
  line.appendChild(link);
  li.appendChild(line);
  // '2nd capture of item 4', with a button to that item
  var repeatEl = cases_el('p', 'cases-item__repeat sites-meta');
  li.appendChild(repeatEl);
  function setRepeat(repeat) {
    repeatEl.hidden = !repeat;
    if (!repeat || repeatEl.firstChild) return;
    repeatEl.appendChild(document.createTextNode(repeat.nth + ' capture of '));
    repeatEl.appendChild(cases_button('item ' + repeat.first, 'btn--ghost btn--sm', function() {
      if (page.rows[repeat.firstId]) page.rows[repeat.firstId].link.focus();
    }));
  }
  var titleEl = cases_el('p', 'cases-item__title');
  titleEl.dir = 'auto';
  li.appendChild(titleEl);
  var statusEl = cases_el('div', 'cases-item__status sites-meta');
  li.appendChild(statusEl);
  var snippetEl = cases_el('p', 'cases-item__snippet');
  li.appendChild(snippetEl);
  var noteEl = cases_el('div', 'cases-note');
  li.appendChild(noteEl);
  var buttons = cases_el('div', 'cases-actions');
  li.appendChild(buttons);
  var under = cases_el('div');
  li.appendChild(under);

  var shown = '';
  function setStatus(fresh) {
    if (shown === fresh.status) return;
    shown = fresh.status;
    statusEl.textContent = '';
    titleEl.textContent = fresh.title || '';
    titleEl.hidden = !fresh.title;
    statusEl.appendChild(document.createTextNode(fresh.completedAt
      ? 'Captured ' + sites_formatDateTime(fresh.completedAt) + (fresh.capturedFrom ? ' from ' + fresh.capturedFrom : '')
      : 'Requested ' + sites_formatDateTime(fresh.createdAt)));
    var badge = CASES_BADGES[fresh.status];
    statusEl.appendChild(cases_el('span', 'badge ' + badge[0], badge[1]));
    submit_addWarnings(statusEl, fresh.warnings);
    if (fresh.warnings && fresh.warnings.length) {
      statusEl.appendChild(cases_el('p', 'cases-item__warning', fresh.warnings.map(function(w) { return w.text; }).join(' ')));
    }
    if (fresh.status === 'failed') {
      var reason = cases_el('p', 'cases-item__reason', 'Failed: ' + (fresh.error || 'No reason was recorded.'));
      statusEl.appendChild(reason);
      var again = cases_button('Capture again', 'btn--ghost btn--sm', function() {
        again.disabled = true;
        cases_send('POST', '/v1/captures', submit_captureBody(fresh.url, null, page.id)).then(function(result) {
          again.disabled = false;
          reason.textContent = result.ok ? 'Failed: ' + (fresh.error || 'No reason was recorded.')
            : cases_detailOf(result, 'The capture did not start. Try again.');
          if (!result.ok) { cases_announce(reason.textContent); return; }
          cases_announce('Capture started. It is a new item in this case.');
          page.refresh().then(page.poll);
        });
      });
      again.setAttribute('aria-label', 'Capture again, item ' + item.itemNo);
      statusEl.appendChild(again);
      statusEl.appendChild(submit_ownFileLink(fresh.url, page.id));
    }
    if (fresh.status === 'quarantined') {
      statusEl.appendChild(cases_el('p', 'cases-item__reason', 'A security check flagged this page. Its files are closed' +
        (fresh.quarantinedAt ? ' and will be deleted after ' + sites_formatDate(new Date(Date.parse(fresh.quarantinedAt) + 90 * CASES_DAY_MS).toISOString()) : '') + '.'));
    }
  }

  var noteButton = cases_button('', 'btn--ghost btn--sm', function() {
    buttons.hidden = true;
    cases_noteEditor(page, item, under, path, function(saved) {
      buttons.hidden = false;
      if (saved) setNote(saved.note, saved.quoteUrl);
      noteButton.focus();
    }).focus();
  });
  function setNote(note, quoteUrl) {
    item.note = note;
    noteEl.textContent = '';
    noteEl.hidden = !note;
    if (note) {
      noteEl.appendChild(cases_el('p', 'cases-note__label', 'Your note'));
      noteEl.appendChild(cases_el('p', 'cases-text', note));
      if (quoteUrl) {
        var quoteLink = cases_link(quoteUrl, 'Check the quote', 'cases-note__quote');
        quoteLink.target = '_blank';
        quoteLink.rel = 'noopener';
        quoteLink.setAttribute('aria-label', 'Check the quote in the note of item ' + item.itemNo + ' (opens in a new tab)');
        noteEl.appendChild(quoteLink);
      }
    }
    noteButton.textContent = note ? 'Edit note' : 'Add note';
    noteButton.setAttribute('aria-label', noteButton.textContent + ', item ' + item.itemNo);
  }
  buttons.appendChild(noteButton);

  var removeButton = cases_button('Remove', 'btn--ghost btn--sm', function() {
    buttons.hidden = true;
    var question = cases_question({
      label: 'Remove item ' + item.itemNo,
      text: 'Remove this capture from the case? It stays in your account.',
      yes: 'Remove', working: 'Removing...', yesClass: 'cases-remove-confirm',
      send: function() { return cases_send('DELETE', path); },
      failed: 'The capture was not removed. Try again.',
      done: function() {
        cases_announce('Item ' + item.itemNo + ' removed from the case.');
        page.update(cases_without(page.record, item.id));
        (cases_items(page.record).length ? page.listHeading : page.heading).focus();
      },
      keep: function() { under.textContent = ''; buttons.hidden = false; removeButton.focus(); },
    });
    under.appendChild(question.el);
    question.keepButton.focus();
  });
  removeButton.setAttribute('aria-label', 'Remove, item ' + item.itemNo);
  buttons.appendChild(removeButton);

  setStatus(item);
  setNote(item.note, item.quoteUrl);
  function setSnippet(snippet) {
    snippetEl.textContent = '';
    if (snippet) snippetEl.appendChild(submit_snippetEl(snippet));
  }
  return { el: li, link: link, setStatus: setStatus, setSnippet: setSnippet, setRepeat: setRepeat };
}

// ---------------------------------------------------------------------------
// The account's own files in a case (phase 0333)
// ---------------------------------------------------------------------------

function cases_recordsHash(id) {
  return '#/records?case=' + id;
}

// Captures and own files, by item number
function cases_items(record) {
  return record.captures.concat(record.fileRecords || []).sort(function(a, b) { return a.itemNo - b.itemNo; });
}

// 'Saved web page: https://x.com/NASA'
function cases_fileTitle(item) {
  return (CASES_FILE_TITLES[item.tool] || CASES_FILE_TITLES.other) + (item.pageUrl ? ': ' + item.pageUrl : '');
}

// No link and no state of a capture: WRL has nothing to open.
function cases_buildFileRow(page, item) {
  var path = '/v1/cases/' + page.id + '/records/' + item.id;
  var li = cases_el('li', 'cases-item cases-item--file');
  var line = cases_el('div', 'cases-item__line');
  line.appendChild(cases_el('span', 'cases-no', String(item.itemNo)));
  line.appendChild(cases_el('span', 'cases-wrap', cases_fileTitle(item)));
  li.appendChild(line);
  var status = cases_el('div', 'cases-item__status sites-meta');
  status.appendChild(document.createTextNode('Recorded ' + sites_formatDateTime(item.createdAt)));
  status.appendChild(cases_el('span', 'badge badge--file', 'Your file'));
  status.appendChild(cases_el('p', 'cases-item__reason', cases_suppliedNotice(item.files)));
  if (item.seenAt) status.appendChild(cases_el('p', 'cases-item__reason', 'Seen ' + sites_formatDateTime(item.seenAt) + ', as you stated.'));
  li.appendChild(status);
  var noteEl = cases_el('div', 'cases-note');
  li.appendChild(noteEl);
  var buttons = cases_el('div', 'cases-actions');
  li.appendChild(buttons);
  var under = cases_el('div');
  li.appendChild(under);

  var noteButton = cases_button('', 'btn--ghost btn--sm', function() {
    buttons.hidden = true;
    cases_noteEditor(page, item, under, path, function(saved) {
      buttons.hidden = false;
      if (saved) setNote(saved.note);
      noteButton.focus();
    }).focus();
  });
  function setNote(note) {
    item.note = note;
    noteEl.textContent = '';
    noteEl.hidden = !note;
    if (note) {
      noteEl.appendChild(cases_el('p', 'cases-note__label', 'Your note'));
      noteEl.appendChild(cases_el('p', 'cases-text', note));
    }
    noteButton.textContent = note ? 'Edit note' : 'Add note';
    noteButton.setAttribute('aria-label', noteButton.textContent + ', item ' + item.itemNo);
  }
  buttons.appendChild(noteButton);

  var removeButton = cases_button('Remove', 'btn--ghost btn--sm', function() {
    buttons.hidden = true;
    var question = cases_question({
      label: 'Remove item ' + item.itemNo,
      text: 'Remove this file record from the case? It stays under Your files.',
      yes: 'Remove', working: 'Removing...', yesClass: 'cases-remove-confirm',
      send: function() { return cases_send('DELETE', path); },
      failed: 'The file record was not removed. Try again.',
      done: function() {
        cases_announce('Item ' + item.itemNo + ' removed from the case.');
        var record = page.record;
        page.update(Object.assign({}, record, {
          counts: Object.assign({}, record.counts, { fileRecords: record.counts.fileRecords - 1 }),
          fileRecords: record.fileRecords.filter(function(other) { return other.id !== item.id; }),
        }));
        (cases_items(page.record).length ? page.listHeading : page.heading).focus();
      },
      keep: function() { under.textContent = ''; buttons.hidden = false; removeButton.focus(); },
    });
    under.appendChild(question.el);
    question.keepButton.focus();
  });
  removeButton.setAttribute('aria-label', 'Remove, item ' + item.itemNo);
  buttons.appendChild(removeButton);

  setNote(item.note);
  return { el: li, setStatus: function() {}, setSnippet: function() {}, setRepeat: function() {} };
}

// The case without one capture, counts included.
function cases_without(record, captureId) {
  var gone = record.captures.filter(function(item) { return item.id === captureId; })[0];
  var counts = Object.assign({}, record.counts);
  if (gone) { counts.captures -= 1; counts[gone.status] -= 1; }
  return Object.assign({}, record, {
    counts: counts,
    captures: record.captures.filter(function(item) { return item.id !== captureId; }),
  });
}

// A question with two buttons, in place. The harmless one gets the focus.
function cases_question(q) {
  var el = cases_el('div', 'settings-confirm');
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', q.label);
  var text = cases_el('span', 'settings-confirm-text', q.text);
  el.appendChild(text);
  var yes = cases_button(q.yes, 'btn--primary btn--sm ' + q.yesClass, function() {
    yes.disabled = true;
    keep.disabled = true;
    yes.textContent = q.working;
    q.send().then(function(result) {
      // Gone already is what was asked for
      if (result.ok || result.status === 404) { q.done(); return; }
      yes.disabled = false;
      keep.disabled = false;
      yes.textContent = q.yes;
      text.textContent = q.failed;
      cases_announce(q.failed);
    });
  });
  var keep = cases_button('Keep it', 'btn--ghost btn--sm', q.keep);
  el.appendChild(yes);
  el.appendChild(keep);
  return { el: el, keepButton: keep };
}

// '150 characters left' near the end of a note, '' before that
function cases_noteLeft(text) {
  var left = CASES_MAX_TEXT - cases_length(text);
  if (left > CASES_MAX_TEXT - CASES_NOTE_WARN) return '';
  return left < 0 ? sites_plural(-left, 'character') + ' too many' : sites_plural(left, 'character') + ' left';
}

function cases_noteEditor(page, item, parent, path, close) {
  var form = cases_el('form', 'cases-form');
  form.noValidate = true;
  var label = cases_el('label', '', 'Note on item ' + item.itemNo);
  var area = cases_el('textarea', 'input');
  area.id = 'case-note-' + item.itemNo;
  area.rows = 4;
  area.value = item.note;
  label.htmlFor = area.id;
  form.appendChild(label);
  form.appendChild(area);
  var left = cases_el('p', 'sites-hint');
  left.id = area.id + '-left';
  area.setAttribute('aria-describedby', left.id);
  form.appendChild(left);
  var errorEl = cases_el('p', 'cases-error');
  errorEl.setAttribute('role', 'alert');
  form.appendChild(errorEl);
  function count() { left.textContent = cases_noteLeft(area.value); }
  area.addEventListener('input', count);
  count();

  function done(saved) {
    form.remove();
    close(saved);
  }
  var save = cases_button('Save note', 'btn--primary btn--sm', function() {
    if (cases_length(area.value) > CASES_MAX_TEXT) {
      errorEl.textContent = 'A note can have up to 2,000 characters.';
      area.focus();
      return;
    }
    save.disabled = true;
    save.textContent = 'Saving...';
    errorEl.textContent = '';
    cases_send('PATCH', path, { note: area.value }).then(function(result) {
      if (result.ok) { cases_announce('Note saved.'); done(result.data); return; }
      save.disabled = false;
      save.textContent = 'Save note';
      errorEl.textContent = 'The note was not saved. Try again.';
    });
  });
  var actions = cases_el('div', 'cases-actions');
  actions.appendChild(save);
  actions.appendChild(cases_button('Cancel', 'btn--ghost btn--sm', function() { done(null); }));
  form.appendChild(actions);
  form.addEventListener('submit', function(e) { e.preventDefault(); });
  form.addEventListener('keydown', function(e) { if (e.key === 'Escape' && area.value === item.note) done(null); });
  parent.appendChild(form);
  return area;
}

// ---------------------------------------------------------------------------
// Panels
// ---------------------------------------------------------------------------

function cases_reportPanel(page, panel) {
  panel.appendChild(cases_el('h2', 'sites-group-heading', 'Make report'));
  panel.appendChild(cases_el('p', 'sites-intro', 'The report lists every capture in this case with its time, hash and link. You get a ZIP with a PDF, data files and WRL\\'s signature. WRL keeps no copy.'));
  if (page.record.counts.fileRecords) {
    panel.appendChild(cases_el('p', 'sites-hint', 'Your own files are in it too, in a list apart from the captures.'));
  }
  var row = cases_el('div', 'sites-field sites-field--check');
  var notes = document.createElement('input');
  notes.type = 'checkbox';
  notes.id = 'case-report-notes';
  row.appendChild(notes);
  var label = cases_el('label', '', 'Include my description and notes');
  label.htmlFor = notes.id;
  row.appendChild(label);
  panel.appendChild(row);
  var state = cases_el('p', 'sites-hint');
  panel.appendChild(state);
  var result = cases_el('p', 'cases-result');
  var make = cases_button('Make report', 'btn--primary', function() {
    make.disabled = true;
    make.textContent = 'Making the report...';
    result.textContent = '';
    cases_saveFile('/v1/cases/' + page.id + '/report', { notes: notes.checked }, 'wrl-case-report.zip').then(function(saved) {
      make.disabled = false;
      make.textContent = 'Make report';
      focusBack(make);
      result.textContent = saved.name ? 'Saved as ' + saved.name + '. Keep the ZIP: the PDF cannot be checked without it.'
        : saved.detail || 'The report could not be made. Try again.';
      cases_announce(result.textContent);
    });
  });
  panel.appendChild(make);
  panel.appendChild(result);

  page.onUpdate = function() {
    var counts = page.record.counts;
    var nothing = !counts.complete && !counts.fileRecords;
    row.hidden = make.hidden = nothing;
    state.textContent = nothing ? 'This case has no finished captures, so there is nothing to report yet.'
      : counts.pending === 1 ? '1 capture is still running. The report will list it as not captured.'
      : counts.pending ? counts.pending + ' captures are still running. The report will list them as not captured.' : '';
    state.hidden = !state.textContent;
  };
  page.onUpdate();
  return notes;
}

// The bundles as ZIP files. Plain links, so the browser writes them to disk: a
// file has up to 500 MB. A link carries the session, but not an API key.
function cases_downloadPanel(page, panel) {
  panel.appendChild(cases_el('h2', 'sites-group-heading', 'Download bundles'));
  var box = cases_el('div');
  panel.appendChild(box);
  var shown = null;

  page.onUpdate = function() {
    var all = page.record.export;
    if (JSON.stringify(all) === shown) return;
    shown = JSON.stringify(all);
    box.textContent = '';
    if (all.parts.length === 0) {
      box.appendChild(cases_el('p', 'sites-hint', 'This case has no finished captures, so there is nothing to download yet.'));
      return;
    }
    box.appendChild(cases_el('p', 'sites-intro', 'The signed bundles (WACZ) of this case, ' + formatBytes(all.bytes) +
      (all.parts.length > 1 ? ' in ' + all.parts.length + ' files.' : '.')));
    if (page.record.counts.fileRecords) {
      box.appendChild(cases_el('p', 'sites-hint', 'WRL has no copy of your own files, so the download holds only their signature files.'));
    }
    if (_authMethod !== 'session') {
      box.appendChild(cases_el('p', 'sites-hint', 'A browser download needs a sign-in with GitHub or email. With your API key, use:'));
      all.parts.forEach(function(part) {
        var pre = cases_el('pre', 'cases-command');
        pre.appendChild(cases_el('code', '', 'curl -OJ -H "Authorization: Bearer YOUR_API_KEY" "' + part.url + '"'));
        box.appendChild(pre);
      });
      return;
    }
    var list = cases_el('ul', 'cases-files');
    all.parts.forEach(function(part) {
      var row = cases_el('li');
      var link = cases_link(part.url, (part.from === part.to ? 'Item ' + part.from : 'Items ' + part.from + ' to ' + part.to) +
        ' (' + formatBytes(part.bytes) + ')');
      link.setAttribute('download', '');
      row.appendChild(link);
      list.appendChild(row);
    });
    box.appendChild(list);
    box.appendChild(cases_el('p', 'sites-hint', 'If a download stops, start that file again.'));
  };
  page.onUpdate();
  return box.querySelector('a');
}

function cases_sharePanel(page, panel) {
  var path = '/v1/cases/' + page.id + '/share';
  panel.appendChild(cases_el('h2', 'sites-group-heading', 'Share'));
  var box = cases_el('div');
  panel.appendChild(box);
  var result = cases_el('p', 'cases-result');
  panel.appendChild(result);

  function say(text) {
    result.textContent = text;
    cases_announce(text);
  }
  function setShare(share) {
    page.record = Object.assign({}, page.record, { share: share });
  }
  function notesBox() {
    var row = cases_el('div', 'sites-field sites-field--check');
    var notes = document.createElement('input');
    notes.type = 'checkbox';
    notes.id = 'case-share-notes';
    row.appendChild(notes);
    var label = cases_el('label', '', 'Show my description and notes');
    label.htmlFor = notes.id;
    row.appendChild(label);
    box.appendChild(row);
    return notes;
  }

  function showOff() {
    box.textContent = '';
    box.appendChild(cases_el('p', 'sites-intro', 'Sharing is off. A link opens a read-only page with the case name and its captures. No account is needed to open it.'));
    if (page.record.counts.fileRecords) {
      box.appendChild(cases_el('p', 'sites-hint', 'It also lists your own files: what they are, the page address and time you entered, their size and hash. The files are not on it.'));
    }
    var notes = notesBox();
    var create = cases_button('Create link', 'btn--primary', function() {
      create.disabled = true;
      create.textContent = 'Creating link...';
      result.textContent = '';
      cases_send('PUT', path, { notes: notes.checked }).then(function(answer) {
        if (answer.ok) {
          setShare(answer.data);
          showOn().focus();
          cases_announce('The link is ready.');
          return;
        }
        create.disabled = false;
        create.textContent = 'Create link';
        say(cases_detailOf(answer, 'The link was not created. Try again.'));
      });
    });
    box.appendChild(create);
    return notes;
  }

  function showOn() {
    var share = page.record.share;
    box.textContent = '';
    var field = cases_el('div', 'sites-field');
    var label = cases_el('label', '', 'Link to this case');
    field.appendChild(label);
    var line = cases_el('div', 'cases-link');
    var input = cases_el('input', 'input');
    input.type = 'text';
    input.id = 'case-share-link';
    input.readOnly = true;
    input.value = share.url;
    label.htmlFor = input.id;
    line.appendChild(input);
    var copy = cases_button('Copy link', 'btn--primary', function() {
      input.select();
      navigator.clipboard.writeText(share.url).then(function() {
        copy.textContent = 'Copied';
        cases_announce('Link copied.');
      }, function() { say('The browser did not copy the link. It is selected, so you can copy it yourself.'); });
    });
    line.appendChild(copy);
    field.appendChild(line);
    box.appendChild(field);
    box.appendChild(cases_el('p', 'sites-hint', 'Anyone with this link can open the page. It always shows the case as it is now, so captures you add later appear too. Search engines are told not to list it.'));
    box.appendChild(cases_el('p', 'sites-hint', 'Each capture in the case has a public link of its own. It keeps working when you turn this link off.'));

    var notes = notesBox();
    notes.checked = share.notes;
    notes.addEventListener('change', function() {
      var wanted = notes.checked;
      notes.disabled = true;
      cases_send('PUT', path, { notes: wanted }).then(function(answer) {
        notes.disabled = false;
        if (answer.ok) setShare(answer.data);
        else notes.checked = !wanted;
        say(!answer.ok ? 'The change was not saved. Try again.'
          : wanted ? 'The page now shows your description and notes.' : 'The page no longer shows your description and notes.');
      });
    });

    var off = cases_button('Turn off link', 'btn--ghost', function() {
      off.hidden = true;
      var question = cases_question({
        label: 'Turn off this link',
        text: 'Turn off this link? The page closes at once. Each capture keeps its own link, so someone who saved one can still open that capture.',
        yes: 'Turn off', working: 'Turning off...', yesClass: '',
        send: function() { return cases_send('DELETE', path); },
        failed: 'The link is still on. Try again.',
        done: function() {
          setShare(null);
          showOff().focus();
          say('The link is off. A new link will have a new address.');
        },
        keep: function() { question.el.remove(); off.hidden = false; off.focus(); },
      });
      box.appendChild(question.el);
      question.keepButton.focus();
    });
    box.appendChild(off);
    return input;
  }

  return page.record.share ? showOn() : showOff();
}

// Asks for a file and saves it under the name the API gives it. Resolves with
// { name }, or { detail } with the text of the API or null when there is no file.
function cases_saveFile(path, body, fallbackName) {
  return apiFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function(res) {
    if (!res.ok) return res.json().then(function(data) { return { detail: data && data.detail }; });
    var named = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
    var name = named ? named[1] : fallbackName;
    return res.blob().then(function(blob) {
      var link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(function() { URL.revokeObjectURL(link.href); }, 1000);
      return { name: name };
    });
  }).catch(function() { return { detail: null }; });
}

function cases_editPanel(page, panel) {
  panel.appendChild(cases_el('h2', 'sites-group-heading', 'Edit case'));
  var form = cases_el('form', 'cases-form');
  form.noValidate = true;
  panel.appendChild(form);
  var fields = cases_fields(form, page.record);
  form.appendChild(fields.errorEl);
  var actions = cases_el('div', 'cases-actions');
  var save = cases_el('button', 'btn btn--primary', 'Save');
  save.type = 'submit';
  actions.appendChild(save);
  actions.appendChild(cases_button('Cancel', 'btn--ghost', function() { page.closePanel(); }));
  form.appendChild(actions);
  form.addEventListener('submit', function(e) {
    e.preventDefault();
    var body = save.disabled ? null : fields.values();
    if (!body) return;
    save.disabled = true;
    save.textContent = 'Saving...';
    cases_send('PATCH', '/v1/cases/' + page.id, body).then(function(result) {
      if (result.ok) {
        page.update(Object.assign({}, page.record, { name: result.data.name, description: result.data.description }));
        page.closePanel();
        cases_announce('Case saved.');
        return;
      }
      save.disabled = false;
      save.textContent = 'Save';
      fields.errorEl.textContent = cases_detailOf(result, 'The case was not saved. Try again.');
    });
  });
  return fields.name;
}

function cases_deleteText(captures, shared, files) {
  return 'Delete this case? ' + (shared ? 'Your notes and the share link are deleted.' : 'Your notes are deleted.') + (captures === 0 ? ''
    : captures === 1 ? ' The capture stays in your account.' : ' The ' + captures + ' captures stay in your account.') + (!files ? ''
    : files === 1 ? ' The file record stays in your account.' : ' The ' + files + ' file records stay in your account.');
}

function cases_deletePanel(page, panel) {
  var question = cases_question({
    label: 'Delete this case',
    text: cases_deleteText(page.record.counts.captures, page.record.share, page.record.counts.fileRecords),
    yes: 'Delete case', working: 'Deleting...', yesClass: '',
    send: function() { return cases_send('DELETE', '/v1/cases/' + page.id); },
    failed: 'The case was not deleted. Try again.',
    done: function() { location.hash = '#/cases'; },
    keep: function() { page.closePanel(); },
  });
  panel.appendChild(question.el);
  return question.keepButton;
}

// ---------------------------------------------------------------------------
// The choice of a case in the capture form and the list form
// ---------------------------------------------------------------------------

// The case in '#/captures?case=case_...', or null.
function cases_fromHash() {
  var match = /[?&]case=([^&]*)/.exec(location.hash || '');
  return match && CASES_ID_RE.test(match[1]) ? match[1] : null;
}

// The select, in a row after the timestamp row of a form.
function cases_addSelect(id, records, chosen) {
  var after = document.getElementById(id.replace('-case', '-qualified'));
  var existing = document.getElementById(id);
  var select = existing || cases_el('select', 'input cases-select');
  if (!existing) {
    select.id = id;
    var row = cases_el('div', 'qualified-row');
    var label = cases_el('label', '', 'Case');
    label.htmlFor = id;
    row.appendChild(label);
    row.appendChild(select);
    var qualifiedRow = after.parentNode;
    qualifiedRow.parentNode.insertBefore(row, qualifiedRow.nextSibling);
  }
  select.textContent = '';
  [{ id: '', name: 'No case' }].concat(records).forEach(function(record) {
    var option = cases_el('option', '', record.name);
    option.value = record.id;
    select.appendChild(option);
  });
  select.value = chosen || '';
}

function cases_chosen(id) {
  var select = document.getElementById(id);
  return select && select.value ? select.value : null;
}

// The line that says where captures go when the address names a case.
function cases_targetLine(record) {
  var line = document.getElementById('case-target');
  if (!line) {
    line = cases_el('p', 'captures-filter');
    line.id = 'case-target';
    var form = document.getElementById('capture-form');
    form.parentNode.insertBefore(line, form);
  }
  line.textContent = '';
  if (record === null) {
    line.appendChild(document.createTextNode('Case not found. New captures go into no case.'));
    return;
  }
  line.appendChild(document.createTextNode(record.name
    ? 'New captures go into the case \\u201c' + record.name + '\\u201d. ' : 'New captures go into the case you came from. '));
  line.appendChild(cases_link(cases_hash(record.id), 'Open the case'));
  line.appendChild(document.createTextNode(' \\u00b7 '));
  line.appendChild(cases_link('#/captures', 'Stop'));
}

// Called by mountCaptures. An account without cases sees the forms as before.
function cases_mountChoices() {
  var wanted = cases_fromHash();
  _casesChoices = null;
  function both(records, chosen) {
    cases_addSelect('capture-case', records, chosen);
    cases_addSelect('bulk-case', records, chosen);
  }
  if (wanted) {
    // Before the names are there, so a quick capture goes into the case too
    both([{ id: wanted, name: 'The case you came from' }], wanted);
    cases_targetLine({ id: wanted });
  }
  cases_send('GET', '/v1/cases').then(function(result) {
    if (!result.ok || !document.getElementById('capture-form')) return;
    _casesChoices = result.data.data;
    var record = _casesChoices.filter(function(c) { return c.id === wanted; })[0] || null;
    if (_casesChoices.length > 0 || wanted) both(_casesChoices, record ? wanted : null);
    if (wanted) cases_targetLine(record);
    cases_maybePrompt();
  });
}

// The answer 409 to a capture into a case that is full.
function cases_fullText(caseId) {
  var record = (_casesChoices || []).filter(function(c) { return c.id === caseId; })[0];
  return (record ? 'The case \\u201c' + record.name + '\\u201d' : 'This case') + ' is full (' + CASES_MAX_CAPTURES + ' items). Choose another case or none.';
}

// ---------------------------------------------------------------------------
// The prompt above the captures
// ---------------------------------------------------------------------------

function cases_wantsPrompt(captures, records) {
  if (!records || records.length > 0) return false;
  var since = Date.now() - CASES_DAY_MS;
  return captures.filter(function(c) { return Date.parse(c.createdAt) >= since; }).length >= CASES_PROMPT_CAPTURES;
}

// Called when the captures and when the cases have loaded.
function cases_maybePrompt() {
  if (_casesPromptDone || _scheduleFilter || !_listEl || !cases_wantsPrompt(_captures, _casesChoices)) return;
  if (document.querySelector('.schedule-nudge')) return;
  _casesPromptDone = true;
  var prompt = cases_el('p', 'schedule-nudge', 'Working on one subject? A case keeps these captures together, with your notes, one report and one link to share. ');
  prompt.setAttribute('role', 'status');
  prompt.appendChild(cases_link('#/cases/new', 'New case'));
  prompt.appendChild(document.createTextNode(' '));
  prompt.appendChild(cases_button('Not now', 'btn--ghost btn--sm schedule-nudge-dismiss', function() { prompt.remove(); }));
  var section = _listEl.parentNode;
  section.insertBefore(prompt, section.querySelector('.capture-header-row') || _listEl);
}

// ---------------------------------------------------------------------------
// The row "Cases" on the page of a capture
// ---------------------------------------------------------------------------

function cases_captureCases(captureId) {
  var box = cases_el('div', 'cases-of-capture');
  var status = cases_el('p', 'sites-hint');
  status.setAttribute('role', 'status');

  function show(holding, all) {
    box.textContent = '';
    if (holding.length === 0) box.appendChild(cases_el('span', '', 'None'));
    holding.forEach(function(record, i) {
      if (i) box.appendChild(document.createTextNode(', '));
      box.appendChild(cases_link(cases_hash(record.id), record.name, 'detail-url-link cases-wrap'));
    });
    if (all.length === 0) {
      box.appendChild(document.createTextNode(' \\u00b7 '));
      box.appendChild(cases_link('#/cases/new?capture=' + captureId, 'New case', 'detail-url-link'));
    }
    var others = all.filter(function(record) { return !holding.some(function(h) { return h.id === record.id; }); });
    if (others.length > 0) box.appendChild(addControl(holding, all, others));
    box.appendChild(status);
  }

  function addControl(holding, all, others) {
    var row = cases_el('div', 'qualified-row');
    var select = cases_el('select', 'input cases-select');
    select.id = 'case-add';
    var label = cases_el('label', '', 'Add to a case');
    label.htmlFor = select.id;
    others.forEach(function(record) {
      var option = cases_el('option', '', record.name);
      option.value = record.id;
      select.appendChild(option);
    });
    var add = cases_button('Add', 'btn--ghost btn--sm', function() {
      var record = others.filter(function(c) { return c.id === select.value; })[0];
      add.disabled = true;
      add.textContent = 'Adding...';
      status.textContent = '';
      cases_send('POST', '/v1/cases/' + record.id + '/captures', { captureIds: [captureId] }).then(function(result) {
        add.disabled = false;
        add.textContent = 'Add';
        focusBack(add);
        if (!result.ok) { status.textContent = cases_detailOf(result, 'The capture was not added. Try again.'); return; }
        if (result.data.notFound.length > 0) { status.textContent = 'This capture is not in your account, so it can\\u2019t go into a case.'; return; }
        // The item number is in the case
        cases_send('GET', '/v1/cases/' + record.id).then(function(fresh) {
          var item = fresh.ok ? fresh.data.captures.filter(function(c) { return c.id === captureId; })[0] : null;
          show(holding.concat([record]), all);
          status.textContent = 'Added to \\u201c' + record.name + '\\u201d' + (item ? ' as item ' + item.itemNo : '') + '.';
          var links = box.querySelectorAll('a');
          focusBack(document.getElementById('case-add') || links[links.length - 1]);
        });
      });
    });
    row.appendChild(label);
    row.appendChild(select);
    row.appendChild(add);
    return row;
  }

  box.appendChild(cases_el('span', 'text-muted', 'Loading...'));
  Promise.all([cases_send('GET', '/v1/cases?capture_id=' + captureId), cases_send('GET', '/v1/cases')]).then(function(results) {
    if (results[0].ok && results[1].ok) { show(results[0].data.data, results[1].data.data); return; }
    box.textContent = 'Could not load your cases.';
  });
  return box;
}
`;
