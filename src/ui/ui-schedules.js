// tva
// Schedule management view for WRL.
// Exports a JS string constant for inline use in the HTML shell.

export const SCHEDULES_JS = `
// ---------------------------------------------------------------------------
// Schedules module state
// ---------------------------------------------------------------------------

var _schedulesLiveEl = null;
var _schedules = [];
var _scheduleLimit = 10;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function schedulesAnnounce(message) {
  if (!_schedulesLiveEl) return;
  _schedulesLiveEl.textContent = '';
  setTimeout(function() { _schedulesLiveEl.textContent = message; }, 50);
}

var CRON_LABELS = {
  '0 * * * *': 'Every hour',
  '0 */6 * * *': 'Every 6 hours',
  '0 */12 * * *': 'Every 12 hours',
  '0 0 * * *': 'Daily at midnight UTC',
  '0 0 * * 1': 'Weekly on Monday',
};

function cronToLabel(cron) {
  return CRON_LABELS[cron] || cron || '';
}

// Returns the next approximate run time as a human string.
// Lightweight preview only -- not a full cron parser.
// Preset crons return a description; custom returns the raw expression.
function cronNextPreview(cron) {
  if (!cron) return '';
  if (CRON_LABELS[cron]) return 'Next: ' + CRON_LABELS[cron].toLowerCase();
  return 'Custom expression: ' + cron;
}

// Link that opens this view with the create form's URL filled in: the schedule
// nudge on capture pages and in the captures list. Null for non-http(s) URLs.
function scheduleNudgeHref(url) {
  if (!/^https?:/i.test(url || '')) return null;
  return '#/schedules?url=' + encodeURIComponent(url);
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

// Next run column. A paused schedule has no next run: resuming picks a new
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
      hour: '2-digit', minute: '2-digit',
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
function scheduleUrlLines(text) {
  return (text || '').split(/\\r?\\n/).map(function(line) { return line.trim(); })
    .filter(function(line) { return line !== ''; });
}

// The URL part of a schedule body: url for one line, urls for a watch list.
function scheduleUrlFields(lines) {
  return lines.length === 1 ? { url: lines[0] } : { urls: lines };
}

// The PATCH body for an edit: only fields whose trimmed value differs from the
// schedule. An empty name is left out, since the API needs 1-128 characters.
// values.url holds the URL field's text, one URL per line (backlog #59);
// values.qualifiedTimestamp is true, false or null for the account setting.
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

  // URL input
  var urlLabel = document.createElement('label');
  urlLabel.htmlFor = 'schedule-url';
  urlLabel.className = 'schedule-field-label';
  urlLabel.textContent = 'URLs to capture, one per line (up to 100)';
  form.appendChild(urlLabel);

  var urlInput = document.createElement('textarea');
  urlInput.id = 'schedule-url';
  urlInput.className = 'input schedule-url-input';
  urlInput.rows = 1;
  urlInput.placeholder = 'https://example.com';
  urlInput.autocomplete = 'url';
  urlInput.required = true;
  var hashQuery = (location.hash || '').split('?')[1];
  urlInput.value = schedulePrefillUrl(hashQuery ? '?' + hashQuery : '');
  form.appendChild(urlInput);

  // Frequency select
  var freqLabel = document.createElement('label');
  freqLabel.htmlFor = 'schedule-freq';
  freqLabel.className = 'schedule-field-label';
  freqLabel.textContent = 'Capture frequency';
  form.appendChild(freqLabel);

  var freqSelect = document.createElement('select');
  freqSelect.id = 'schedule-freq';
  freqSelect.className = 'input';

  var freqOptions = [
    { label: 'Every hour',            value: '0 * * * *' },
    { label: 'Every 6 hours',         value: '0 */6 * * *' },
    { label: 'Every 12 hours',        value: '0 */12 * * *' },
    { label: 'Daily at midnight UTC', value: '0 0 * * *' },
    { label: 'Weekly on Monday',      value: '0 0 * * 1' },
    { label: 'Custom...',             value: '__custom__' },
  ];

  for (var i = 0; i < freqOptions.length; i++) {
    var opt = document.createElement('option');
    opt.value = freqOptions[i].value;
    opt.textContent = freqOptions[i].label;
    freqSelect.appendChild(opt);
  }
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
  customCronHint.textContent = '5-field cron, e.g. 0 8 * * 1-5. Minimum interval: 1 hour.';
  customCronWrap.appendChild(customCronHint);

  form.appendChild(customCronWrap);

  // "Next capture" preview
  var previewEl = document.createElement('p');
  previewEl.id = 'schedule-next-preview';
  previewEl.className = 'schedule-form-preview';
  previewEl.setAttribute('aria-live', 'polite');
  previewEl.textContent = cronNextPreview(freqSelect.value);
  form.appendChild(previewEl);

  // Name input
  var nameLabel = document.createElement('label');
  nameLabel.htmlFor = 'schedule-name';
  nameLabel.className = 'schedule-field-label';
  nameLabel.textContent = 'Schedule name';
  form.appendChild(nameLabel);

  var nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.id = 'schedule-name';
  nameInput.className = 'input';
  nameInput.placeholder = 'e.g. Daily homepage check';
  nameInput.required = true;
  nameInput.maxLength = 128;
  form.appendChild(nameInput);

  // Qualified timestamp choice
  var qualifiedLabel = document.createElement('label');
  qualifiedLabel.htmlFor = 'schedule-qualified';
  qualifiedLabel.className = 'schedule-field-label';
  qualifiedLabel.textContent = QUALIFIED_LABEL;
  form.appendChild(qualifiedLabel);

  var qualifiedSelect = qualified_select('schedule-qualified', null);
  qualifiedSelect.setAttribute('aria-describedby', 'schedule-qualified-price');
  form.appendChild(qualifiedSelect);

  var qualifiedPrice = document.createElement('p');
  qualifiedPrice.id = 'schedule-qualified-price';
  qualifiedPrice.className = 'schedule-form-preview';
  qualifiedPrice.textContent = QUALIFIED_PRICE;
  form.appendChild(qualifiedPrice);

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
  createBtn.textContent = 'Create Schedule';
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
  form._freqSelect = freqSelect;
  form._customCronWrap = customCronWrap;
  form._customCronInput = customCronInput;
  form._previewEl = previewEl;
  form._nameInput = nameInput;
  form._qualifiedSelect = qualifiedSelect;
  form._statusEl = statusEl;
  form._formErrorEl = formErrorEl;
  form._createBtn = createBtn;
  form._limitEl = limitEl;
  form._listEl = listEl;

  h1.focus();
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
  var scheduleUrls = schedule.urls || (schedule.url ? [schedule.url] : []);
  urlCell.title = scheduleUrls.join('\\n');

  var urlText = document.createElement('span');
  urlText.className = 'schedule-url-text';
  urlText.textContent = (schedule.url || '(no URL)') +
    (scheduleUrls.length > 1 ? ' and ' + (scheduleUrls.length - 1) + ' more' : '');
  urlCell.appendChild(urlText);

  if (schedule.name) {
    var nameText = document.createElement('span');
    nameText.className = 'schedule-name-text';
    nameText.textContent = schedule.name;
    urlCell.appendChild(nameText);
  }

  // Status and change badges sit under the URL so the action buttons fit on one line
  var badges = document.createElement('span');
  badges.className = 'schedule-badges';
  urlCell.appendChild(badges);

  row.appendChild(urlCell);

  // Frequency cell
  var freqCell = document.createElement('span');
  freqCell.className = 'schedule-col-freq';
  freqCell.textContent = cronToLabel(schedule.cron);
  row.appendChild(freqCell);

  // Next run cell
  var nextCell = document.createElement('span');
  nextCell.className = 'schedule-col-next';
  nextCell.textContent = scheduleNextRunText(schedule);
  row.appendChild(nextCell);

  // Actions cell
  var actionsCell = document.createElement('div');
  actionsCell.className = 'schedule-col-actions schedule-actions';

  // Status badge
  badges.appendChild(scheduleStatusBadge(schedule));

  // Change badge: shown when schedule carries changeSummary from last capture
  if (schedule.changeSummary && schedule.lastCaptureId) {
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
  viewLink.href = '#/captures?schedule=' + encodeURIComponent(schedule.id || '');
  viewLink.textContent = 'Captures';
  viewLink.setAttribute('aria-label', 'View captures made by the schedule for ' + (schedule.url || 'this URL'));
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
  var nameInput = editField('Name', schedule.name, 'Optional');
  var editUrls = schedule.urls || (schedule.url ? [schedule.url] : []);
  var urlInput = editField('URLs, one per line', editUrls.join('\\n'), 'https://', Math.min(Math.max(editUrls.length, 1), 8));
  var cronInput = editField('Cron (UTC, at most hourly)', schedule.cron, '0 * * * *');
  var editQualified = qualified_select('edit-qualified-' + (schedule.id || ''), schedule.qualifiedTimestamp);
  editForm.appendChild(qualified_row(editQualified));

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
  });
  cancelEditBtn.addEventListener('click', closeEdit);
  editForm.addEventListener('submit', function(e) {
    e.preventDefault();
    var body = scheduleUpdateBody(schedule, { name: nameInput.value, url: urlInput.value, cron: cronInput.value, qualifiedTimestamp: qualified_fromValue(editQualified.value) });
    if (Object.keys(body).length === 0) { closeEdit(); return; }
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';
    editError.textContent = '';
    patchSchedule(schedule.id || '', body).then(function(result) {
      if (result.ok) {
        var fresh = replaceScheduleRow(row, result.schedule, listEl);
        var freshEdit = fresh.querySelector('.schedule-edit-btn');
        if (freshEdit) freshEdit.focus();
        schedulesAnnounce('Schedule updated.');
        return;
      }
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save';
      editError.textContent = result.message;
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

        schedulesAnnounce('Schedule deleted.');
        return;
      }

      // Error response
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Delete';
      cancelBtn.disabled = false;
      schedulesAnnounce('Could not delete schedule (HTTP ' + res.status + '). Try again.');
    }).catch(function() {
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Delete';
      cancelBtn.disabled = false;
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
// updateScheduleCount -- update the "N of M schedules" indicator
// ---------------------------------------------------------------------------

function updateScheduleCount() {
  var limitEl = document.getElementById('schedule-limit');
  if (!limitEl) return;
  limitEl.textContent = _schedules.length + ' of ' + _scheduleLimit + ' schedules';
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

// ---------------------------------------------------------------------------
// mountSchedules() -- wire events and fetch data
// ---------------------------------------------------------------------------

function mountSchedules() {
  var form = document.getElementById('schedule-create-form');
  if (!form) return;

  var listEl = form._listEl;
  qualified_loadAccount();

  // Fetch existing schedules
  apiFetch('/v1/schedules').then(function(res) {
    if (!res) return; // 401 handled

    if (!res.ok) {
      schedulesAnnounce('Could not load schedules.');
      return;
    }

    return res.json().then(function(body) {
      _schedules = (body && body.data) ? body.data : (Array.isArray(body) ? body : []);
      _scheduleLimit = (body && body.limit) ? body.limit : _scheduleLimit;

      populateScheduleList(listEl, _schedules);
      updateScheduleCount();
    });
  }).catch(function() {
    schedulesAnnounce('Connection failed loading schedules. Check your network.');
    var errEl = document.createElement('p');
    errEl.className = 'capture-load-error';
    errEl.textContent = 'Could not load schedules. Check your connection.';
    listEl.appendChild(errEl);
  });

  // Wire frequency select: show/hide custom input, update preview
  form._freqSelect.addEventListener('change', function() {
    var isCustom = form._freqSelect.value === '__custom__';
    form._customCronWrap.style.display = isCustom ? '' : 'none';

    if (isCustom) {
      form._customCronInput.required = true;
      form._previewEl.textContent = 'Enter your cron expression above.';
    } else {
      form._customCronInput.required = false;
      form._previewEl.textContent = cronNextPreview(form._freqSelect.value);
    }
  });

  form._customCronInput.addEventListener('input', function() {
    var val = form._customCronInput.value.trim();
    form._previewEl.textContent = val ? cronNextPreview(val) : 'Enter your cron expression above.';
  });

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
  var freqSelect = form._freqSelect;
  var customCronInput = form._customCronInput;
  var nameInput = form._nameInput;
  var statusEl = form._statusEl;
  var formErrorEl = form._formErrorEl;
  var createBtn = form._createBtn;
  var listEl = form._listEl;

  // Clear previous error
  formErrorEl.style.display = 'none';
  formErrorEl.textContent = '';
  statusEl.textContent = '';

  // Validate the URLs, one per line
  var urlLines = scheduleUrlLines(urlInput.value);
  if (urlLines.length === 0) {
    formErrorEl.textContent = 'URL is required.';
    formErrorEl.style.display = '';
    urlInput.focus();
    return;
  }
  if (urlLines.length > 100) {
    formErrorEl.textContent = 'A schedule can capture up to 100 URLs; this list has ' + urlLines.length + '.';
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

  // Determine cron expression
  var cron;
  if (freqSelect.value === '__custom__') {
    cron = customCronInput.value.trim();
    if (!cron) {
      formErrorEl.textContent = 'Custom cron expression is required.';
      formErrorEl.style.display = '';
      customCronInput.focus();
      return;
    }
  } else {
    cron = freqSelect.value;
  }

  // Validate name
  var name = nameInput.value.trim();
  if (!name) {
    formErrorEl.textContent = 'Schedule name is required.';
    formErrorEl.style.display = '';
    nameInput.focus();
    return;
  }

  // Check schedule limit
  if (_schedules.length >= _scheduleLimit) {
    formErrorEl.textContent = 'Schedule limit reached (' + _scheduleLimit + '). Delete an existing schedule first.';
    formErrorEl.style.display = '';
    return;
  }

  var createBody = Object.assign(scheduleUrlFields(urlLines), { cron: cron, name: name });
  var qualified = qualified_fromValue(form._qualifiedSelect.value);
  if (qualified !== null) createBody.qualifiedTimestamp = qualified;

  createBtn.disabled = true;
  createBtn.textContent = 'Creating...';

  apiFetch('/v1/schedules', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(createBody),
  }).then(function(res) {
    if (!res) {
      createBtn.disabled = false;
      createBtn.textContent = 'Create Schedule';
      return;
    }

    createBtn.disabled = false;
    createBtn.textContent = 'Create Schedule';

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
        urlInput.value = '';
        nameInput.value = '';
        freqSelect.selectedIndex = 0;
        form._qualifiedSelect.value = 'account';
        form._customCronWrap.style.display = 'none';
        customCronInput.value = '';
        form._previewEl.textContent = cronNextPreview(freqSelect.value);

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
        detail = 'Schedule limit reached. Delete an existing schedule first.';
      } else if (res.status === 400) {
        detail = (data && data.detail) ? data.detail : 'Invalid schedule data. Check the URL and cron expression.';
      } else {
        detail = (data && data.detail) ? data.detail : 'Could not create schedule (HTTP ' + res.status + ').';
      }
      formErrorEl.textContent = detail.length > 200 ? detail.slice(0, 200) + '...' : detail;
      formErrorEl.style.display = '';
    }).catch(function() {
      formErrorEl.textContent = 'Could not create schedule (HTTP ' + res.status + ').';
      formErrorEl.style.display = '';
    });
  }).catch(function() {
    createBtn.disabled = false;
    createBtn.textContent = 'Create Schedule';
    formErrorEl.textContent = 'Connection failed. Check your network.';
    formErrorEl.style.display = '';
  });
}
`;
