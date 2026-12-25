// tva
// Capture detail view for WRL Web UI.

export const DETAIL_VIEW_JS = `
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

function buildBackLink() {
  var back = document.createElement('a');
  back.href = '#/captures';
  back.className = 'detail-back-link';
  back.textContent = 'Back to captures';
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
    urlLink.textContent = data.url || '';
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
    finalUrlText.textContent = data.render.finalUrl;
    addDataRow(grid, 'Final Address', finalUrlText);
  }

  // Capture ID
  var idSpan = document.createElement('span');
  idSpan.className = 'text-mono';
  idSpan.textContent = data.id || '';
  addDataRow(grid, 'Capture ID', idSpan);

  // Status
  addDataRow(grid, 'Status', data.status || '');

  // Created at
  if (data.createdAt) {
    addDataRow(grid, 'Created', formatDatetime(data.createdAt));
  }

  // Completed at
  if (data.completedAt) {
    addDataRow(grid, 'Completed', formatDatetime(data.completedAt));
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
    addDataRow(grid, 'HTTP Status', data.render.httpStatus >= 400
      ? data.render.httpStatus + ' (the capture shows an error page or a block page)'
      : String(data.render.httpStatus));
  }

  // The page asks the visitor to log in (phase 0307)
  var loginText = detail_loginWallText(data.render);
  if (loginText) addDataRow(grid, 'Login', loginText);

  // Which screenshot stands in for the last one of the whole page (phase 0308)
  var fallbackText = detail_screenshotFallbackText(data.render);
  if (fallbackText) addDataRow(grid, 'Screenshot', fallbackText);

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

// ---------------------------------------------------------------------------
// Compare captures -- inline picker for arbitrary diff comparison
// ---------------------------------------------------------------------------

// What the visitor sees when a page asks for a login. null when it doesn't.
function detail_loginWallText(render) {
  if (render && render.loginWall === 'dialog') return 'A login dialog was open over the page';
  if (render && render.loginWall === 'form') return 'The page is a login form';
  return null;
}

// Why the screenshot isn't the last one of the whole page. null when it is.
function detail_screenshotFallbackText(render) {
  if (render && render.screenshotFallback === 'window') return 'Only the part in the window. The browser could not take the whole page';
  if (render && render.screenshotFallback === 'earlier') return 'From before the cookie banner was answered or the page changed, as is the HTML. The page then stopped answering';
  return null;
}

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
  list.setAttribute('aria-label', 'Captures of this URL');
  picker.appendChild(list);

  // Load more button
  var moreBtn = document.createElement('button');
  moreBtn.type = 'button';
  moreBtn.className = 'btn btn--ghost compare-picker-more';
  moreBtn.textContent = 'Load more';
  moreBtn.hidden = true;
  picker.appendChild(moreBtn);

  section.appendChild(picker);

  // State
  var loaded = false;
  var cursor = null;

  toggleBtn.addEventListener('click', function() {
    var expanded = picker.hidden;
    picker.hidden = !expanded;
    toggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');

    if (expanded && !loaded) {
      loaded = true;
      loadCompareCaptures(data.url, currentId, data.createdAt, list, moreBtn, statusRegion, null);
    }

    if (expanded) {
      // Focus first non-current link in the list
      setTimeout(function() {
        var first = list.querySelector('a.compare-picker-item:not(.compare-picker-item--current)');
        if (first) first.focus();
      }, 0);
    }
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
    if (cursor) {
      loadCompareCaptures(data.url, currentId, data.createdAt, list, moreBtn, statusRegion, cursor);
    }
  });

  // Store cursor setter on moreBtn for loadCaptures to update
  moreBtn._setCursor = function(c) { cursor = c; };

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

function loadCompareCaptures(url, currentId, currentCreatedAt, list, moreBtn, statusRegion, cursorParam) {
  // Show loading state
  if (!cursorParam) {
    statusRegion.textContent = 'Loading captures\u2026';
    var spinner = document.createElement('div');
    spinner.className = 'detail-spinner';
    spinner.setAttribute('aria-hidden', 'true');
    list.parentNode.insertBefore(spinner, list);
  }

  var apiUrl = '/v1/captures?url=' + encodeURIComponent(url)
    + '&status=complete&limit=20&sort=-created_at';
  if (cursorParam) {
    apiUrl += '&cursor=' + encodeURIComponent(cursorParam);
  }

  apiFetch(apiUrl).then(function(res) {
    // Remove spinner if present
    var sp = list.parentNode.querySelector('.detail-spinner');
    if (sp) sp.remove();

    if (!res || !res.ok) {
      statusRegion.textContent = 'Could not load captures.';
      return;
    }
    res.json().then(function(body) {
      var captures = body.data || [];

      // Client-side exact URL filter (API uses prefix matching)
      captures = captures.filter(function(c) { return c.url === url; });

      if (!cursorParam && captures.length === 0) {
        // No other captures -- hide the entire section
        var section = list.closest('.compare-section');
        if (section) {
          // Only hide the toggle and picker, keep quick-compare if present
          var toggle = section.querySelector('.compare-toggle');
          if (toggle) toggle.hidden = true;
          list.parentNode.hidden = true;
        }
        statusRegion.textContent = '';
        return;
      }

      var count = 0;
      for (var i = 0; i < captures.length; i++) {
        var cap = captures[i];
        var li = document.createElement('li');

        if (cap.id === currentId) {
          // Current capture -- show but disabled
          var span = document.createElement('span');
          span.className = 'compare-picker-item compare-picker-item--current';

          var dateSpan = document.createElement('span');
          dateSpan.className = 'compare-picker-item-date';
          dateSpan.textContent = formatDatetime(cap.createdAt);
          span.appendChild(dateSpan);

          var badge = document.createElement('span');
          badge.className = 'compare-picker-item-badge';
          badge.textContent = '(current)';
          span.appendChild(badge);

          li.appendChild(span);
        } else {
          // Selectable capture -- link to diff view
          var a = document.createElement('a');
          a.className = 'compare-picker-item';

          // Order by date: base (older) first, target (newer) second
          var currentDate = new Date(currentCreatedAt);
          var capDate = new Date(cap.createdAt);
          if (capDate < currentDate) {
            a.href = '#/diff/' + cap.id + '/' + currentId;
          } else {
            a.href = '#/diff/' + currentId + '/' + cap.id;
          }

          var aDate = document.createElement('span');
          aDate.className = 'compare-picker-item-date';
          aDate.textContent = formatDatetime(cap.createdAt);
          a.appendChild(aDate);

          if (cap.scheduleId) {
            var sBadge = document.createElement('span');
            sBadge.className = 'compare-picker-item-badge compare-picker-item-badge--scheduled';
            sBadge.textContent = 'Scheduled';
            a.appendChild(sBadge);
          }

          li.appendChild(a);
          count++;
        }

        list.appendChild(li);
      }

      // If all captures were the current one, hide the picker
      if (count === 0 && !cursorParam) {
        var section = list.closest('.compare-section');
        if (section) {
          var toggle = section.querySelector('.compare-toggle');
          if (toggle) toggle.hidden = true;
          list.parentNode.hidden = true;
        }
        statusRegion.textContent = '';
        return;
      }

      // Update status for screen readers
      if (!cursorParam) {
        statusRegion.textContent = count + ' capture' + (count !== 1 ? 's' : '') + ' available';
      } else {
        statusRegion.textContent = count + ' more capture' + (count !== 1 ? 's' : '') + ' loaded';
      }

      // Pagination
      if (body.pagination && body.pagination.hasMore && body.pagination.cursor) {
        moreBtn.hidden = false;
        moreBtn._setCursor(body.pagination.cursor);
      } else {
        moreBtn.hidden = true;
      }
    }).catch(function() {
      statusRegion.textContent = 'Could not load captures.';
    });
  }).catch(function() {
    var sp = list.parentNode.querySelector('.detail-spinner');
    if (sp) sp.remove();
    statusRegion.textContent = 'Could not load captures.';
  });
}

// ---------------------------------------------------------------------------
// Full (complete) capture layout
// ---------------------------------------------------------------------------

function renderDetailComplete(view, id, data) {
  // Back link
  view.appendChild(buildBackLink());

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
      afterImg.alt = 'After consent screenshot of ' + (data.url || '');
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
      singleImg.alt = 'Screenshot of ' + (data.url || '');
      singleImg.className = 'detail-screenshot-img';
      singleFigure.appendChild(singleImg);
      screenshotSection.appendChild(singleFigure);
    }

    card.appendChild(screenshotSection);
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
    addArtifactLink('HTML snapshot', '/v1/captures/' + id + '/artifacts/html');
  }
  addArtifactLink('HTTP headers', '/v1/captures/' + id + '/artifacts/headers');
  if (data.wacz) {
    addArtifactLink('WACZ archive', '/v1/captures/' + id + '/artifacts/wacz');

    var certLi = document.createElement('li');
    certLi.className = 'detail-artifact-cert';
    var certLink = document.createElement('a');
    certLink.href = '/v1/captures/' + id + '/certificate';
    certLink.className = 'btn btn--ghost';
    certLink.setAttribute('download', '');
    certLink.textContent = 'Download Certificate (PDF)';
    certLi.appendChild(certLink);
    artList.appendChild(certLi);
  }

  artifactsSection.appendChild(artList);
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
  }

  view.appendChild(card);
}

// ---------------------------------------------------------------------------
// Pending capture layout (with polling)
// ---------------------------------------------------------------------------

function renderDetailPending(view, id, statusData) {
  view.appendChild(buildBackLink());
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
  pollLabel.setAttribute('role', 'status');
  pollLabel.setAttribute('aria-live', 'polite');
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
      fetchAndRenderDetail(id);
    } else if (update.status === 'failed') {
      var v = document.getElementById('view');
      if (!v) return;
      // Safe: clearing the view container before re-render
      v.innerHTML = '';
      renderDetailFailed(v, id, {
        id: id,
        status: 'failed',
        url: metaData.url,
        createdAt: metaData.createdAt,
        error: update.error || null,
        retryable: update.retryable || false,
      });
    } else if (update.status === 'timeout') {
      var v2 = document.getElementById('view');
      if (!v2) return;
      // Safe: clearing the view container before re-render
      v2.innerHTML = '';
      renderDetailError(v2, 'The capture is taking longer than expected. Try refreshing the page.');
    } else if (update.status === 'poll_error') {
      var v3 = document.getElementById('view');
      if (!v3) return;
      // Safe: clearing the view container before re-render
      v3.innerHTML = '';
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

function fetchAndRenderDetail(id) {
  var view = document.getElementById('view');
  if (!view) return;
  // Safe: clearing the view container before loading state
  view.innerHTML = '';
  renderDetailLoading(view);

  apiFetch('/v1/captures/' + id).then(function(res) {
    if (!res) return; // 401 handled by apiFetch -- redirects to auth gate

    if (res.ok) {
      res.json().then(function(data) {
        var v = document.getElementById('view');
        if (!v) return;
        // Safe: clearing the view container before re-render
        v.innerHTML = '';
        renderDetailComplete(v, id, data);
        document.title = 'Capture ' + id + ' - Web Resource Ledger';
        var firstFocusable = v.querySelector('a, button, [tabindex="-1"]');
        if (firstFocusable) firstFocusable.focus();
      }).catch(function() {
        var v = document.getElementById('view');
        if (!v) return;
        // Safe: clearing the view container before re-render
        v.innerHTML = '';
        renderDetailError(v, 'Could not parse capture data.');
      });
      return;
    }

    if (res.status === 404) {
      // Could be pending/failed -- check status endpoint to distinguish
      apiFetch('/v1/captures/' + id + '/status').then(function(statusRes) {
        if (!statusRes) return;

        if (statusRes.ok) {
          statusRes.json().then(function(statusData) {
            var v = document.getElementById('view');
            if (!v) return;
            // Safe: clearing the view container before re-render
            v.innerHTML = '';

            if (statusData.status === 'pending') {
              renderDetailPending(v, id, statusData);
              document.title = 'Capture ' + id + ' - Web Resource Ledger';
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
              document.title = 'Capture ' + id + ' - Web Resource Ledger';
            } else if (statusData.status === 'complete') {
              // Race condition: completed between the two requests -- retry
              fetchAndRenderDetail(id);
            } else {
              renderDetailNotFound(v);
              document.title = 'Capture Not Found - Web Resource Ledger';
            }
          }).catch(function() {
            var v = document.getElementById('view');
            if (!v) return;
            // Safe: clearing the view container before re-render
            v.innerHTML = '';
            renderDetailNotFound(v);
          });
        } else if (statusRes.status === 404) {
          var v = document.getElementById('view');
          if (!v) return;
          // Safe: clearing the view container before re-render
          v.innerHTML = '';
          renderDetailNotFound(v);
          document.title = 'Capture Not Found - Web Resource Ledger';
        } else {
          var v = document.getElementById('view');
          if (!v) return;
          // Safe: clearing the view container before re-render
          v.innerHTML = '';
          renderDetailError(v, 'Could not load capture (HTTP ' + statusRes.status + ').');
        }
      }).catch(function(err) {
        var v = document.getElementById('view');
        if (!v) return;
        // Safe: clearing the view container before re-render
        v.innerHTML = '';
        var msg = (err && err.message === 'fetch_timeout')
          ? 'Connection timed out. Check your network and try again.'
          : 'Connection failed. Check your network and try again.';
        renderDetailError(v, msg);
      });
      return;
    }

    // Other HTTP error from the complete endpoint
    var v = document.getElementById('view');
    if (!v) return;
    // Safe: clearing the view container before re-render
    v.innerHTML = '';
    renderDetailError(v, 'Could not load capture (HTTP ' + res.status + ').');
  }).catch(function(err) {
    var v = document.getElementById('view');
    if (!v) return;
    // Safe: clearing the view container before re-render
    v.innerHTML = '';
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
  document.title = 'Capture Detail - Web Resource Ledger';
  renderDetailLoading(view);
}

function mountDetail(id) {
  fetchAndRenderDetail(id);
}
`;
