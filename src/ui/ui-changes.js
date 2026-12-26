// tva
// Change notifications in the dashboard (phase 0311): the choice "Email me when a
// page changes" in the schedule form, the settings of a site and the history of a
// page, and the list of all settings on the Notifications page. A setting is called
// a watch here, as in src/change-watches.js.
// Exports a JS string constant for inline use in the HTML shell.

export const CHANGES_JS = `
var CHANGES_CHOICES = [
  { email: 'off', name: 'Off', label: 'Off' },
  { email: 'weekly', name: 'Once a week', label: 'Once a week, on Monday, also when nothing changed' },
  { email: 'daily', name: 'Once a day', label: 'Once a day, all changes in one email' },
  { email: 'immediate', name: 'As it happens', label: 'As it happens, at most one email an hour' },
];
// Changed in each of so many captures: time to ignore a part of the page
var CHANGES_RESTLESS = 5;

// What keeps the emails from the account, as the API last said
var _changesBlocked = null;

function changes_name(email) {
  return CHANGES_CHOICES.filter(function(choice) { return choice.email === email; })[0].name;
}

function changes_howOften(email) {
  return changes_name(email).toLowerCase();
}

// The body for the API, or { error } for the form. The rules are hidden with Off,
// so they stay as they are.
function changes_body(values) {
  if (values.email === 'off') return { body: { email: 'off' } };
  var minWords = Number(values.minWords.trim() || 0);
  if (!(minWords >= 1 && minWords <= 10000 && Math.floor(minWords) === minWords)) {
    return { error: 'The smallest change is a whole number of words, from 1 to 10,000.' };
  }
  var selectors = values.selectors.split('\\n').map(function(line) { return line.trim(); }).filter(Boolean);
  return { body: { email: values.email, minWords: minWords, ignoreNumbers: values.ignoreNumbers, ignoreHidden: !values.countHidden, ignoreSelectors: selectors } };
}

function changes_defaults() {
  return { email: 'off', minWords: 1, ignoreNumbers: false, ignoreHidden: false, ignoreSelectors: [], muted: false };
}

function changes_differs(watch, body) {
  var current = watch || changes_defaults();
  return Object.keys(body).some(function(field) { return JSON.stringify(current[field]) !== JSON.stringify(body[field]); });
}

// A setting like that of a page without one
function changes_isEmpty(watch) {
  return !changes_differs(watch, changes_defaults());
}

function changes_find(watches, scope, target) {
  return watches.filter(function(watch) { return watch.scope === scope && watch.target === target; })[0] || null;
}

// The setting of a page itself, and the schedule or site that sends its changes
// otherwise. The schedule is the one of the last scheduled capture of the page.
function changes_cover(watches, url, host, scheduleId) {
  var by = changes_find(watches, 'schedule', scheduleId) || changes_find(watches, 'site', host);
  return { own: changes_find(watches, 'page', url), by: by && by.email !== 'off' ? by : null };
}

function changes_sentence(state) {
  var own = state.own;
  var by = state.by;
  if (own && own.muted) return 'This page is muted. WRL sends no emails and no webhook events about it.';
  var watch = own || by;
  if (!watch) return '';
  if (watch.email === 'off') return by ? 'WRL sends no emails about this page.' : '';
  return 'Changes on this page are sent ' + (watch.email === 'immediate' ? 'as they happen' : changes_howOften(watch.email)) +
    (own ? '' : ', by the ' + watch.scope + ' ' + (watch.scheduleName || watch.target)) + '.';
}

function changes_editHref(watch) {
  if (watch.scope === 'schedule') return '#/schedules?edit=' + watch.target;
  if (watch.scope === 'site') return '#/sites/' + encodeURIComponent(watch.target) + '/settings?section=changes';
  return '#/sites/' + encodeURIComponent(new URL(watch.target).host) + '/history?url=' + encodeURIComponent(watch.target);
}

// Each of the last captures shows another text: a version of its own for each of
// them, and one before
function changes_restless(versions) {
  return versions.length > CHANGES_RESTLESS &&
    versions.slice(0, CHANGES_RESTLESS).every(function(version) { return version.captures.length === 1; });
}

function changes_blockedText(blocked) {
  if (!blocked) return '';
  if (blocked === 'unsubscribed') return 'Emails about page changes are turned off for your account.';
  return 'Verify your email address on the Notifications page first. Until then no emails are sent.';
}

function changes_button(text, onClick) {
  var button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn btn--ghost btn--sm';
  button.textContent = text;
  button.addEventListener('click', onClick);
  return button;
}

function changes_text(className, text) {
  var p = document.createElement('p');
  p.className = className;
  p.textContent = text;
  return p;
}

// Says in each form with an email choice what keeps the emails away
function changes_showBlocked(blocked) {
  _changesBlocked = blocked;
  var notes = document.querySelectorAll('.changes-blocked');
  for (var i = 0; i < notes.length; i++) changes_fillBlocked(notes[i]);
}

function changes_fillBlocked(note) {
  note.textContent = changes_blockedText(_changesBlocked);
  // An API key can't open the Notifications page or change the account
  if (!_changesBlocked || _authMethod !== 'session') return;
  note.appendChild(document.createTextNode(' '));
  if (_changesBlocked !== 'unsubscribed') {
    var link = document.createElement('a');
    link.href = '#/notifications';
    link.textContent = 'Open Notifications';
    note.appendChild(link);
    return;
  }
  var button = changes_button('Turn them on', function() {
    button.disabled = true;
    apiFetch('/v1/account/notifications', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-WRL-CSRF': '1' },
      body: JSON.stringify({ notifications: { page_changes: true } }),
    }).then(function(res) {
      if (!res) return;
      if (!res.ok) throw new Error('HTTP ' + res.status);
      changes_showBlocked(null);
      note.textContent = 'Emails about page changes are turned on.';
    }).catch(function() {
      button.disabled = false;
      note.firstChild.textContent = 'Could not turn them on. Try again. ';
    });
  });
  note.appendChild(button);
}

// All settings of the account; null when they can't be read
function changes_load() {
  return apiFetch('/v1/change-notifications').then(function(res) {
    return res && res.ok ? res.json() : null;
  }).catch(function() {
    return null;
  }).then(function(answer) {
    if (answer) changes_showBlocked(answer.emailBlocked);
    return answer && answer.data;
  });
}

// The choice, with the rules under it. watch: the setting to start from, or null.
function changes_fields(id, watch, options) {
  var legendText = (options && options.legend) || 'Email me when a page changes';
  var el = document.createElement('fieldset');
  el.className = 'changes-fields';
  var legend = document.createElement('legend');
  legend.textContent = legendText;
  el.appendChild(legend);

  var radios = CHANGES_CHOICES.map(function(choice) {
    var label = document.createElement('label');
    label.className = 'changes-choice';
    var radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = id;
    radio.value = choice.email;
    radio.addEventListener('change', update);
    label.appendChild(radio);
    label.appendChild(document.createTextNode(choice.label));
    el.appendChild(label);
    return radio;
  });

  var note = changes_text('changes-blocked', '');
  note.setAttribute('role', 'status');
  el.appendChild(note);

  var rules = document.createElement('details');
  rules.className = 'changes-rules';
  var summary = document.createElement('summary');
  summary.textContent = 'Ignore small changes';
  rules.appendChild(summary);
  if (options && options.restless) {
    rules.appendChild(changes_text('changes-hint', 'This page changed in each of its last ' + CHANGES_RESTLESS +
      ' captures. Compare two captures to see which part changes, then enter its CSS selector here.'));
  }

  var words = document.createElement('input');
  words.type = 'number';
  words.min = '1';
  words.max = '10000';
  words.className = 'input input--short';
  var wordsLabel = document.createElement('label');
  wordsLabel.className = 'changes-rule';
  wordsLabel.appendChild(document.createTextNode('Report a change of at least '));
  wordsLabel.appendChild(words);
  wordsLabel.appendChild(document.createTextNode(' words'));
  rules.appendChild(wordsLabel);

  var numbers = document.createElement('input');
  numbers.type = 'checkbox';
  var numbersLabel = document.createElement('label');
  numbersLabel.className = 'changes-rule';
  numbersLabel.appendChild(numbers);
  numbersLabel.appendChild(document.createTextNode(' Ignore numbers. For counters, clocks and dates. Price changes are ignored too.'));
  rules.appendChild(numbersLabel);

  var hiddenText = document.createElement('input');
  hiddenText.type = 'checkbox';
  var hiddenLabel = document.createElement('label');
  hiddenLabel.className = 'changes-rule';
  hiddenLabel.appendChild(hiddenText);
  hiddenLabel.appendChild(document.createTextNode(' Count text that the page hides until a click, such as yearly prices behind a switch or the answers of an FAQ.'));
  rules.appendChild(hiddenLabel);

  var selectors = document.createElement('textarea');
  selectors.id = id + '-selectors';
  selectors.className = 'input';
  selectors.rows = 2;
  selectors.setAttribute('aria-describedby', selectors.id + '-hint');
  var selectorsLabel = document.createElement('label');
  selectorsLabel.className = 'changes-rule';
  selectorsLabel.htmlFor = selectors.id;
  selectorsLabel.textContent = 'Ignore these parts of the page (CSS selectors, one per line)';
  rules.appendChild(selectorsLabel);
  rules.appendChild(selectors);
  var hint = changes_text('changes-hint', 'Example: .cookie-banner or #latest-news. WRL removes them before it compares.');
  hint.id = selectors.id + '-hint';
  rules.appendChild(hint);
  el.appendChild(rules);

  function email() {
    return radios.filter(function(radio) { return radio.checked; })[0].value;
  }
  // Nothing about emails with Off
  function update() {
    rules.hidden = email() === 'off';
    note.hidden = rules.hidden;
  }
  function set(from) {
    var values = Object.assign(changes_defaults(), from);
    radios.forEach(function(radio) { radio.checked = radio.value === values.email; });
    words.value = String(values.minWords);
    numbers.checked = values.ignoreNumbers;
    hiddenText.checked = !values.ignoreHidden;
    selectors.value = values.ignoreSelectors.join('\\n');
    rules.open = Boolean(options && options.restless) || changes_differs(values, { minWords: 1, ignoreNumbers: false, ignoreHidden: false, ignoreSelectors: [] });
    update();
  }
  set(watch);
  changes_fillBlocked(note);

  return {
    el: el,
    set: set,
    read: function() {
      return changes_body({ email: email(), minWords: words.value, ignoreNumbers: numbers.checked, countHidden: hiddenText.checked, selectors: selectors.value });
    },
    focus: function() {
      radios.filter(function(radio) { return radio.checked; })[0].focus();
    },
  };
}

// Saves or removes the setting of a page or a site. Gives { error } or nothing.
function changes_send(scope, target, body) {
  var path = '/v1/change-notifications/' + scope + '/' + encodeURIComponent(target);
  return sites_send(path, body ? 'PUT' : 'DELETE', body || undefined).then(function(r) {
    if (r.res && (r.res.ok || (!body && r.res.status === 404))) return {};
    return { error: sites_problem(r.res, r.data, 'Could not save') };
  }).catch(function() {
    return { error: 'Connection failed.' };
  });
}

// A form around the choice. save(body) gives { error } or nothing.
function changes_form(fields, save, onCancel) {
  var form = document.createElement('form');
  form.className = 'changes-form';
  form.noValidate = true;
  form.appendChild(fields.el);
  var submit = document.createElement('button');
  submit.type = 'submit';
  submit.className = 'btn btn--primary btn--sm';
  submit.textContent = 'Save';
  form.appendChild(submit);
  if (onCancel) form.appendChild(changes_button('Cancel', onCancel));
  var status = changes_text('changes-hint', '');
  status.setAttribute('role', 'status');
  form.appendChild(status);
  form.addEventListener('submit', function(e) {
    e.preventDefault();
    var read = fields.read();
    if (read.error) { status.textContent = read.error; return; }
    submit.disabled = true;
    save(read.body).then(function(result) {
      submit.disabled = false;
      status.textContent = result.error || 'Saved.';
    });
  });
  return form;
}

// ---------------------------------------------------------------------------
// History of a page
// ---------------------------------------------------------------------------

// page: { url, host, scheduleId, restless }
function changes_panel(page) {
  var box = document.createElement('div');
  box.className = 'changes-panel';
  changes_mountPage(box, page);
  return box;
}

// Gives the sentence it shows
function changes_mountPage(box, page) {
  return changes_load().then(function(watches) {
    if (watches) return changes_paintPage(box, page, watches);
    box.textContent = 'Could not load the change notifications. Reload the page to try again.';
    return '';
  });
}

function changes_paintPage(box, page, watches) {
  box.textContent = '';
  var state = changes_cover(watches, page.url, page.host, page.scheduleId);
  var own = state.own;
  var by = state.by;
  var status = changes_text('changes-hint', '');
  status.setAttribute('role', 'status');
  var formBox = document.createElement('div');

  // Saves, reads the settings again and puts the focus on the first button. remove: no
  // setting of its own is left, so that the one of the schedule or the site counts.
  function save(body, remove) {
    if (remove && !own) { changes_paintPage(box, page, watches); return Promise.resolve({}); }
    return changes_send('page', page.url, remove ? null : body).then(function(result) {
      if (result.error) { status.textContent = result.error; return result; }
      return changes_mountPage(box, page).then(function(now) {
        var first = box.querySelector('button');
        if (first) first.focus();
        sites_announce(now || 'WRL sends no emails about this page.');
        return result;
      });
    });
  }

  var sentence = changes_sentence(state);
  if (sentence) box.appendChild(changes_text('changes-state', sentence));
  var actions = document.createElement('div');
  actions.className = 'sites-actions';
  box.appendChild(actions);

  if (own && own.muted) {
    actions.appendChild(changes_button('Unmute', function() {
      save({ muted: false }, changes_isEmpty(Object.assign({}, own, { muted: false })));
    }));
  } else {
    var open = changes_button(!sentence ? 'Email me when this page changes' : own ? 'Change' : 'Change for this page only', function() {
      if (formBox.firstChild) { close(); return; }
      open.setAttribute('aria-expanded', 'true');
      // Once a day is the choice to start with
      var start = own || by || Object.assign(changes_defaults(), { email: 'daily' });
      var fields = changes_fields('page-changes', start, {
        legend: 'Email me when this page changes',
        restless: page.restless && !(start.ignoreSelectors || []).length,
      });
      formBox.appendChild(changes_form(fields, function(body) {
        return save(body, !by && changes_isEmpty(Object.assign(changes_defaults(), own, body)));
      }, close));
      fields.focus();
    });
    open.setAttribute('aria-expanded', 'false');
    actions.appendChild(open);
    if (own || by) actions.appendChild(changes_button('Mute this page', function() { save({ muted: true }, false); }));
    if (own && by) {
      actions.appendChild(changes_button('Use the setting of the ' + by.scope, function() { save(null, true); }));
    }
  }
  function close() {
    formBox.textContent = '';
    open.setAttribute('aria-expanded', 'false');
    open.focus();
  }
  box.appendChild(formBox);
  box.appendChild(status);
  return sentence;
}

// ---------------------------------------------------------------------------
// Settings of a site
// ---------------------------------------------------------------------------

function changes_mountSite(section, host) {
  section.appendChild(changes_text('changes-hint', 'For all pages of ' + host + ', however they are captured. The setting of a schedule or of a page goes first.'));
  // A link names this section: from the site's page, from an email
  var linked = /[?&]section=changes(&|$)/.test(location.hash);
  changes_load().then(function(watches) {
    if (!watches) {
      section.appendChild(changes_text('changes-hint', 'Could not load the setting. Reload the page to try again.'));
      return;
    }
    var own = changes_find(watches, 'site', host);
    var fields = changes_fields('site-changes-email', own);
    section.appendChild(changes_form(fields, function(body) {
      var next = Object.assign(changes_defaults(), own, body);
      var remove = changes_isEmpty(next);
      if (remove && !own) return Promise.resolve({});
      return changes_send('site', host, remove ? null : body).then(function(result) {
        if (!result.error) own = remove ? null : next;
        return result;
      });
    }));
    if (!linked) return;
    // Once: the section is built again after the first save of the settings above
    history.replaceState(null, '', location.hash.split('?')[0]);
    section.scrollIntoView();
    fields.focus();
  });
}

// ---------------------------------------------------------------------------
// Notifications page
// ---------------------------------------------------------------------------

function changes_listSection() {
  var section = document.createElement('section');
  section.className = 'settings-section card';
  section.setAttribute('aria-labelledby', 'notifications-heading-changes');
  var h2 = document.createElement('h2');
  h2.id = 'notifications-heading-changes';
  h2.className = 'settings-section-heading';
  h2.textContent = 'Change notifications';
  section.appendChild(h2);
  changes_load().then(function(watches) {
    if (!watches) {
      section.appendChild(changes_text('changes-hint', 'Could not load the settings. Reload the page to try again.'));
      return;
    }
    if (watches.length === 0) {
      section.appendChild(changes_text('changes-hint', 'None. You can turn them on in a schedule, on a site or in the history of a page.'));
      return;
    }
    var list = document.createElement('ul');
    list.className = 'changes-list';
    watches.forEach(function(watch) { list.appendChild(changes_listItem(watch)); });
    section.appendChild(list);
    section.appendChild(changes_text('changes-hint', 'You turn these on in a schedule, on a site or in the history of a page.'));
  });
  return section;
}

function changes_listItem(watch) {
  var name = watch.scheduleName || watch.target.replace(/^https?:\\/\\//, '');
  var li = document.createElement('li');
  [
    ['changes-list__scope', watch.scope.charAt(0).toUpperCase() + watch.scope.slice(1)],
    ['changes-list__name', name],
    ['changes-list__email', watch.muted ? 'Muted' : changes_name(watch.email)],
  ].forEach(function(cell) {
    var span = document.createElement('span');
    span.className = cell[0];
    span.textContent = cell[1];
    li.appendChild(span);
  });
  var edit = document.createElement('a');
  edit.href = changes_editHref(watch);
  edit.textContent = 'Edit';
  edit.setAttribute('aria-label', 'Edit the change notifications of ' + name);
  li.appendChild(edit);
  return li;
}
`;
