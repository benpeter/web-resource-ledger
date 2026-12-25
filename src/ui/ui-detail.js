// tva
// Capture detail view for WRL Web UI.

import { citation } from '../citation.js';
import { CAPTURED_TEXT_JS } from '../captured-text.js';
import { PAGE_LOAD_ROWS_JS } from '../page-load.js';

export const DETAIL_VIEW_JS = `
${PAGE_LOAD_ROWS_JS}
${CAPTURED_TEXT_JS}
// ---------------------------------------------------------------------------
// Detail view helpers
// ---------------------------------------------------------------------------

function formatDatetime(isoStr) {
  if (!isoStr) return '';
  try {
    var d = new Date(isoStr);
    // UTC, as on the Sites pages that link here (UX re-review, finding 9).
    return d.toLocaleString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZone: 'UTC',
    }) + ' UTC';
  } catch (e) {
    return isoStr;
  }
}

// ---------------------------------------------------------------------------
// Shared structure builders
// ---------------------------------------------------------------------------

var _detailLiveEl = null;

function detail_announce(message) {
  if (!_detailLiveEl) return;
  _detailLiveEl.textContent = '';
  setTimeout(function() { _detailLiveEl.textContent = message; }, 50);
}

// Empties the view, except for the live region: one that is new isn't read out
function detail_clear() {
  var view = document.getElementById('view');
  while (view && view.lastChild && view.lastChild !== _detailLiveEl) view.removeChild(view.lastChild);
  return view;
}

// The heading, the title of the tab and the focus of the page of a capture.
// Older captures have no title.
function detail_heading(view, url, title) {
  var h1 = cases_heading(title ? 'Capture of \\u201c' + title + '\\u201d' : url ? 'Capture of ' + submit_readableUrl(url) : 'Capture');
  view.appendChild(h1);
  document.title = h1.textContent + ' - Web Resource Ledger';
  h1.focus();
}

function buildBackLink() {
  var back = document.createElement('a');
  back.href = submit_backHash();
  back.className = 'detail-back-link';
  back.textContent = 'Back to captures';
  back.addEventListener('click', submit_wantList);
  return back;
}

function buildStatusBanner(status) {
  var banner = document.createElement('div');
  banner.className = 'detail-status-banner';

  var label = document.createElement('span');
  label.className = 'detail-status-label';

  if (status === 'complete') {
    banner.classList.add('detail-status-banner--complete');
    label.textContent = 'Status: Complete';
  } else if (status === 'failed') {
    banner.classList.add('detail-status-banner--failed');
    label.textContent = 'Status: Failed';
  } else {
    banner.classList.add('detail-status-banner--pending');
    label.textContent = 'Status: Pending';
  }

  banner.appendChild(label);
  return banner;
}

// Build a single data-grid row: label + value node
function addDataRow(grid, labelText, valueNode) {
  var row = document.createElement('div');
  row.className = 'data-row';

  var lbl = document.createElement('dt');
  lbl.className = 'data-label';
  lbl.textContent = labelText;

  var val = document.createElement('dd');
  val.className = 'data-value';
  if (typeof valueNode === 'string') {
    val.textContent = valueNode;
  } else {
    val.appendChild(valueNode);
  }

  row.appendChild(lbl);
  row.appendChild(val);
  grid.appendChild(row);
}

function buildMetadataSection(data) {
  var section = document.createElement('section');
  section.className = 'section detail-section';

  var h2 = document.createElement('h2');
  h2.textContent = 'Capture Details';
  section.appendChild(h2);

  var grid = document.createElement('dl');
  grid.className = 'data-grid detail-data-grid';

  // URL
  var safe = safeUrl(data.url);
  if (safe) {
    var urlLink = document.createElement('a');
    urlLink.href = safe;
    urlLink.target = '_blank';
    urlLink.rel = 'noopener noreferrer';
    urlLink.className = 'detail-url-link text-break';
    urlLink.dir = 'ltr';
    urlLink.title = data.url;
    urlLink.textContent = submit_readableUrl(data.url);
    addDataRow(grid, 'URL', urlLink);
  } else {
    var urlText = document.createElement('span');
    urlText.className = 'text-break';
    urlText.textContent = data.url || '';
    addDataRow(grid, 'URL', urlText);
  }

  // Where a redirect ended, when that is not the URL above (phase 0291)
  if (data.render && data.render.finalUrl) {
    var finalUrlText = document.createElement('span');
    finalUrlText.className = 'text-break';
    finalUrlText.dir = 'ltr';
    finalUrlText.title = data.render.finalUrl;
    finalUrlText.textContent = submit_readableUrl(data.render.finalUrl);
    addDataRow(grid, 'Final Address', finalUrlText);
  }

  // What the page calls itself (phase 0322)
  if (data.render && data.render.title) addDataRow(grid, 'Page Title', data.render.title);

  // Capture ID
  var idSpan = document.createElement('span');
  idSpan.className = 'text-mono';
  idSpan.textContent = data.id || '';
  addDataRow(grid, 'Capture ID', idSpan);

  // Status
  addDataRow(grid, 'Status', data.status || '');

  // What is wrong with a complete capture (phase 0322)
  if (data.warnings && data.warnings.length) {
    var warningList = document.createElement('ul');
    warningList.className = 'detail-warnings';
    data.warnings.forEach(function(warning) {
      var entry = document.createElement('li');
      submit_addWarnings(entry, [warning]);
      entry.appendChild(document.createTextNode(' ' + warning.text));
      warningList.appendChild(entry);
    });
    addDataRow(grid, 'Warnings', warningList);
  }

  // The time on the verification page and the certificate (phase 0320)
  if (data.completedAt) {
    addDataRow(grid, 'Captured', formatDatetime(data.completedAt));
  }

  if (data.createdAt) {
    addDataRow(grid, 'Requested', formatDatetime(data.createdAt));
  }

  // Failed at
  if (data.failedAt) {
    addDataRow(grid, 'Failed', formatDatetime(data.failedAt));
  }

  // Schedule association
  if (data.scheduleId) {
    var schedLink = document.createElement('a');
    schedLink.href = '#/schedules';
    schedLink.className = 'detail-url-link text-mono';
    schedLink.textContent = data.scheduleId;
    addDataRow(grid, 'Schedule', schedLink);
  }

  // The account's cases with this capture (phase 0300)
  if (data.id) addDataRow(grid, 'Cases', cases_captureCases(data.id));

  // Render quality
  if (data.renderQuality) {
    addDataRow(grid, 'Render Quality', data.renderQuality);
  }

  // Status of the page's own response as the browser got it (backlog #101)
  if (data.render && data.render.httpStatus) {
    addDataRow(grid, 'HTTP Status', String(data.render.httpStatus));
  }

  // Where the browser went out to the web (backlog #108)
  var loc = data.captureSettings && data.captureSettings.browserLocation;
  if (loc && /^[A-Z]{3}$/.test(loc.colo) && /^[A-Z]{2}$/.test(loc.country)) {
    addDataRow(grid, 'Captured From', loc.colo + ', ' + loc.country + ' (Cloudflare data center)');
  }

  // The viewport the page was rendered at (backlog #66)
  var vp = data.captureSettings && data.captureSettings.viewport;
  if (vp && Number.isInteger(vp.width) && Number.isInteger(vp.height)) {
    addDataRow(grid, 'Viewport', vp.width + ' x ' + vp.height + ' CSS pixels');
  }

  // The redirects and the browser (phase 0343)
  pageLoad_rows(data.captureSettings).forEach(function (row) {
    addDataRow(grid, row[0], row[1]);
  });

  // Timestamp status (only when WACZ is present and timestamps field exists)
  if (data.wacz && data.timestamps) {
    var tsSpan = document.createElement('span');
    if (data.timestamps.qualified === true) {
      tsSpan.textContent = 'Qualified (eIDAS)';
      tsSpan.className = 'text-success';
    } else if (data.timestamps.standard === true) {
      tsSpan.textContent = 'Standard (RFC 3161)';
    } else {
      tsSpan.textContent = 'Not available';
      tsSpan.className = 'text-muted';
    }
    addDataRow(grid, 'Timestamp', tsSpan);
  }

  section.appendChild(grid);
  return section;
}

// The further screenshots of a capture and what each shows: the page without its
// popup, and the parts of a page that is longer than one screenshot.
function detail_moreScreenshots(id, render) {
  var base = '/v1/captures/' + id + '/artifacts/screenshot-';
  var uncovered = render && render.popup && render.popup.screenshotHeight
    ? [{ src: base + 'uncovered', label: 'after WRL pressed Escape' }] : [];
  return uncovered.concat(((render && render.moreScreenshots) || []).map(function(part, i) {
    return {
      src: base + (i + 2),
      label: Number(part.from).toLocaleString('en-US') + ' to ' + Number(part.to).toLocaleString('en-US') + ' px'
    };
  }));
}

// The words of a citation, as on the verification page, from src/citation.js
var detail_citation = ${citation.toString()};

// What to write under a quotation or into a list of sources (phase 0370)
function detail_citeSection(data) {
  var cited = detail_citation({
    id: data.id, title: data.render && data.render.title, url: data.url, completedAt: data.completedAt,
    fileHash: data.wacz.sha256, link: window.location.origin + '/v1/verify/' + data.id
  });
  var section = cases_el('section', 'section detail-section detail-cite');
  section.appendChild(cases_el('h2', '', 'Cite'));
  section.appendChild(cases_el('p', '', cited.text));
  var actions = cases_el('div', 'cases-actions');
  var result = cases_el('p', 'cases-result');
  result.setAttribute('role', 'status');
  if (navigator.clipboard) {
    actions.appendChild(cases_button('Copy', 'btn--ghost', function() {
      navigator.clipboard.writeText(cited.text).then(function() {
        result.textContent = 'Copied.';
      }, function() { result.textContent = 'The browser did not allow copying. Select the text instead.'; });
    }));
  }
  [
    ['Download BibTeX', 'application/x-bibtex', '.bib', cited.bibtex],
    ['Download RIS', 'application/x-research-info-systems', '.ris', cited.ris]
  ].forEach(function(file) {
    var link = cases_link('data:' + file[1] + ';charset=utf-8,' + encodeURIComponent(file[3]), file[0], 'btn btn--ghost');
    link.download = data.id + file[2];
    actions.appendChild(link);
  });
  section.appendChild(actions);
  section.appendChild(result);
  return section;
}

// ---------------------------------------------------------------------------
// Compare captures -- inline picker for arbitrary diff comparison
// ---------------------------------------------------------------------------

// The schedule nudge on a capture page: signed-in users (the schedules view
// needs a session), for a capture made by hand rather than by a schedule.
function detail_showScheduleNudge(authMethod, data) {
  return authMethod === 'session' && !data.scheduleId;
}

function buildCompareSection(currentId, data) {
  var section = document.createElement('section');
  section.className = 'section detail-section compare-section';

  var h2 = document.createElement('h2');
  h2.textContent = 'Compare Captures';
  section.appendChild(h2);

  // Quick-compare link (when the capture has a change summary; the page text decides since phase 0221)
  if (data.changeSummary && data.changeSummary.previousCaptureId) {
    var quickLink = document.createElement('a');
    quickLink.href = '#/diff/' + data.changeSummary.previousCaptureId + '/' + currentId;
    quickLink.className = 'detail-url-link';
    quickLink.textContent = (data.changeSummary.text ? data.changeSummary.text.changed : data.changeSummary.changed) === true
      ? 'Compare with previous capture (changes detected)'
      : 'Compare with previous capture (no changes)';
    section.appendChild(quickLink);
  }

  // Page history of this URL (sites PR 8)
  var historyHost = '';
  try { historyHost = new URL(data.url).host.toLowerCase(); } catch (e) { historyHost = ''; }
  if (historyHost && typeof sites_historyHash === 'function') {
    var historyLink = document.createElement('a');
    historyLink.href = sites_historyHash(historyHost, data.url);
    historyLink.className = 'detail-url-link detail-history-link';
    historyLink.textContent = 'Page history';
    section.appendChild(historyLink);
  }

  // Toggle button for the picker
  var pickerId = 'compare-picker-' + currentId;
  var toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'btn btn--ghost compare-toggle';
  toggleBtn.textContent = 'Compare with another capture\u2026';
  toggleBtn.setAttribute('aria-expanded', 'false');
  toggleBtn.setAttribute('aria-controls', pickerId);
  section.appendChild(toggleBtn);

  // Picker container (hidden by default)
  var picker = document.createElement('div');
  picker.id = pickerId;
  picker.className = 'compare-picker';
  picker.hidden = true;

  // Status region for screen readers
  var statusRegion = document.createElement('div');
  statusRegion.className = 'compare-picker-status';
  statusRegion.setAttribute('aria-live', 'polite');
  statusRegion.setAttribute('role', 'status');
  picker.appendChild(statusRegion);

  // Capture list
  var list = document.createElement('ul');
  list.className = 'compare-picker-list';
  list.setAttribute('aria-label', 'Captures of this page');
  picker.appendChild(list);

  // Shows more rows, or asks again after an error
  var moreBtn = document.createElement('button');
  moreBtn.type = 'button';
  moreBtn.className = 'btn btn--ghost compare-picker-more';
  moreBtn.hidden = true;
  picker.appendChild(moreBtn);

  section.appendChild(picker);

  var captures = null; // all of the page, once they are here
  var truncated = false;

  function load() {
    statusRegion.textContent = 'Loading captures\u2026';
    moreBtn.hidden = true;
    // The history of the page: GET /v1/captures?url= has the pages below it too,
    // and takes no % or _ (phase 0318)
    apiFetch('/v1/sites/' + encodeURIComponent(historyHost) + '/history?url=' + encodeURIComponent(data.url)).then(function(res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function(history) {
      captures = detail_compareCaptures(history);
      truncated = history.truncated;
      showMore();
    }).catch(function() {
      statusRegion.textContent = 'Could not load the captures. Check your connection and try again.';
      moreBtn.textContent = 'Try again';
      moreBtn.hidden = false;
    });
  }

  function showMore() {
    if (!captures.some(function(c) { return c.id !== currentId; })) {
      statusRegion.textContent = 'This is the only capture of this page.';
      list.hidden = true;
      return;
    }
    var before = list.children.length;
    captures.slice(before, before + DETAIL_COMPARE_ROWS).forEach(function(c) {
      list.appendChild(detail_compareItem(c, currentId, data.completedAt));
    });
    var shown = list.children.length;
    statusRegion.textContent = 'Showing ' + shown + ' of ' + (truncated ? 'the newest ' : '') + captures.length + ' captures of this page';
    moreBtn.textContent = 'Load more';
    moreBtn.hidden = shown === captures.length;
    var links = list.querySelectorAll('.compare-picker-item');
    for (var i = before; i < links.length; i++) {
      if (links[i].href) { links[i].focus(); break; }
    }
  }

  toggleBtn.addEventListener('click', function() {
    var expanded = picker.hidden;
    picker.hidden = !expanded;
    toggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    if (!expanded) return;
    if (!captures) { load(); return; }
    var first = list.querySelector('a');
    if (first) first.focus();
  });

  // Escape key closes the picker
  picker.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') {
      picker.hidden = true;
      toggleBtn.setAttribute('aria-expanded', 'false');
      toggleBtn.focus();
    }
  });

  moreBtn.addEventListener('click', function() {
    if (captures) showMore();
    else load();
  });

  var nudgeHref = detail_showScheduleNudge(_authMethod, data) ? scheduleNudgeHref(data.url) : null;
  if (nudgeHref) {
    var nudge = document.createElement('p');
    nudge.className = 'schedule-nudge';
    nudge.appendChild(document.createTextNode('To hear about it when this page changes, '));
    var nudgeLink = document.createElement('a');
    nudgeLink.href = nudgeHref;
    nudgeLink.textContent = 'watch this page';
    nudge.appendChild(nudgeLink);
    nudge.appendChild(document.createTextNode('.'));
    section.appendChild(nudge);
  }

  return section;
}

var DETAIL_COMPARE_ROWS = 100;

// The captures of a page's history, newest first, without those held back for
// a security check: they can't be compared.
function detail_compareCaptures(history) {
  var captures = [];
  history.versions.forEach(function(version) {
    version.captures.forEach(function(c) { captures.push(Object.assign({ viewport: version.viewport }, c)); });
  });
  return captures.concat(history.withoutPage || [])
    .filter(function(c) { return !c.quarantined; })
    .sort(function(a, b) { return a.completedAt < b.completedAt ? 1 : (a.completedAt > b.completedAt ? -1 : 0); });
}

function detail_compareItem(capture, currentId, currentCapturedAt) {
  var current = capture.id === currentId;
  var item = document.createElement(current ? 'span' : 'a');
  item.className = 'compare-picker-item' + (current ? ' compare-picker-item--current' : '');
  // The older capture is the base
  if (!current) {
    item.href = new Date(capture.completedAt) < new Date(currentCapturedAt)
      ? '#/diff/' + capture.id + '/' + currentId
      : '#/diff/' + currentId + '/' + capture.id;
  }
  var date = document.createElement('span');
  date.className = 'compare-picker-item-date';
  date.textContent = formatDatetime(capture.completedAt);
  item.appendChild(date);
  if (sites_window(capture.viewport)) {
    var size = document.createElement('span');
    size.className = 'compare-picker-item-badge';
    size.textContent = 'Window ' + sites_window(capture.viewport);
    item.appendChild(size);
  }
  if (current || capture.scheduleId) {
    var badge = document.createElement('span');
    badge.className = 'compare-picker-item-badge' + (current ? '' : ' compare-picker-item-badge--scheduled');
    badge.textContent = current ? '(current)' : 'Scheduled';
    item.appendChild(badge);
  }
  var li = document.createElement('li');
  li.appendChild(item);
  return li;
}

// ---------------------------------------------------------------------------
// Full (complete) capture layout
// ---------------------------------------------------------------------------

function renderDetailComplete(view, id, data) {
  // Back link
  view.appendChild(buildBackLink());
  detail_heading(view, data.url, data.render && data.render.title);

  // Status banner
  view.appendChild(buildStatusBanner('complete'));

  // Card wrapping the main content
  var card = document.createElement('div');
  card.className = 'card detail-card';

  // Metadata
  card.appendChild(buildMetadataSection(data));

  // Screenshot section
  // A fetch capture (backlog #58) has a file and no screenshot
  var isFetchCapture = !!(data.artifacts && data.artifacts.resource);
  if (!isFetchCapture) {
    var hasBeforeScreenshot = !!(data.artifacts && data.artifacts.screenshotBefore);
    var pageTitle = data.render && data.render.title;
    var pageName = capturedText_name(pageTitle, data.url || '');
    var screenshotSection = document.createElement('section');
    screenshotSection.className = 'section detail-section';

    var ssH2 = document.createElement('h2');
    ssH2.textContent = 'Screenshot';
    screenshotSection.appendChild(ssH2);

    if (hasBeforeScreenshot) {
      var screenshotGrid = document.createElement('div');
      screenshotGrid.className = 'detail-screenshot-grid';

      var beforeWrap = document.createElement('figure');
      beforeWrap.className = 'detail-screenshot-figure';
      var beforeImg = document.createElement('img');
      beforeImg.loading = 'lazy';
      beforeImg.src = '/v1/captures/' + id + '/artifacts/screenshot-before';
      beforeImg.alt = 'Before consent screenshot of ' + (data.url || '');
      beforeImg.className = 'detail-screenshot-img';
      var beforeCaption = document.createElement('figcaption');
      beforeCaption.className = 'detail-screenshot-caption';
      beforeCaption.textContent = 'Before consent';
      beforeWrap.appendChild(beforeImg);
      beforeWrap.appendChild(beforeCaption);

      var afterWrap = document.createElement('figure');
      afterWrap.className = 'detail-screenshot-figure';
      var afterImg = document.createElement('img');
      afterImg.loading = 'lazy';
      afterImg.src = '/v1/captures/' + id + '/artifacts/screenshot';
      afterImg.alt = 'After consent screenshot of ' + pageName + CAPTURED_TEXT_POINTER;
      afterImg.className = 'detail-screenshot-img';
      var afterCaption = document.createElement('figcaption');
      afterCaption.className = 'detail-screenshot-caption';
      afterCaption.textContent = 'After consent';
      afterWrap.appendChild(afterImg);
      afterWrap.appendChild(afterCaption);

      screenshotGrid.appendChild(beforeWrap);
      screenshotGrid.appendChild(afterWrap);
      screenshotSection.appendChild(screenshotGrid);
    } else {
      var singleFigure = document.createElement('figure');
      singleFigure.className = 'detail-screenshot-figure';
      var singleImg = document.createElement('img');
      singleImg.loading = 'lazy';
      singleImg.src = '/v1/captures/' + id + '/artifacts/screenshot';
      singleImg.alt = 'Screenshot of ' + pageName + CAPTURED_TEXT_POINTER;
      singleImg.className = 'detail-screenshot-img';
      singleFigure.appendChild(singleImg);
      screenshotSection.appendChild(singleFigure);
    }

    // The page without its popup (phase 0331), and the rest of a long page (phase 0330)
    detail_moreScreenshots(id, data.render).forEach(function(more) {
      var moreFigure = document.createElement('figure');
      moreFigure.className = 'detail-screenshot-figure detail-screenshot-more';
      var moreCaption = document.createElement('figcaption');
      moreCaption.className = 'detail-screenshot-caption';
      moreCaption.textContent = more.label.charAt(0).toUpperCase() + more.label.slice(1);
      var moreImg = document.createElement('img');
      moreImg.loading = 'lazy';
      moreImg.src = more.src;
      moreImg.alt = 'Screenshot of ' + (data.url || '') + ', ' + more.label;
      moreImg.className = 'detail-screenshot-img';
      moreFigure.appendChild(moreCaption);
      moreFigure.appendChild(moreImg);
      screenshotSection.appendChild(moreFigure);
    });

    card.appendChild(screenshotSection);

    var textSection = document.createElement('section');
    textSection.className = 'section detail-section';
    textSection.hidden = true;
    var textH2 = document.createElement('h2');
    textH2.textContent = 'Text of this page';
    textSection.appendChild(textH2);
    capturedText_show(textSection, pageTitle, apiFetch('/v1/captures/' + id + '/artifacts/text', { own429: true }));
    card.appendChild(textSection);
  }

  // Artifacts section
  var artifactsSection = document.createElement('section');
  artifactsSection.className = 'section detail-section';

  var artH2 = document.createElement('h2');
  artH2.textContent = 'Artifacts';
  artifactsSection.appendChild(artH2);

  var artList = document.createElement('ul');
  artList.className = 'detail-artifact-list';

  function addArtifactLink(label, path) {
    var li = document.createElement('li');
    var a = document.createElement('a');
    a.href = path;
    a.className = 'detail-artifact-link';
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = label;
    li.appendChild(a);
    artList.appendChild(li);
  }

  if (isFetchCapture) {
    addArtifactLink('Fetched file', '/v1/captures/' + id + '/artifacts/resource');
  } else {
    addArtifactLink('Screenshot', '/v1/captures/' + id + '/artifacts/screenshot');
    detail_moreScreenshots(id, data.render).forEach(function(more) {
      addArtifactLink('Screenshot, ' + more.label, more.src);
    });
    addArtifactLink('HTML snapshot', '/v1/captures/' + id + '/artifacts/html');
    addArtifactLink('Page text', '/v1/captures/' + id + '/artifacts/text');
  }
  addArtifactLink('HTTP headers', '/v1/captures/' + id + '/artifacts/headers');
  if (data.wacz) {
    addArtifactLink('WACZ archive', '/v1/captures/' + id + '/artifacts/wacz');

    artList.appendChild(detail_certificateForms(id));
  }

  artifactsSection.appendChild(artList);
  artifactsSection.appendChild(exhibits_captureForm(data));
  card.appendChild(artifactsSection);

  // Compare captures section
  card.appendChild(buildCompareSection(id, data));

  // Verification link (only when WACZ is present)
  if (data.wacz) {
    var verifySection = document.createElement('section');
    verifySection.className = 'section detail-section';

    var verifyH2 = document.createElement('h2');
    verifyH2.textContent = 'Verification';
    verifySection.appendChild(verifyH2);

    var verifyLink = document.createElement('a');
    verifyLink.href = '/v1/verify/' + id;
    verifyLink.target = '_blank';
    verifyLink.rel = 'noopener';
    verifyLink.className = 'detail-verify-link';
    verifyLink.textContent = 'Verify this capture';
    verifySection.appendChild(verifyLink);

    card.appendChild(verifySection);
    if (data.wacz.sha256) card.appendChild(detail_citeSection(data));
  }

  if (data.status === 'complete') {
    card.appendChild(detail_deleteSection(data, 'WRL deletes ' + (isFetchCapture ? 'the file' : 'the screenshot, the HTML, the text') +
      (data.wacz ? ' and the signed file' : '') + '. This can\\u2019t be undone.' + (data.wacz ? ' If you may need the capture later, download the WACZ archive first.' : '')));
  }

  view.appendChild(card);
}

// The owner deletes the capture (phase 0355). what: the files that go
function detail_deleteSection(data, what) {
  var section = cases_el('section', 'section detail-section detail-delete');
  section.appendChild(cases_el('h2', '', 'Delete'));
  var open = cases_button('Delete', 'btn--ghost', function() {
    open.disabled = true;
    cases_send('GET', '/v1/cases?capture_id=' + data.id).then(function(result) {
      open.disabled = false;
      inCases.textContent = result.ok ? detail_leavesCases(result.data.data) : 'If it is in a case, it leaves the case too, with its note there.';
      asking(true);
    });
  });
  section.appendChild(open);

  var ask = cases_el('div');
  ask.setAttribute('role', 'group');
  ask.setAttribute('aria-label', 'Delete this capture');
  ask.hidden = true;
  var question = cases_el('div');
  question.id = 'detail-delete-question';
  question.appendChild(cases_el('p', '', 'Delete this capture? ' + what));
  var inCases = cases_el('p');
  question.appendChild(inCases);
  if (data.wacz) question.appendChild(cases_el('p', '', 'Links to it stop working. They say that its owner deleted it, with its ID, its time and its hashes, but not the address of the page.'));
  if (data.scheduleId) question.appendChild(cases_el('p', '', 'The schedule that made it goes on capturing the page.'));
  ask.appendChild(question);
  var confirm = cases_button('Delete capture', 'btn--primary', function() {
    confirm.disabled = cancel.disabled = true;
    problem.textContent = '';
    cases_send('DELETE', '/v1/captures/' + data.id).then(function(result) {
      // 410: deleted elsewhere, so it is gone as asked
      if (result.ok || result.status === 410) { fetchAndRenderDetail(data.id); return; }
      confirm.disabled = cancel.disabled = false;
      problem.textContent = 'The capture was not deleted. ' + cases_detailOf(result, 'Try again.');
    });
  });
  var cancel = cases_button('Cancel', 'btn--ghost', function() { asking(false); });
  cancel.setAttribute('aria-describedby', question.id);
  ask.appendChild(confirm);
  ask.appendChild(cancel);
  var problem = cases_el('p', 'detail-again-error');
  problem.setAttribute('role', 'alert');
  ask.appendChild(problem);
  section.appendChild(ask);

  function asking(on) {
    ask.hidden = !on;
    open.hidden = on;
    problem.textContent = '';
    (on ? cancel : open).focus();
  }
  return section;
}

function detail_leavesCases(cases) {
  var names = cases.map(function(record) { return '\\u201c' + record.name + '\\u201d'; });
  if (names.length === 0) return '';
  if (names.length === 1) return 'It is in the case ' + names[0] + ' and leaves it too, with its note there.';
  return 'It is in ' + names.length + ' cases, ' + names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] + ', and leaves them too, with its notes there.';
}

// What stays of a capture that was deleted. kept: the answer of the API, HTTP 410
function detail_renderDeleted(view, kept) {
  view.appendChild(buildBackLink());
  var card = cases_el('div', 'card detail-card');
  var section = cases_el('section', 'section detail-section detail-delete');
  var heading = cases_el('h2', '', 'This capture was deleted');
  heading.tabIndex = -1;
  section.appendChild(heading);
  section.appendChild(cases_el('p', '', 'WRL keeps what is below, so that a link to the capture says what happened to it.'));
  var grid = cases_el('dl', 'data-grid detail-data-grid');
  addDataRow(grid, 'Capture ID', cases_el('span', 'text-mono', kept.id));
  if (kept.completedAt) addDataRow(grid, 'Captured', formatDatetime(kept.completedAt));
  addDataRow(grid, 'Deleted', formatDatetime(kept.deletedAt));
  if (kept.waczSha256) addDataRow(grid, 'SHA-256 of the signed file', cases_el('span', 'text-mono text-break', kept.waczSha256));
  if (kept.bundleHash) addDataRow(grid, 'Manifest hash', cases_el('span', 'text-mono text-break', kept.bundleHash));
  section.appendChild(grid);
  card.appendChild(section);
  view.appendChild(card);
  document.title = 'Deleted capture - Web Resource Ledger';
  heading.focus();
}

// The two forms of a certification for a US court (phase 0326): who signs decides
function detail_certificateForms(id) {
  var li = document.createElement('li');
  li.className = 'detail-artifact-cert';
  var intro = document.createElement('p');
  intro.textContent = 'Certification forms for US courts (PDF). Someone on your side signs, not WRL. Have a lawyer read a form before it is signed.';
  li.appendChild(intro);
  [
    ['?form=requester', 'Form for the person who ordered the capture'],
    ['?form=qualified-person', 'Form for another qualified person'],
  ].forEach(function(form) {
    var link = document.createElement('a');
    link.href = '/v1/captures/' + id + '/certificate' + form[0];
    link.className = 'btn btn--ghost';
    link.setAttribute('download', '');
    link.textContent = form[1];
    li.appendChild(link);
  });
  return li;
}

// ---------------------------------------------------------------------------
// Pending capture layout (with polling)
// ---------------------------------------------------------------------------

function renderDetailPending(view, id, statusData) {
  view.appendChild(buildBackLink());
  detail_heading(view, statusData && statusData.url);
  view.appendChild(buildStatusBanner('pending'));

  var card = document.createElement('div');
  card.className = 'card detail-card';

  var metaData = {
    id: id,
    status: 'pending',
    url: statusData && statusData.url ? statusData.url : null,
    createdAt: statusData && statusData.createdAt ? statusData.createdAt : null,
  };
  card.appendChild(buildMetadataSection(metaData));

  var pollSection = document.createElement('section');
  pollSection.className = 'section detail-section';

  var pollH2 = document.createElement('h2');
  pollH2.textContent = 'Capture Status';
  pollSection.appendChild(pollH2);

  var pollRow = document.createElement('div');
  pollRow.className = 'detail-poll-row';

  var spinner = document.createElement('div');
  spinner.className = 'detail-spinner';
  spinner.setAttribute('aria-hidden', 'true');
  pollRow.appendChild(spinner);

  var pollLabel = document.createElement('span');
  pollLabel.id = 'detail-poll-label';
  pollLabel.className = 'detail-poll-label';
  pollLabel.textContent = 'Capturing... 0s';
  pollRow.appendChild(pollLabel);

  pollSection.appendChild(pollRow);
  card.appendChild(pollSection);
  view.appendChild(card);

  // Elapsed timer
  var startedAt = Date.now();
  var elapsedTimer = setInterval(function() {
    var el = document.getElementById('detail-poll-label');
    if (!el) {
      clearInterval(elapsedTimer);
      return;
    }
    var secs = Math.floor((Date.now() - startedAt) / 1000);
    el.textContent = 'Capturing... ' + secs + 's';
  }, 1000);

  startPolling(id, function(update) {
    clearInterval(elapsedTimer);

    if (update.status === 'complete') {
      fetchAndRenderDetail(id, 'Capture complete.');
    } else if (update.status === 'failed') {
      var v = detail_clear();
      if (!v) return;
      renderDetailFailed(v, id, {
        id: id,
        status: 'failed',
        url: metaData.url,
        createdAt: metaData.createdAt,
        error: update.error || null,
        retryable: update.retryable || false,
      });
      detail_announce('Capture failed.');
    } else if (update.status === 'timeout') {
      var v2 = detail_clear();
      if (!v2) return;
      renderDetailError(v2, 'The capture is taking longer than expected. Try refreshing the page.');
    } else if (update.status === 'poll_error') {
      var v3 = detail_clear();
      if (!v3) return;
      renderDetailError(v3, update.message || 'Could not check capture status.');
    }
  });
}

// ---------------------------------------------------------------------------
// Failed capture layout
// ---------------------------------------------------------------------------

// Another attempt can help when WRL itself calls the failure one that passes
// (retryable), or used all its attempts on it, which is what these texts say.
function detail_worthTryingAgain(data) {
  if (!data.url) return false;
  return Boolean(data.retryable) || /(WRL tried \\d+ times\\.|failed \\d+ times without a recorded reason\\.)$/.test(data.error || '');
}

// The way on from a failed capture (phase 0332): another attempt when that can
// help, and always a file the user saved.
function detail_failedNextSection(data) {
  var section = document.createElement('section');
  section.className = 'section detail-section detail-next';
  var h2 = document.createElement('h2');
  h2.textContent = 'What you can do';
  section.appendChild(h2);

  if (detail_worthTryingAgain(data)) {
    var again = document.createElement('p');
    again.textContent = 'The page may load on another attempt. ';
    var againBtn = document.createElement('button');
    againBtn.type = 'button';
    againBtn.className = 'btn btn--ghost btn--sm';
    againBtn.textContent = 'Try again';
    again.appendChild(againBtn);
    section.appendChild(again);
    var problem = document.createElement('p');
    problem.className = 'detail-again-error';
    problem.setAttribute('role', 'alert');
    section.appendChild(problem);
    againBtn.addEventListener('click', function() { detail_tryAgain(data.url, againBtn, problem); });
  }

  var own = document.createElement('p');
  own.textContent = 'If the page opens in your own browser, save it there as a screenshot or PDF. WRL signs the file and the time, and the file stays on your device. ';
  own.appendChild(submit_ownFileLink(data.url));
  section.appendChild(own);
  return section;
}

function detail_tryAgain(url, button, problem) {
  button.disabled = true;
  problem.textContent = '';
  apiFetch('/v1/captures', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: url })
  }).then(function(res) {
    return res.json().catch(function() { return null; }).then(function(body) {
      if (!res.ok || !body || !body.id) throw new Error((body && body.detail) || 'The capture did not start (HTTP ' + res.status + ').');
      location.hash = '#/captures/' + body.id;
    });
  }).catch(function(err) {
    button.disabled = false;
    problem.textContent = err.message === 'fetch_timeout' ? 'No answer from WRL. Look at your captures before you try again.' : err.message;
  });
}

function renderDetailFailed(view, id, data) {
  view.appendChild(buildBackLink());
  detail_heading(view, data.url);
  view.appendChild(buildStatusBanner('failed'));

  var card = document.createElement('div');
  card.className = 'card detail-card';

  card.appendChild(buildMetadataSection(data));

  if (data.error) {
    var errorSection = document.createElement('section');
    errorSection.className = 'section detail-section';

    var errH2 = document.createElement('h2');
    errH2.textContent = 'Error';
    errorSection.appendChild(errH2);

    var errDiv = document.createElement('div');
    errDiv.className = 'alert alert--error';
    errDiv.setAttribute('role', 'alert');
    var errMsg = typeof data.error === 'string' ? data.error : String(data.error);
    errDiv.textContent = errMsg.length > 200 ? errMsg.slice(0, 200) + '...' : errMsg;
    errorSection.appendChild(errDiv);

    card.appendChild(errorSection);
  }

  card.appendChild(detail_failedNextSection(data));
  card.appendChild(detail_deleteSection(data, 'WRL deletes the address of the page and the error. This can\\u2019t be undone.'));

  view.appendChild(card);
}

// ---------------------------------------------------------------------------
// Error states (fetch failures, not-found)
// ---------------------------------------------------------------------------

function renderDetailNotFound(view) {
  view.appendChild(buildBackLink());

  var msg = document.createElement('div');
  msg.className = 'alert alert--error detail-not-found';
  msg.setAttribute('role', 'alert');
  msg.textContent = 'Capture not found.';
  view.appendChild(msg);
}

function renderDetailError(view, message) {
  view.appendChild(buildBackLink());

  var msg = document.createElement('div');
  msg.className = 'alert alert--error';
  msg.setAttribute('role', 'alert');
  msg.textContent = message || 'An error occurred loading this capture.';
  view.appendChild(msg);

  var retryBtn = document.createElement('button');
  retryBtn.type = 'button';
  retryBtn.className = 'btn btn--ghost detail-retry-btn';
  retryBtn.textContent = 'Retry';
  retryBtn.addEventListener('click', function() {
    var idMatch = location.hash.match(/^#\\/captures\\/(cap_[a-f0-9]{32})$/);
    if (idMatch) {
      renderDetail(idMatch[1]);
      mountDetail(idMatch[1]);
    }
  });
  view.appendChild(retryBtn);
}

// ---------------------------------------------------------------------------
// Loading state
// ---------------------------------------------------------------------------

function renderDetailLoading(view) {
  var wrap = document.createElement('div');
  wrap.className = 'detail-loading';
  wrap.setAttribute('role', 'status');
  wrap.setAttribute('aria-label', 'Loading capture');

  var spinner = document.createElement('div');
  spinner.className = 'detail-spinner';
  spinner.setAttribute('aria-hidden', 'true');
  wrap.appendChild(spinner);

  var txt = document.createElement('p');
  txt.className = 'detail-loading-text';
  txt.textContent = 'Loading capture...';
  wrap.appendChild(txt);

  view.appendChild(wrap);
}

// ---------------------------------------------------------------------------
// Fetch dispatch -- tries complete endpoint, falls back to status for pending/failed
// ---------------------------------------------------------------------------

// news: what to announce once the complete capture is there
function fetchAndRenderDetail(id, news) {
  var view = detail_clear();
  if (!view) return;
  renderDetailLoading(view);

  apiFetch('/v1/captures/' + id).then(function(res) {
    if (!res) return; // 401 handled by apiFetch -- redirects to auth gate

    if (res.ok) {
      res.json().then(function(data) {
        var v = detail_clear();
        if (!v) return;
        renderDetailComplete(v, id, data);
        if (news) detail_announce(news);
      }).catch(function() {
        var v = detail_clear();
        if (!v) return;
        renderDetailError(v, 'Could not parse capture data.');
      });
      return;
    }

    if (res.status === 410) {
      res.json().then(function(kept) {
        var gone = document.getElementById('view');
        // Safe: clearing the view container before re-render
        gone.innerHTML = '';
        detail_renderDeleted(gone, kept);
      });
      return;
    }

    if (res.status === 404) {
      // Could be pending/failed -- check status endpoint to distinguish
      apiFetch('/v1/captures/' + id + '/status').then(function(statusRes) {
        if (!statusRes) return;

        if (statusRes.ok) {
          statusRes.json().then(function(statusData) {
            var v = detail_clear();
            if (!v) return;

            if (statusData.status === 'pending') {
              renderDetailPending(v, id, statusData);
              detail_announce('Capturing.');
            } else if (statusData.status === 'failed') {
              renderDetailFailed(v, id, {
                id: id,
                status: 'failed',
                url: statusData.url || null,
                createdAt: statusData.createdAt || null,
                failedAt: statusData.failedAt || null,
                error: statusData.error || null,
                retryable: statusData.retryable || false,
              });
            } else if (statusData.status === 'complete') {
              // Race condition: completed between the two requests -- retry
              fetchAndRenderDetail(id);
            } else {
              renderDetailNotFound(v);
              document.title = 'Capture Not Found - Web Resource Ledger';
            }
          }).catch(function() {
            var v = detail_clear();
            if (!v) return;
            renderDetailNotFound(v);
          });
        } else if (statusRes.status === 404) {
          var v = detail_clear();
          if (!v) return;
          renderDetailNotFound(v);
          document.title = 'Capture Not Found - Web Resource Ledger';
        } else {
          var v = detail_clear();
          if (!v) return;
          renderDetailError(v, 'Could not load capture (HTTP ' + statusRes.status + ').');
        }
      }).catch(function(err) {
        var v = detail_clear();
        if (!v) return;
        var msg = (err && err.message === 'fetch_timeout')
          ? 'Connection timed out. Check your network and try again.'
          : 'Connection failed. Check your network and try again.';
        renderDetailError(v, msg);
      });
      return;
    }

    // Other HTTP error from the complete endpoint
    var v = detail_clear();
    if (!v) return;
    renderDetailError(v, 'Could not load capture (HTTP ' + res.status + ').');
  }).catch(function(err) {
    var v = detail_clear();
    if (!v) return;
    var msg = (err && err.message === 'fetch_timeout')
      ? 'Connection timed out. Check your network and try again.'
      : 'Connection failed. Check your network and try again.';
    renderDetailError(v, msg);
  });
}

// ---------------------------------------------------------------------------
// Public entry points -- called by the hash router
// ---------------------------------------------------------------------------

function renderDetail(id) {
  var view = document.getElementById('view');
  // Safe: clearing the view container
  view.innerHTML = '';
  _detailLiveEl = cases_el('div', 'sr-only');
  _detailLiveEl.setAttribute('role', 'status');
  _detailLiveEl.setAttribute('aria-live', 'polite');
  view.appendChild(_detailLiveEl);
  document.title = 'Capture Detail - Web Resource Ledger';
  renderDetailLoading(view);
}

function mountDetail(id) {
  fetchAndRenderDetail(id);
}
`;
