// tva
/**
 * Leaving WRL (phase 0356): "Download everything" and "Delete account" at the end
 * of Settings, and a notice on every page while the 30 days run.
 *
 * Exports a JS string that ui-shell.js puts into the one script of the dashboard,
 * where all functions share a scope: everything here starts with leave_.
 *
 * Tests: test/ui-leave.test.js
 */

export const LEAVE_JS = `

// The address the email about the deletion went to, until the page is loaded again
var _leaveEmailTo = null;
// The account was kept a moment ago
var _leaveKept = false;

// ---------------------------------------------------------------------------
// The notice, under the navigation of every page. Null when there is nothing to say.
// ---------------------------------------------------------------------------

function leave_banner() {
  var kept = _leaveKept;
  _leaveKept = false;
  if (!kept && !(_wrlUser && _wrlUser.deletesAt)) return null;
  var banner = cases_el('div', 'alert leave-banner ' + (kept ? 'alert--success' : 'alert--warning'));
  banner.id = 'leave-banner';
  banner.tabIndex = -1;
  if (kept) {
    banner.textContent = 'You keep the account. Captures and schedules work again.';
    return banner;
  }
  banner.appendChild(cases_el('p', '', 'WRL deletes this account on ' + sites_formatDate(_wrlUser.deletesAt) +
    '. Until then you can download everything, but WRL makes no new captures.' + (_leaveEmailTo ? ' WRL sent the date to ' + _leaveEmailTo + '.' : '')));
  var problem = cases_el('p', 'leave-problem');
  problem.setAttribute('role', 'alert');
  var keep = cases_button('Keep account', 'btn--primary btn--sm', function() {
    keep.disabled = true;
    problem.textContent = '';
    cases_send('DELETE', '/v1/account/deletion').then(function(result) {
      keep.disabled = false;
      if (!result.ok) {
        problem.textContent = cases_detailOf(result, 'This did not work. Try again.');
        return;
      }
      delete _wrlUser.deletesAt;
      _leaveEmailTo = null;
      _leaveKept = true;
      leave_showChange();
    });
  });
  banner.appendChild(keep);
  banner.appendChild(cases_link('#/settings', 'Download everything'));
  banner.appendChild(problem);
  return banner;
}

// Draws the page again, and starts at what is new
function leave_showChange() {
  renderAppShell();
  document.getElementById('leave-banner').focus();
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

function leave_settings(view) {
  view.appendChild(leave_downloadSection());
  // Asked already: the notice at the top has the date and the way back
  if (!_wrlUser.deletesAt) view.appendChild(leave_deleteSection());
}

function leave_section(id, title) {
  var section = cases_el('section', 'settings-section card leave-section');
  section.setAttribute('aria-labelledby', id);
  var heading = cases_el('h2', 'settings-section-heading', title);
  heading.id = id;
  section.appendChild(heading);
  return section;
}

// A plain link, so the browser writes the file to disk
function leave_downloads(files) {
  var list = cases_el('ul', 'cases-files');
  files.forEach(function(file) {
    var row = cases_el('li');
    var link = cases_link(file[0], file[1]);
    link.setAttribute('download', '');
    row.appendChild(link);
    list.appendChild(row);
  });
  return list;
}

function leave_downloadSection() {
  var section = leave_section('leave-download-heading', 'Download everything');
  section.appendChild(cases_el('p', '', 'The lists have the address, the time and the hashes of every capture.'));
  section.appendChild(leave_downloads([
    ['/v1/account/export/list.csv', 'List of captures (CSV)'],
    ['/v1/account/export/list.json', 'List of captures, cases with your notes, and file records (JSON)'],
  ]));
  var box = cases_el('div');
  var problem = cases_el('p', 'leave-problem');
  problem.setAttribute('role', 'alert');
  var show = cases_button('Show signed files', 'btn--ghost', function() {
    show.disabled = true;
    problem.textContent = '';
    cases_send('GET', '/v1/account/export').then(function(result) {
      show.disabled = false;
      if (!result.ok) {
        problem.textContent = 'WRL could not list the files. Try again.';
        return;
      }
      show.hidden = true;
      leave_showParts(box, result.data);
    });
  });
  section.appendChild(show);
  section.appendChild(box);
  section.appendChild(problem);
  return section;
}

function leave_showParts(box, plan) {
  var count = plan.parts.length;
  var intro = cases_el('p', '', count === 0 ? 'This account has no signed files yet.'
    : 'The signed files (WACZ) of this account, ' + formatBytes(plan.bytes) + (count > 1 ? ' in ' + count + ' files.' : '.'));
  intro.tabIndex = -1;
  box.appendChild(intro);
  if (count === 0) {
    intro.focus();
    return;
  }
  var list = leave_downloads(plan.parts.map(function(part) { return [part.url, leave_partLabel(part)]; }));
  box.appendChild(list);
  if (plan.fileRecords) {
    box.appendChild(cases_el('p', 'sites-hint', 'WRL has no copy of your own files, so ' + (count > 1 ? 'the last file' : 'the download') +
      ' holds only their signature files.'));
  }
  box.appendChild(cases_el('p', 'sites-hint', 'If a download stops, start that file again.'));
  list.querySelector('a').focus();
}

// 'Items 1 to 500, May 3, 2026 to Nov 1, 2026 (498 MB)'
function leave_partLabel(part) {
  var from = sites_formatDate(part.firstAt);
  var to = sites_formatDate(part.lastAt);
  return (part.from === part.to ? 'Item ' + part.from : 'Items ' + part.from + ' to ' + part.to) +
    (from ? ', ' + (from === to ? from : from + ' to ' + to) : '') + ' (' + formatBytes(part.bytes) + ')';
}

function leave_deleteSection() {
  var section = leave_section('leave-delete-heading', 'Delete account');
  section.appendChild(cases_el('p', '', 'WRL deletes the account 30 days after you ask for it.'));
  var open = cases_button('Delete account', 'btn--ghost', function() { asking(true); });
  section.appendChild(open);

  var name = _wrlUser.githubLogin || _wrlUser.email;
  var form = cases_el('form');
  form.hidden = true;
  form.setAttribute('aria-labelledby', 'leave-delete-heading');
  var what = cases_el('ul', 'leave-what');
  [
    'WRL makes no new captures from now on, and your schedules stop.',
    'For 30 days you can sign in, download everything, and take this back. Your API keys still read.',
    'After that WRL deletes the account with all captures, cases, file records and API keys. Links you gave to others stop working. This can\\u2019t be undone.',
  ].forEach(function(text) { what.appendChild(cases_el('li', '', text)); });
  form.appendChild(what);
  var field = cases_el('div', 'sites-field');
  var label = cases_el('label', '', 'Type ' + name + ' to confirm');
  label.htmlFor = 'leave-confirm';
  field.appendChild(label);
  var input = cases_el('input', 'input');
  input.id = 'leave-confirm';
  input.type = 'text';
  input.autocomplete = 'off';
  input.setAttribute('autocapitalize', 'none');
  input.setAttribute('spellcheck', 'false');
  input.setAttribute('aria-describedby', 'leave-problem');
  field.appendChild(input);
  form.appendChild(field);
  var confirm = cases_button('Delete in 30 days', 'btn--primary', send);
  form.appendChild(confirm);
  form.appendChild(cases_button('Cancel', 'btn--ghost', function() { asking(false); }));
  var problem = cases_el('p', 'leave-problem');
  problem.id = 'leave-problem';
  problem.setAttribute('role', 'alert');
  form.appendChild(problem);
  // Enter in the field
  form.addEventListener('submit', function(event) {
    event.preventDefault();
    send();
  });
  section.appendChild(form);

  function asking(on) {
    form.hidden = !on;
    open.hidden = on;
    input.value = '';
    problem.textContent = '';
    (on ? input : open).focus();
  }

  function send() {
    if (confirm.disabled) return;
    var typed = input.value.trim();
    problem.textContent = '';
    if (typed.toLowerCase() !== name.toLowerCase()) {
      problem.textContent = 'Type ' + name + ' to confirm.';
      input.focus();
      return;
    }
    confirm.disabled = true;
    cases_send('POST', '/v1/account/deletion', { confirm: typed }).then(function(result) {
      confirm.disabled = false;
      if (!result.ok) {
        problem.textContent = 'The account was not deleted. ' + cases_detailOf(result, 'Try again.');
        return;
      }
      _wrlUser.deletesAt = result.data.deletesAt;
      _leaveEmailTo = result.data.emailTo;
      leave_showChange();
    });
  }
  return section;
}
`;
