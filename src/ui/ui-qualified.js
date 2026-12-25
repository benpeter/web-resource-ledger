// tva
// The Qualified Timestamps (eIDAS) choice on the capture form, the schedule
// forms and the site settings (phase 0285): use the account setting, always or
// never. Exports a JS string constant for inline use in the HTML shell.

export const QUALIFIED_JS = `
var QUALIFIED_LABEL = 'Qualified Timestamps (eIDAS)';
var QUALIFIED_PRICE = 'First 50/month free, then EUR 0.10/capture';

// The question before they are turned on for the whole account, with what a month costs
// when it goes on like this one so far. usageData: GET /v1/account/usage, or null.
function qualified_question(usageData, now) {
  var text = 'Turn on qualified timestamps for every capture? 50 a month are free, then they cost EUR 0.10 each.';
  if (!usageData) return text;
  if (!usageData.hasPaymentMethod) return text + ' Without a payment method you are charged nothing.';
  if (!usageData.captures.used) return text;
  var year = now.getUTCFullYear();
  var month = now.getUTCMonth();
  var start = Date.UTC(year, month, 1);
  var perDay = usageData.captures.used / Math.max(1, (now.getTime() - start) / 86400000);
  var captures = Math.round(perDay * (Date.UTC(year, month + 1, 1) - start) / 86400000);
  var pace = " At this month's pace, about " + captures.toLocaleString('en-US') + ' captures, ';
  return text + pace + (captures > 50 ? 'that is about ' + formatCurrency((captures - 50) * 0.1) + ' a month.' : 'they stay free.');
}

// The account setting as last read; null when it isn't known.
var _qualifiedAccountOn = null;

function qualified_accountLabel(on) {
  if (on === null) return 'Use the account setting';
  return 'Use the account setting (' + (on ? 'on' : 'off') + ')';
}

// The option for a stored qualifiedTimestamp, and back.
function qualified_toValue(stored) {
  if (stored === true) return 'always';
  return stored === false ? 'never' : 'account';
}

function qualified_fromValue(value) {
  if (value === 'always') return true;
  return value === 'never' ? false : null;
}

function qualified_select(id, stored) {
  var select = document.createElement('select');
  select.id = id;
  select.className = 'input qualified-select';
  [['account', qualified_accountLabel(_qualifiedAccountOn)], ['always', 'Always'], ['never', 'Never']].forEach(function(entry) {
    var option = document.createElement('option');
    option.value = entry[0];
    option.textContent = entry[1];
    select.appendChild(option);
  });
  select.value = qualified_toValue(stored);
  return select;
}

// Label, select and price in one line.
function qualified_row(select) {
  var row = document.createElement('div');
  row.className = 'qualified-row';
  var label = document.createElement('label');
  label.htmlFor = select.id;
  label.textContent = QUALIFIED_LABEL;
  row.appendChild(label);
  row.appendChild(select);
  var price = document.createElement('span');
  price.id = select.id + '-price';
  price.textContent = QUALIFIED_PRICE;
  select.setAttribute('aria-describedby', price.id);
  row.appendChild(price);
  return row;
}

function qualified_showAccount(on) {
  _qualifiedAccountOn = on;
  var options = document.querySelectorAll('.qualified-select option[value="account"]');
  for (var i = 0; i < options.length; i++) options[i].textContent = qualified_accountLabel(on);
}

// Read the account setting for the selects of a view, those built already and
// those built later. The route takes a session only: with an API key it answers
// 401, which would sign the user out, so the option then shows no state.
function qualified_loadAccount() {
  if (_authMethod !== 'session') return;
  apiFetch('/v1/account/settings').then(function(res) {
    return res && res.ok ? res.json() : null;
  }).then(function(data) {
    qualified_showAccount(data ? data.qualifiedTimestamps === true : null);
  }).catch(function() {
    qualified_showAccount(null);
  });
}
`;
