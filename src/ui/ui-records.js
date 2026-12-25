// tva
// The view Your files (phase 0297), #/records: the browser hashes the files,
// WRL signs and timestamps the hashes, and the browser puts the files next to
// WRL's signature in a ZIP. No file, no part of one and no file name is sent.
// Exports a JS string constant for inline use in the HTML shell.

export const RECORDS_JS = `
var RECORDS_DOCS = 'https://docs.webresourceledger.com/chat-exports/';
// What the files are, as the API takes it, and its name. The docs page has a heading for each app.
var RECORDS_APPS = {
  webpage: 'Web page', slack: 'Slack', teams: 'Microsoft Teams', google_chat: 'Google Chat', zoom: 'Zoom', discord: 'Discord',
  whatsapp: 'WhatsApp', telegram: 'Telegram', sms: 'SMS', email: 'Email', other: 'Other'
};
// The limits of POST /v1/records
var RECORDS_MAX_FILES = 20;
var RECORDS_MAX_BYTES = 500 * 1024 * 1024;
var RECORDS_MAX_NOTE = 200;
var RECORDS_CRC_CHUNK = 8 * 1024 * 1024;
// The extensions that are sent. What follows the last dot of any other name can
// be a part of a person's name ("chat with anna.schmidt"), so it stays here.
var RECORDS_EXTENSIONS = ('zip 7z rar tar gz tgz json txt md csv tsv xml html htm pdf rtf doc docx xls xlsx ' +
  'eml mbox msg pst olm vtt srt jpg jpeg png gif webp heic mp4 mov webm mp3 m4a ogg opus wav db sqlite').split(' ');

// The record whose ZIP was not downloaded yet: { account, blob, name, record }.
// It outlives the view, so a look at another one doesn't lose it.
var _recordsDone = null;
// The account's cases, as a promise of a list. Empty when they could not be loaded.
var _recordsCases = null;

// ---------------------------------------------------------------------------
// Files: hash, CRC-32 and ZIP
// ---------------------------------------------------------------------------

function records_extension(name) {
  var extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  return name.lastIndexOf('.') > 0 && RECORDS_EXTENSIONS.indexOf(extension) !== -1 ? extension : undefined;
}

var RECORDS_CRC_TABLE = (function() {
  var table = new Int32Array(256);
  for (var i = 0; i < 256; i++) {
    var c = i;
    for (var bit = 0; bit < 8; bit++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1;
    table[i] = c;
  }
  return table;
})();

// A ZIP needs the CRC-32 of each file. 500 MB take seconds, so the page gets a
// chance to repaint every 8 MB.
function records_crc32(bytes) {
  function from(start, before) {
    var end = Math.min(start + RECORDS_CRC_CHUNK, bytes.length);
    var crc = before;
    for (var i = start; i < end; i++) crc = RECORDS_CRC_TABLE[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
    if (end === bytes.length) return (crc ^ -1) >>> 0;
    return new Promise(function(resolve) { setTimeout(resolve); }).then(function() { return from(end, crc); });
  }
  return Promise.resolve(from(0, -1));
}

function records_readFile(file) {
  return file.arrayBuffer().then(function(buffer) {
    return Promise.all([crypto.subtle.digest('SHA-256', buffer), records_crc32(new Uint8Array(buffer))]).then(function(results) {
      var sha256 = Array.from(new Uint8Array(results[0]), function(b) { return b.toString(16).padStart(2, '0'); }).join('');
      return { file: file, sha256: sha256, bytes: buffer.byteLength, crc: results[1], extension: records_extension(file.name) };
    });
  }).catch(function() {
    throw new Error('Your browser could not read ' + file.name + '. Choose the file again.');
  });
}

// One file at a time: each is in memory while it is hashed.
function records_readFiles(files, onFile) {
  return files.reduce(function(before, file, i) {
    return before.then(function(read) {
      onFile(i);
      return records_readFile(file).then(function(one) { return read.concat(one); });
    });
  }, Promise.resolve([]));
}

// The whole record as a Blob of parts, so the files are not copied in memory:
// WRL's two signed files and the user's files under the paths WRL signed.
function records_zip(record, read) {
  var signed = ['datapackage.json', 'datapackage-digest.json'].map(function(path) {
    var bytes = new TextEncoder().encode(record.signatureFiles[path]);
    return records_crc32(bytes).then(function(crc) { return { path: path, data: bytes, bytes: bytes.length, crc: crc }; });
  });
  return Promise.all(signed).then(function(entries) {
    return records_zipBlob(entries.concat(read.map(function(one, i) {
      return { path: record.files[i].path, data: one.file, bytes: one.bytes, crc: one.crc };
    })), new Date(record.createdAt));
  });
}

function records_zipBlob(entries, time) {
  var parts = [];
  var directory = [];
  var offset = 0;
  var directoryBytes = 0;
  // A run of little-endian numbers, each given with its size in bytes
  function numbers(list) {
    var view = new DataView(new ArrayBuffer(list.reduce(function(sum, n) { return sum + n[1]; }, 0)));
    var at = 0;
    list.forEach(function(n) {
      if (n[1] === 2) view.setUint16(at, n[0], true); else view.setUint32(at, n[0], true);
      at += n[1];
    });
    return view;
  }
  var dosTime = (time.getUTCHours() << 11) | (time.getUTCMinutes() << 5) | (time.getUTCSeconds() >> 1);
  var dosDate = ((time.getUTCFullYear() - 1980) << 9) | ((time.getUTCMonth() + 1) << 5) | time.getUTCDate();
  entries.forEach(function(entry) {
    var path = new TextEncoder().encode(entry.path);
    // In both headers: version, flags, method 0 (stored), time, date, CRC-32,
    // the two sizes, length of the path, length of the extra field
    var both = numbers([[10, 2], [0, 2], [0, 2], [dosTime, 2], [dosDate, 2], [entry.crc, 4],
      [entry.bytes, 4], [entry.bytes, 4], [path.length, 2], [0, 2]]);
    parts.push(numbers([[0x04034b50, 4]]), both, path, entry.data);
    // Only in the directory: comment length, disk, two attributes, offset
    directory.push(numbers([[0x02014b50, 4], [10, 2]]), both, numbers([[0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]]), path);
    offset += 30 + path.length + entry.bytes;
    directoryBytes += 46 + path.length;
  });
  var end = numbers([[0x06054b50, 4], [0, 2], [0, 2], [entries.length, 2], [entries.length, 2], [directoryBytes, 4], [offset, 4], [0, 2]]);
  return new Blob(parts.concat(directory, end), { type: 'application/zip' });
}

function records_save(blob, name) {
  var link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(function() { URL.revokeObjectURL(link.href); }, 60000);
}

// ---------------------------------------------------------------------------
// Request and answer
// ---------------------------------------------------------------------------

// What stops a record before anything is read, or null.
function records_problem(app, files) {
  var bytes = 0;
  if (!app) return { field: 'app', text: 'Choose what the files are.' };
  if (files.length === 0) return { field: 'files', text: 'Choose at least one file.' };
  if (files.length > RECORDS_MAX_FILES) return { field: 'files', text: 'A record can hold ' + RECORDS_MAX_FILES + ' files.' };
  for (var i = 0; i < files.length; i++) {
    if (files[i].size === 0) return { field: 'files', text: files[i].name + ' is empty.' };
    bytes += files[i].size;
  }
  if (bytes > RECORDS_MAX_BYTES) {
    return { field: 'files', text: 'These files are ' + Math.ceil(bytes / 1048576) + ' MB together. A record can hold ' + RECORDS_MAX_BYTES / 1048576 + ' MB.' };
  }
  return null;
}

// The address in the query of '#/records?page=...' (submit_ownFileLink): '' when there is none, its encoding
// is broken or it isn't http(s). null when the link is not for a web page.
function records_pageFromHash(hash) {
  var m = /[?&]page=([^&]*)/.exec(hash || '');
  if (!m) return null;
  try {
    var url = decodeURIComponent(m[1]);
    return /^https?:/i.test(url) ? url : '';
  } catch (e) {
    return ''; // broken percent-encoding: leave the field empty
  }
}

// All that WRL gets. page: { url, seenAt }, each only when it was typed in.
function records_body(app, read, note, qualified, page, caseId) {
  var body = {
    tool: app,
    files: read.map(function(one) {
      var file = { sha256: one.sha256, bytes: one.bytes };
      if (one.extension) file.extension = one.extension;
      return file;
    })
  };
  if (page && page.url) body.pageUrl = page.url;
  if (page && page.seenAt) body.seenAt = page.seenAt;
  if (note.trim()) body.note = note.trim();
  if (qualified !== null) body.qualifiedTimestamp = qualified;
  if (caseId) body.caseId = caseId;
  return body;
}

function records_errorText(status, data) {
  return (data && data.detail) || 'Could not create the record (HTTP ' + status + '). Try again.';
}

// Hashes the files, has the hashes signed and builds the ZIP.
function records_create(app, files, note, qualified, page, onProgress, caseId) {
  return records_readFiles(files, function(i) {
    onProgress('Reading file ' + (i + 1) + ' of ' + files.length + '\\u2026');
  }).then(function(read) {
    onProgress('Signing\\u2026');
    // WRL asks a timestamp service up to twice before it answers
    return apiFetch('/v1/records', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(records_body(app, read, note, qualified, page, caseId)),
      timeoutMs: 60000
    }).catch(function() {
      throw new Error('No answer from WRL. Look under Your records before you try again: the record can be there.');
    }).then(function(res) {
      return res.json().catch(function() { return null; }).then(function(data) {
        if (res.status !== 201 || !data) throw new Error(records_errorText(res.status, data));
        return records_zip(data, read).then(function(blob) { return { blob: blob, record: data }; });
      });
    });
  });
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

// Whose record it is: someone else can sign in on the same page.
function records_account() {
  return _authMethod === 'session' ? _wrlUser.tenantId : sessionStorage.getItem(AUTH_KEY);
}

function records_beforeUnload(event) {
  event.preventDefault();
  event.returnValue = true; // browsers before 2023
}

function records_askBeforeLeaving(on) {
  if (on) window.addEventListener('beforeunload', records_beforeUnload);
  else window.removeEventListener('beforeunload', records_beforeUnload);
}

function records_el(tag, className, text) {
  var el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

function records_button(text, className) {
  var button = records_el('button', 'btn ' + className, text);
  button.type = 'button';
  return button;
}

function renderRecords() {
  document.title = 'Your files \\u2014 WRL';
  var view = document.getElementById('view');
  view.textContent = '';

  var h1 = records_el('h1', 'captures-heading', 'Your files');
  h1.tabIndex = -1;
  view.appendChild(h1);
  view.appendChild(records_el('p', 'records-intro', 'Show that a file existed today and has not changed since: a screenshot or PDF of a page that WRL can\\'t open, a chat export, or any other file. ' +
    "Your browser works out the file's SHA-256 hash and sends WRL the hash, the size, the file type and what you type in below. " +
    'The file itself stays on your device.'));

  var columns = records_el('div', 'records-columns');
  var top = records_el('section', 'card');
  top.id = 'records-top';
  columns.appendChild(top);

  var box = records_el('section', 'card');
  box.appendChild(records_el('h2', 'settings-section-heading', 'What a record shows'));
  box.appendChild(records_el('p', '', 'These files existed at the time of the timestamp and have not changed since.'));
  box.appendChild(records_el('p', '', 'It does not show who wrote the content, whether it was complete, or whether someone changed it before you recorded it. WRL has not seen the page or the chat.'));
  var check = records_el('a', '', 'How to check a record');
  check.href = RECORDS_DOCS + '#check-a-record';
  sites_docsLink(check);
  box.appendChild(check);
  columns.appendChild(box);
  view.appendChild(columns);

  view.appendChild(records_listSection());
  h1.focus();
}

function mountRecords() {
  if (_recordsDone && _recordsDone.account !== records_account()) {
    _recordsDone = null;
    records_askBeforeLeaving(false);
  }
  _recordsCases = cases_send('GET', '/v1/cases').then(function(result) { return result.ok ? result.data.data : []; });
  records_showTop();
  records_loadList('');
}

// The form, or the record that waits for its download.
function records_showTop() {
  var top = document.getElementById('records-top');
  if (!top) return; // another view is open
  top.textContent = '';
  if (_recordsDone) records_buildDone(top); else records_buildForm(top);
}

function records_buildForm(top) {
  var form = records_el('form', '');
  form.noValidate = true;
  top.setAttribute('aria-label', 'New record');

  function label(text, forId, parent) {
    var el = records_el('label', 'schedule-field-label', text);
    el.htmlFor = forId;
    (parent || form).appendChild(el);
  }
  function hint(text, field, parent) {
    var el = records_el('p', 'sites-hint', text);
    el.id = field.id + '-hint';
    field.setAttribute('aria-describedby', el.id);
    (parent || form).appendChild(el);
  }

  var app = records_el('select', 'input');
  app.id = 'records-app';
  app.required = true;
  app.appendChild(new Option('Choose', ''));
  var chats = document.createElement('optgroup');
  chats.label = 'Chat or message export';
  Object.keys(RECORDS_APPS).forEach(function(value) {
    if (value === 'webpage') app.appendChild(new Option('Web page (screenshot, PDF, HTML)', value));
    else if (value !== 'other') chats.appendChild(new Option(RECORDS_APPS[value], value));
  });
  app.appendChild(chats);
  app.appendChild(new Option('Other files', 'other'));
  label('What are the files?', app.id);
  form.appendChild(app);
  var how = records_el('p', 'sites-hint');
  form.appendChild(how);
  function showChoice() {
    how.textContent = '';
    pageFields.hidden = app.value !== 'webpage';
    if (!app.value || app.value === 'other') return;
    var link = records_el('a', '', app.value === 'webpage' ? 'How to save a web page' : 'How to export from ' + RECORDS_APPS[app.value]);
    link.href = RECORDS_DOCS + '#' + (app.value === 'webpage' ? 'save-a-web-page' : RECORDS_APPS[app.value].toLowerCase().replace(/ /g, '-'));
    how.appendChild(sites_docsLink(link));
  }
  app.addEventListener('change', showChoice);

  // Only for a web page
  var pageFields = records_el('div', '');
  pageFields.id = 'records-page-fields';
  form.appendChild(pageFields);
  var pageUrl = records_el('input', 'input');
  pageUrl.id = 'records-page';
  pageUrl.type = 'url';
  pageUrl.autocomplete = 'off';
  pageUrl.placeholder = 'https://example.com/page';
  label('Address of the page (optional)', pageUrl.id, pageFields);
  pageFields.appendChild(pageUrl);
  var seen = records_el('input', 'input');
  seen.id = 'records-seen';
  seen.type = 'datetime-local';
  label('When you saw it, in your local time (optional)', seen.id, pageFields);
  pageFields.appendChild(seen);
  hint('The address and the time become part of the signed record, as your statement. WRL does not open the page.', seen, pageFields);
  var linked = records_pageFromHash(location.hash);
  if (linked !== null) {
    app.value = 'webpage';
    pageUrl.value = linked;
  }
  showChoice();

  var files = records_el('input', 'input');
  files.id = 'records-files';
  files.type = 'file';
  files.multiple = true;
  files.required = true;
  label('Files', files.id);
  form.appendChild(files);
  hint('Up to 20 files, 500 MB together.', files);

  var note = records_el('input', 'input');
  note.id = 'records-note';
  note.type = 'text';
  note.maxLength = RECORDS_MAX_NOTE;
  note.autocomplete = 'off';
  label('Note (optional)', note.id);
  form.appendChild(note);
  hint('Only your account sees the note. It is not part of the signed record.', note);

  var qualified = qualified_select('records-qualified', null);
  form.appendChild(qualified_row(qualified));
  qualified_loadAccount();

  var errorEl = records_el('div', 'alert alert--error records-error');
  errorEl.setAttribute('role', 'alert');
  errorEl.hidden = true;
  form.appendChild(errorEl);

  var actions = records_el('div', 'records-actions');
  var submit = records_button('Create record', 'btn--primary');
  submit.type = 'submit';
  actions.appendChild(submit);
  var progress = records_el('span', 'records-progress');
  progress.setAttribute('role', 'status');
  actions.appendChild(progress);
  form.appendChild(actions);

  function showError(text, field) {
    errorEl.textContent = text;
    errorEl.hidden = false;
    if (field) {
      field.classList.add('input--error');
      field.setAttribute('aria-invalid', 'true');
    }
    (field || submit).focus();
  }

  form.addEventListener('submit', function(event) {
    event.preventDefault();
    errorEl.hidden = true;
    [app, pageUrl, seen, files].forEach(function(field) {
      field.classList.remove('input--error');
      field.removeAttribute('aria-invalid');
    });
    var chosen = Array.from(files.files);
    var problem = records_problem(app.value, chosen);
    if (problem) return showError(problem.text, problem.field === 'app' ? app : files);
    var page = null;
    if (app.value === 'webpage') {
      page = { url: pageUrl.value.trim() ? safeUrl(pageUrl.value.trim()) : '', seenAt: '' };
      if (page.url === null) return showError('Enter the address of the page, for example https://example.com/page, or leave it empty.', pageUrl);
      if (seen.value) {
        var time = new Date(seen.value);
        if (isNaN(time) || time > Date.now()) return showError('Enter a time in the past, or leave it empty.', seen);
        page.seenAt = time.toISOString();
      }
    }

    var account = records_account();
    submit.disabled = true;
    records_askBeforeLeaving(true);
    records_create(app.value, chosen, note.value, qualified_fromValue(qualified.value), page, function(text) {
      progress.textContent = text;
    }, cases_chosen('records-case')).then(function(done) {
      _recordsDone = { account: account, blob: done.blob, record: done.record };
      records_showTop();
    }).catch(function(err) {
      records_askBeforeLeaving(false);
      submit.disabled = false;
      progress.textContent = '';
      showError(err.message);
    }).then(function() {
      records_loadList('');
    });
  });

  top.appendChild(form);
  records_offerCases();
}

// The choice of a case, for an account that has cases. '#/records?case=...'
// names one, which goes in at once so that a quick record goes into it too.
function records_offerCases() {
  var wanted = cases_fromHash();
  if (wanted) cases_addSelect('records-case', [{ id: wanted, name: 'The case you came from' }], wanted);
  _recordsCases.then(function(cases) {
    if (!document.getElementById('records-qualified')) return; // another view is open, or the record is made
    var known = cases.some(function(record) { return record.id === wanted; });
    if (cases.length === 0 && !wanted) return;
    cases_addSelect('records-case', cases, known ? wanted : null);
    if (wanted && !known) {
      document.getElementById('records-case').parentNode.appendChild(records_el('span', 'sites-hint', 'Case not found. The record goes into no case.'));
    }
  });
}

function records_buildDone(top) {
  var done = _recordsDone;
  top.removeAttribute('aria-label');
  var heading = records_el('h2', 'records-done-heading', 'Record created');
  heading.tabIndex = -1;
  top.appendChild(heading);
  top.appendChild(records_el('p', '', "Download the record now. It holds your files, WRL's signature and the timestamp. WRL has no copy of your files."));
  if (done.record.cases.length > 0) top.appendChild(records_casesLine(done.record.cases));
  if (done.record.qualifiedTimestampStatus === 'failed') {
    top.appendChild(records_el('p', 'alert alert--warning', 'The record has the standard timestamp, but no qualified one (eIDAS): that service did not answer. It is not billed.'));
  }

  var actions = records_el('div', 'records-actions');
  var download = records_button('Download record (ZIP)', 'btn--primary');
  // Offered after the download, since it drops the ZIP
  var another = records_button('New record', 'btn--ghost');
  another.hidden = true;
  download.addEventListener('click', function() {
    records_save(done.blob, 'wrl-record-' + done.record.id + '.zip');
    records_askBeforeLeaving(false);
    another.hidden = false;
  });
  another.addEventListener('click', function() {
    _recordsDone = null;
    records_showTop();
    document.getElementById('records-app').focus();
  });
  actions.appendChild(download);
  actions.appendChild(another);
  top.appendChild(actions);
  heading.focus();
}

// ---------------------------------------------------------------------------
// Your records
// ---------------------------------------------------------------------------

function records_listSection() {
  var section = records_el('section', 'records-list');
  section.setAttribute('aria-labelledby', 'records-list-heading');
  var heading = records_el('h2', 'settings-section-heading', 'Your records');
  heading.id = 'records-list-heading';
  heading.tabIndex = -1;
  section.appendChild(heading);

  var status = records_el('p', 'records-list-status', 'Loading\\u2026');
  status.id = 'records-list-status';
  status.setAttribute('role', 'status');
  section.appendChild(status);

  var filled = records_el('div', '');
  filled.id = 'records-list-filled';
  filled.hidden = true;
  var hint = records_el('p', 'sites-hint', 'Signature files: a small ZIP without your files. Use it to show the time and the hashes to someone who may not see the files, or to rebuild a lost record.');
  hint.id = 'records-signature-hint';
  filled.appendChild(hint);
  var table = records_el('table', 'table records-table');
  table.setAttribute('aria-labelledby', heading.id);
  var head = table.createTHead().insertRow();
  ['Created (UTC)', 'What', 'Files', 'Size', 'Note'].forEach(function(text) {
    var th = records_el('th', '', text);
    th.scope = 'col';
    head.appendChild(th);
  });
  var actions = head.appendChild(records_el('th', ''));
  actions.scope = 'col';
  actions.appendChild(records_el('span', 'sr-only', 'Actions'));
  var body = table.createTBody();
  body.id = 'records-list-body';
  filled.appendChild(table);
  var more = records_button('Load more', 'btn--ghost btn--sm sites-more');
  more.id = 'records-list-more';
  more.addEventListener('click', function() { records_loadList(more.dataset.next); });
  filled.appendChild(more);
  section.appendChild(filled);
  return section;
}

function records_listStatus(text) {
  var status = document.getElementById('records-list-status');
  if (status) status.textContent = text;
}

// The first page (cursor '') replaces the list, a later one goes under it.
function records_loadList(cursor) {
  var body = document.getElementById('records-list-body');
  if (!body) return; // another view is open
  var more = document.getElementById('records-list-more');
  more.disabled = true;
  Promise.all([apiFetch('/v1/records' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : '')).then(function(res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }), _recordsCases]).then(function(loaded) {
    var page = loaded[0];
    if (!cursor) body.textContent = '';
    page.data.forEach(function(record) { body.appendChild(records_row(record, loaded[1])); });
    more.dataset.next = page.next || '';
    more.hidden = !page.next;
    more.disabled = false;
    records_showCount('');
  }).catch(function(err) {
    more.disabled = false;
    records_listStatus('Could not load your records (' + err.message + '). Reload the page to try again.');
  });
}

function records_showCount(text) {
  var empty = document.getElementById('records-list-body').rows.length === 0;
  document.getElementById('records-list-filled').hidden = empty;
  records_listStatus((text + (empty ? ' No records yet.' : '')).trim());
}

// 'In the case NASA on X, item 2', with a link to each case
function records_casesLine(cases) {
  var line = records_el('div', 'records-cases', cases.length === 1 ? 'In the case ' : 'In the cases ');
  cases.forEach(function(held, i) {
    if (i) line.appendChild(document.createTextNode('; '));
    line.appendChild(cases_link(cases_hash(held.id), held.name, 'cases-wrap'));
    line.appendChild(document.createTextNode(', item ' + held.itemNo));
  });
  return line;
}

// What a deletion does to the cases of a record, '' when it is in none.
function records_leavesCases(cases) {
  if (cases.length === 0) return '';
  return 'It is ' + cases.map(function(held) { return 'item ' + held.itemNo + ' of the case \u201c' + held.name + '\u201d'; }).join(' and ') +
    (cases.length === 1 ? ' and leaves the case too, with its note there. ' : ' and leaves the cases too, with its notes there. ');
}

// 'Add to case' in the row of a record. replace() gets the record as it is then.
function records_addToCase(record, cases, which, replace) {
  var others = cases.filter(function(one) { return !record.cases.some(function(held) { return held.id === one.id; }); });
  if (others.length === 0) return null;
  var box = records_el('div', 'records-add-case');
  var open = records_button('Add to case', 'btn--ghost btn--sm');
  open.setAttribute('aria-label', 'Add to case' + which);
  box.appendChild(open);
  open.addEventListener('click', function() {
    open.hidden = true;
    var select = records_el('select', 'input cases-select');
    select.setAttribute('aria-label', 'Case for the record' + which);
    others.forEach(function(one) { select.appendChild(new Option(one.name, one.id)); });
    select.value = others[0].id;
    var add = records_button('Add', 'btn--primary btn--sm');
    var cancel = records_button('Cancel', 'btn--ghost btn--sm');
    var parts = [select, add, cancel];
    parts.forEach(function(part) { box.appendChild(part); });
    select.focus();
    function close() {
      parts.forEach(function(part) { part.remove(); });
      open.hidden = false;
      open.focus();
    }
    cancel.addEventListener('click', close);
    add.addEventListener('click', function() {
      add.disabled = cancel.disabled = true;
      records_listStatus('');
      cases_send('POST', '/v1/cases/' + select.value + '/records', { recordIds: [record.id] }).then(function(result) {
        if (!result.ok || result.data.notFound.length > 0) {
          records_listStatus(result.ok ? 'This record is gone. Reload the page.' : cases_detailOf(result, 'The record was not added. Try again.'));
          close();
          return;
        }
        // The item number is in the record
        cases_send('GET', '/v1/records/' + record.id).then(function(fresh) {
          replace(fresh.ok ? fresh.data : record);
          records_listStatus('Record added to the case.');
          document.getElementById('records-list-heading').focus();
        });
      });
    });
  });
  return box;
}

function records_row(record, cases) {
  var row = document.createElement('tr');
  var created = record.createdAt.slice(0, 16).replace('T', ' ');
  var bytes = record.files.reduce(function(sum, file) { return sum + file.bytes; }, 0);
  var app = RECORDS_APPS[record.tool];
  [['Created (UTC)', created], ['What', app], ['Files', String(record.files.length)], ['Size', formatBytes(bytes)], ['Note', record.note || '']].forEach(function(cell) {
    var td = row.insertCell();
    td.dataset.label = cell[0];
    td.textContent = cell[1];
  });
  if (record.pageUrl) row.cells[1].appendChild(records_el('div', 'records-page-url', record.pageUrl));
  if (record.cases.length > 0) row.cells[1].appendChild(records_casesLine(record.cases));
  var which = ', ' + app + ', ' + created;

  var cell = row.insertCell();
  cell.className = 'records-row-actions';
  var signature = records_button('Signature files', 'btn--ghost btn--sm');
  signature.setAttribute('aria-label', 'Signature files' + which);
  signature.setAttribute('aria-describedby', 'records-signature-hint');
  signature.addEventListener('click', function() {
    signature.disabled = true;
    records_listStatus('');
    apiFetch('/v1/records/' + record.id + '/bundle').then(function(res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.blob();
    }).then(function(blob) {
      records_save(blob, 'wrl-record-' + record.id + '-signature-files.zip');
    }).catch(function(err) {
      records_listStatus('Could not download the signature files (' + err.message + '). Try again.');
    }).then(function() {
      signature.disabled = false;
      signature.focus();
    });
  });
  var remove = records_button('Delete', 'btn--ghost btn--sm');
  remove.setAttribute('aria-label', 'Delete' + which);
  var addToCase = records_addToCase(record, cases, which, function(fresh) { row.replaceWith(records_row(fresh, cases)); });
  if (addToCase) row.cells[1].appendChild(addToCase);
  cell.appendChild(signature);
  cell.appendChild(remove);

  var ask = records_el('div', 'records-confirm');
  ask.setAttribute('role', 'group');
  ask.setAttribute('aria-label', 'Delete record' + which);
  var question = records_el('p', '', 'Delete this record? ' + records_leavesCases(record.cases) + 'WRL deletes its copy. A record you have already downloaded can still be checked.');
  question.id = 'records-question-' + record.id;
  ask.appendChild(question);
  var confirmBtn = records_button('Delete record', 'btn--primary btn--sm');
  var cancel = records_button('Cancel', 'btn--ghost btn--sm');
  cancel.setAttribute('aria-describedby', question.id);
  ask.appendChild(confirmBtn);
  ask.appendChild(cancel);
  ask.hidden = true;
  cell.appendChild(ask);

  function asking(on) {
    ask.hidden = !on;
    signature.hidden = remove.hidden = on;
    if (addToCase) addToCase.hidden = on;
    (on ? cancel : remove).focus();
  }
  remove.addEventListener('click', function() { asking(true); });
  cancel.addEventListener('click', function() { asking(false); });
  confirmBtn.addEventListener('click', function() {
    confirmBtn.disabled = cancel.disabled = true;
    apiFetch('/v1/records/' + record.id, { method: 'DELETE' }).then(function(res) {
      // 404: deleted elsewhere, so it is gone as asked
      if (!res.ok && res.status !== 404) throw new Error('HTTP ' + res.status);
      row.remove();
      records_showCount('Record deleted.');
      document.getElementById('records-list-heading').focus();
    }).catch(function(err) {
      confirmBtn.disabled = cancel.disabled = false;
      records_listStatus('Could not delete the record (' + err.message + '). Try again.');
      asking(false);
    });
  });
  return row;
}
`;
