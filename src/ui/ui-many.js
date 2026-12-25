// tva
// Many captures at once (phase 0324): put captures from the list, a site or a
// crawl into a case, capture all pages of a case again, watch them, and take the
// list of a case along. Every name starts with many_, _many or MANY_.
// Exports a JS string constant for inline use in the HTML shell.

export const MANY_JS = `
var MANY_NEW = 'new';       // the choice "New case" in a list of cases
var _manyTicked = {};       // the IDs ticked in the captures list
var _manyBar = null;        // { el, update } above the captures list

// ---------------------------------------------------------------------------
// Which captures and pages
// ---------------------------------------------------------------------------

// The addresses of a case, each once, in the order of their first capture
function many_addresses(items) {
  var seen = {};
  return items.map(function(item) { return item.url; }).filter(function(url) {
    if (!/^https?:/.test(url || '') || seen['u' + url]) return false;
    seen['u' + url] = true;
    return true;
  });
}

function many_ordinal(n) {
  var teen = n % 100 > 10 && n % 100 < 14;
  return n + (teen ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
}

// For each item that has an earlier capture of the same address in the case:
// { nth: '2nd', first: 4 }, by the ID of the capture
function many_repeats(items) {
  var firsts = {};
  var repeats = {};
  items.forEach(function(item) {
    var known = firsts['u' + item.url];
    if (!known) { firsts['u' + item.url] = { itemNo: item.itemNo, id: item.id, count: 1 }; return; }
    known.count += 1;
    repeats[item.id] = { nth: many_ordinal(known.count), first: known.itemNo, firstId: known.id };
  });
  return repeats;
}

// The name of a schedule or crawl for a case. Those take fewer characters.
function many_name(name) {
  return name.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^a-zA-Z0-9 _.:-]+/g, ' ').replace(/ +/g, ' ').trim().slice(0, 128) || 'Case';
}

// ---------------------------------------------------------------------------
// The control "Add ... to a case", for the captures list, a site and a crawl
// ---------------------------------------------------------------------------

// options:
//   id      for the ids of the fields
//   label   the text of the button that adds
//   body()  the body of POST /v1/cases/{caseId}/captures, or a promise of it.
//           Throws an Error with a text for the user when there is nothing to send.
//   added() called after captures were added
// Returns { el, row, first, setLabel, load }: call load() when it is shown
function many_adder(options) {
  var el = cases_el('div', 'many-adder');
  var row = cases_el('div', 'qualified-row');
  var label = cases_el('label', '', 'Case');
  var select = cases_el('select', 'input cases-select');
  select.id = options.id + '-case';
  label.htmlFor = select.id;
  row.appendChild(label);
  row.appendChild(select);
  var name = cases_el('input', 'input');
  name.type = 'text';
  name.id = options.id + '-name';
  name.maxLength = CASES_MAX_NAME;
  name.placeholder = 'Name of the new case';
  name.setAttribute('aria-label', 'Name of the new case');
  name.hidden = true;
  row.appendChild(name);
  var add = cases_button(options.label, 'btn--primary btn--sm', send);
  row.appendChild(add);
  el.appendChild(row);
  var status = cases_el('p', 'cases-result');
  status.setAttribute('role', 'status');
  el.appendChild(status);
  select.addEventListener('change', function() {
    name.hidden = select.value !== MANY_NEW;
    if (!name.hidden) name.focus();
  });

  function show(records, chosen) {
    select.textContent = '';
    records.concat({ id: MANY_NEW, name: 'New case...' }).forEach(function(record) {
      var option = cases_el('option', '', record.name);
      option.value = record.id;
      select.appendChild(option);
    });
    select.value = chosen || (records[0] || { id: MANY_NEW }).id;
    name.hidden = select.value !== MANY_NEW;
  }
  function load(chosen) {
    return cases_send('GET', '/v1/cases').then(function(result) {
      if (result.ok) show(result.data.data, chosen);
      else say('Could not load your cases. Check your connection.');
    });
  }
  function say(text, link) {
    status.textContent = text;
    if (!link) return;
    status.appendChild(document.createTextNode(' '));
    status.appendChild(link);
  }
  // The case to add to, made now when the user chose a new one
  function target() {
    if (select.value !== MANY_NEW) return Promise.resolve(select.value);
    if (!name.value.trim()) { name.focus(); throw new Error('Enter a name for the new case.'); }
    return cases_send('POST', '/v1/cases', { name: name.value }).then(function(result) {
      if (!result.ok) throw new Error(cases_detailOf(result, 'The case was not made. Try again.'));
      name.value = '';
      // Before the captures: when adding them fails, another try must not make a second case
      return load(result.data.id).then(function() { return result.data.id; });
    });
  }
  function send() {
    if (add.disabled) return;
    var text = add.textContent;
    add.disabled = true;
    add.textContent = 'Adding...';
    status.textContent = '';
    var body;
    Promise.resolve().then(options.body).then(function(made) {
      body = made;
      return target();
    }).then(function(caseId) {
      return cases_send('POST', '/v1/cases/' + caseId + '/captures', body).then(function(result) {
        if (!result.ok) throw new Error(cases_detailOf(result, 'The captures were not added. Try again.'));
        var had = result.data.alreadyInCase;
        say((result.data.added ? sites_plural(result.data.added, 'capture') + ' added.' : had ? 'Nothing new to add.' : 'There are no captures to add.') +
          (had ? ' ' + sites_plural(had, 'capture') + (had === 1 ? ' was' : ' were') + ' in the case already.' : ''),
        cases_link(cases_hash(caseId), 'Open the case'));
        return true;
      });
    }).catch(function(err) { say(err.message); return false; }).then(function(ok) {
      add.disabled = false;
      add.textContent = text;
      if (ok && options.added) options.added();
    });
  }
  show([]);
  return { el: el, row: row, first: select, load: load, setLabel: function(text) { add.textContent = text; } };
}

// A button and the control it opens under it, for the pages of a site and of a crawl
function many_addButton(text, options) {
  var adder = null;
  var panel = cases_el('div', 'cases-panel');
  panel.hidden = true;
  var button = cases_button(text, 'btn--ghost', function() {
    panel.hidden = !panel.hidden;
    button.setAttribute('aria-expanded', String(!panel.hidden));
    if (panel.hidden) return;
    if (!adder) {
      adder = many_adder(options);
      if (options.before) panel.appendChild(options.before);
      panel.appendChild(adder.el);
    }
    adder.load();
    adder.first.focus();
  });
  button.setAttribute('aria-expanded', 'false');
  return { button: button, panel: panel };
}

// All captures of a website, or those since a day
function many_siteButton(host) {
  var since = cases_el('input', 'input');
  since.type = 'date';
  since.id = 'many-site-since';
  var row = cases_el('div', 'qualified-row');
  var label = cases_el('label', '', 'Only since this day, in UTC (optional)');
  label.htmlFor = since.id;
  row.appendChild(label);
  row.appendChild(since);
  return many_addButton('Add all captures to a case', {
    id: 'many-site',
    label: 'Add them',
    before: row,
    body: function() {
      return since.value ? { host: host, createdAfter: since.value + 'T00:00:00.000Z' } : { host: host };
    },
  });
}

// All captures of a crawl. load() gives a promise of its pages.
function many_crawlButton(load) {
  return many_addButton('Add all captures to a case', {
    id: 'many-crawl',
    label: 'Add them',
    body: function() {
      return load().then(function(pages) {
        return { captureIds: many_ids(pages.filter(function(p) { return p.captureId && p.state !== 'left_out'; }).map(function(p) { return p.captureId; }), 'This crawl has') };
      }, function() { throw new Error('Could not load the pages of this crawl. Check your connection and try again.'); });
    },
  });
}

function many_ids(ids, who) {
  if (ids.length === 0) throw new Error('There are no captures to add.');
  if (ids.length > CASES_MAX_CAPTURES) {
    throw new Error(who + ' ' + sites_plural(ids.length, 'capture') + ', and a case holds ' + CASES_MAX_CAPTURES + '. Tick up to ' + CASES_MAX_CAPTURES + ' under Captures.');
  }
  return ids;
}

// ---------------------------------------------------------------------------
// The tick boxes of the captures list
// ---------------------------------------------------------------------------

function many_tickedIds() {
  return Object.keys(_manyTicked);
}

// A row of the list with its tick box in front
function many_row(item, capture) {
  var row = cases_el('div', 'capture-row');
  row.setAttribute('role', 'listitem');
  var label = cases_el('label', 'capture-tick');
  var box = cases_el('input');
  box.type = 'checkbox';
  box.className = 'capture-tick__box';
  box.checked = Boolean(_manyTicked[capture.id]);
  box.setAttribute('aria-label', 'Tick ' + submit_readableUrl(capture.url || '') + ' to add it to a case');
  box.addEventListener('change', function() {
    if (box.checked) _manyTicked[capture.id] = true; else delete _manyTicked[capture.id];
    many_updateBar();
  });
  label.appendChild(box);
  row.appendChild(label);
  row.appendChild(item);
  return row;
}

function many_updateBar() {
  if (_manyBar) _manyBar.update();
}

function many_setAll(ticked) {
  // Those ticked under another filter stay
  if (ticked) _captures.forEach(function(c) { _manyTicked[c.id] = true; });
  else _manyTicked = {};
  _listEl.querySelectorAll('.capture-tick__box').forEach(function(box) { box.checked = ticked; });
  many_updateBar();
}

// The line above the list: how many are ticked, and where they go
function many_bar() {
  var el = cases_el('div', 'many-bar');
  var line = cases_el('div', 'cases-actions');
  var all = cases_button('', 'btn--ghost btn--sm', function() { many_setAll(true); });
  var clear = cases_button('Clear', 'btn--ghost btn--sm', function() { many_setAll(false); all.focus(); });
  var count = cases_el('span', 'sites-meta');
  count.setAttribute('role', 'status');
  line.appendChild(all);
  line.appendChild(clear);
  line.appendChild(count);
  el.appendChild(line);
  var adder = many_adder({
    id: 'many-list',
    label: 'Add to the case',
    body: function() { return { captureIds: many_ids(many_tickedIds(), 'You ticked') }; },
    added: function() { many_setAll(false); all.focus(); },
  });
  el.appendChild(adder.el);
  var loaded = false;
  _manyBar = {
    el: el,
    update: function() {
      var n = many_tickedIds().length;
      el.hidden = _captures.length === 0 && n === 0;
      all.textContent = _captures.length === 1 ? 'Tick the capture' : 'Tick all ' + _captures.length + ' shown';
      count.textContent = n ? n + ' ticked' : '';
      clear.hidden = n === 0;
      // Only the row: the answer under it stays after the captures went into a case
      adder.row.hidden = n === 0;
      if (n) adder.setLabel('Add ' + sites_plural(n, 'capture'));
      if (n && !loaded) { loaded = true; adder.load(); }
    },
  };
  _manyBar.update();
  return el;
}

// ---------------------------------------------------------------------------
// The page of a case: capture all again, watch, and the list
// ---------------------------------------------------------------------------

// The account's own files count towards the limit of a case too
function many_size(counts) {
  return counts.captures + (counts.fileRecords || 0);
}

// What puts captures into this case, under the counts
function many_sources(el, record) {
  el.textContent = '';
  function line(text, link) {
    var p = cases_el('p', 'sites-hint', text + ' ');
    p.appendChild(link);
    el.appendChild(p);
  }
  (record.crawls || []).forEach(function(crawl) {
    line(sites_plural(crawl.pagesLeft, 'page') + (crawl.pagesLeft === 1 ? ' is' : ' are') + ' still to be captured into this case.', cases_link('#/crawls/' + crawl.id, 'See the crawl'));
  });
  var full = many_size(record.counts) >= CASES_MAX_CAPTURES;
  (record.schedules || []).forEach(function(schedule) {
    var name = 'The schedule \\u201c' + schedule.name + '\\u201d ';
    line(full ? name + 'adds nothing more: this case is full (' + CASES_MAX_CAPTURES + ' items). Make a new case and choose it in the schedule.'
      : schedule.paused ? name + 'for this case is paused.'
        : name + 'adds a page to this case when its text has changed.', cases_link('#/schedules', 'Open schedules'));
  });
}

function many_againPanel(page, panel) {
  var urls = many_addresses(page.record.captures);
  var pages = schedules_count(urls.length, 'page');
  panel.appendChild(cases_el('h2', 'sites-group-heading', 'Capture all again'));
  var text = cases_el('p', 'sites-intro');
  panel.appendChild(text);
  if (urls.length === 0) { text.textContent = 'This case has no pages yet.'; return null; }
  var room = CASES_MAX_CAPTURES - many_size(page.record.counts);
  if (urls.length > room) {
    text.textContent = 'This case has ' + pages + ' and room for ' + schedules_count(room, 'more capture') + ' (' + CASES_MAX_CAPTURES + ' at most). Remove some, or capture the pages into a new case.';
    return null;
  }
  text.textContent = 'WRL captures the ' + pages + ' of this case once more. The new captures become new items of this case, and the old ones stay.';
  var cost = cases_el('p', 'many-cost', 'Calculating the cost...');
  cost.setAttribute('role', 'status');
  panel.appendChild(cost);
  var body = { scope: 'list', urls: urls, caseId: page.id };
  var start = cases_button('Capture ' + pages, 'btn--primary', function() {
    if (start.getAttribute('aria-disabled') === 'true') return;
    start.setAttribute('aria-disabled', 'true');
    var label = start.textContent;
    start.textContent = 'Starting...';
    cases_send('POST', '/v1/crawls', Object.assign({ name: many_name(page.record.name) }, body)).then(function(result) {
      start.removeAttribute('aria-disabled');
      start.textContent = label;
      if (!result.ok) { cost.textContent = cases_detailOf(result, 'The captures did not start. Try again.'); return; }
      page.closePanel();
      cases_announce('Started. ' + pages + ' will be captured into this case. You can close this page.');
      page.refresh().then(page.poll);
    });
  });
  // No capture before its cost is on the screen
  start.setAttribute('aria-disabled', 'true');
  panel.appendChild(start);
  cases_send('POST', '/v1/crawls/estimate', body).then(function(result) {
    if (!cost.isConnected) return;
    if (!result.ok) { cost.textContent = cases_detailOf(result, 'The cost could not be calculated. Close this and try again.'); return; }
    var estimate = result.data;
    cost.textContent = crawls_costText(estimate) + ' You can close this page while they run.';
    if (!crawls_canStart(estimate)) return;
    start.textContent = crawls_startLabel(estimate).replace('Start crawl', 'Capture ' + pages);
    start.removeAttribute('aria-disabled');
  });
  return start;
}

// Opens the form for a schedule with the pages of the case
function many_watch(page) {
  schedules_openForm({ urls: many_addresses(page.record.captures), name: many_name(page.record.name), caseId: page.id });
}

// The list of a case as rows of cells, the first one with the names of the
// columns: those of captures.csv in the download of a case
function many_table(items, notes) {
  // A title or a note is text, also when it starts like a formula
  function inert(text) { return /^[=+\\-@]/.test(text) ? "'" + text : text; }
  var head = ['item', 'title', 'url', 'final_url', 'http_status', 'warnings', 'captured_at', 'captured_from', 'verify_url'];
  return [notes ? head.concat('note') : head].concat(items.map(function(item) {
    var warnings = item.status === 'failed' ? 'Failed: ' + (item.error || 'no reason was recorded')
      : item.status === 'complete' ? (item.warnings || []).map(function(w) { return w.label; }).join('; ')
        : item.status === 'pending' ? 'Still running' : 'Withheld';
    var row = [item.itemNo, inert(item.title || ''), item.url, item.finalUrl, item.httpStatus, warnings, item.completedAt, item.capturedFrom, item.verifyUrl];
    return (notes ? row.concat(inert(item.note || '')) : row).map(function(value) { return value === null || value === undefined ? '' : String(value); });
  }));
}

// With the mark that makes Excel read the file as UTF-8
function many_csv(items, notes) {
  return '\\ufeff' + many_table(items, notes).map(function(row) {
    return row.map(function(text) { return /[",\\r\\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text; }).join(',') + '\\r\\n';
  }).join('');
}

// Tabs between the cells, so that it pastes into the cells of a spreadsheet
function many_text(items, notes) {
  return many_table(items, notes).map(function(row) {
    return row.map(function(text) { return text.replace(/\\s+/g, ' '); }).join('\\t');
  }).join('\\n');
}

function many_listPanel(page, panel) {
  panel.appendChild(cases_el('h2', 'sites-group-heading', 'List of the captures'));
  panel.appendChild(cases_el('p', 'sites-intro', 'One row per capture: title, address, HTTP status, warnings, time, place and the link to check it. The files are under Download bundles.'));
  var row = cases_el('div', 'sites-field sites-field--check');
  var notes = cases_el('input');
  notes.type = 'checkbox';
  notes.id = 'case-list-notes';
  var label = cases_el('label', '', 'Include my notes');
  label.htmlFor = notes.id;
  row.appendChild(notes);
  row.appendChild(label);
  panel.appendChild(row);
  var actions = cases_el('div', 'cases-actions');
  var download = cases_button('Download CSV', 'btn--primary', function() {
    sites_saveCsv('wrl-case-' + page.record.name, many_csv(page.record.captures, notes.checked));
  });
  actions.appendChild(download);
  var result = cases_el('p', 'cases-result');
  result.setAttribute('role', 'status');
  if (navigator.clipboard) {
    actions.appendChild(cases_button('Copy list', 'btn--ghost', function() {
      navigator.clipboard.writeText(many_text(page.record.captures, notes.checked)).then(function() {
        result.textContent = 'Copied. Paste it into a spreadsheet.';
      }, function() { result.textContent = 'The browser did not allow copying. Download the CSV instead.'; });
    }));
  }
  panel.appendChild(actions);
  panel.appendChild(result);
  return download;
}
`;
