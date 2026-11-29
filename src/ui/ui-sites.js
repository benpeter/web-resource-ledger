// tva
// Sites view (phase 0223): the account's captures grouped by website (host)
// and shown as a tree of pages. Data from GET /v1/sites, /v1/sites/{host} and
// /v1/sites/{host}/pages. All names carry a sites_ prefix because every view
// shares one script scope.
//
// Accessibility: the tree is nested lists with one button per folder
// (aria-expanded, aria-controls), not role="tree"; state is text plus a badge,
// never colour alone; counts are announced through a live region.
//
// Tests: test/ui-sites.test.js

export const SITES_JS = `
// ---------------------------------------------------------------------------
// Pure helpers (tested in test/ui-sites.test.js)
// ---------------------------------------------------------------------------

var SITES_ATTENTION = { failed: true, error_status: true, partial: true };
var SITES_FOLDER_PAGE_SIZE = 200;

function sites_newNode(name, path) {
  return {
    name: name,
    path: path,
    pages: [],
    children: {},
    sums: { pages: 0, captures: 0, attention: 0, lastCaptureAt: null, lastChangeAt: null },
  };
}

function sites_later(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return a > b ? a : b;
}

// Pages (rows of GET /v1/sites/{host}/pages) to a tree by path segment.
// '/a', '/a/' and '/a?x=1' are three pages of node 'a'; '/' is a page of the
// root. Each node sums its subtree.
function sites_buildTree(pages) {
  var root = sites_newNode('', '/');
  for (var i = 0; i < pages.length; i++) {
    var p = pages[i];
    var path = (p.path || '/').split('?')[0].split('#')[0];
    var segments = path.split('/').filter(function(s) { return s !== ''; });
    var node = root;
    var trail = [node];
    var prefix = '/';
    for (var j = 0; j < segments.length; j++) {
      prefix += segments[j] + '/';
      if (!Object.prototype.hasOwnProperty.call(node.children, segments[j])) {
        node.children[segments[j]] = sites_newNode(segments[j], prefix);
      }
      node = node.children[segments[j]];
      trail.push(node);
    }
    node.pages.push(p);
    for (var k = 0; k < trail.length; k++) {
      var s = trail[k].sums;
      s.pages += 1;
      s.captures += p.captures || 0;
      if (SITES_ATTENTION[p.state]) s.attention += 1;
      s.lastCaptureAt = sites_later(s.lastCaptureAt, p.lastCaptureAt);
      if (p.versions > 1) s.lastChangeAt = sites_later(s.lastChangeAt, p.lastChangeAt);
    }
  }
  return root;
}

function sites_stateLabel(p) {
  switch (p.state) {
    case 'capturing': return { text: 'Capturing', cls: 'badge--skip' };
    case 'failed': return { text: 'Failed', cls: 'badge--fail' };
    case 'error_status': return { text: 'HTTP ' + ((p.last && p.last.httpStatus) || 'error'), cls: 'badge--fail' };
    case 'partial': return { text: 'Partial', cls: 'badge--skip' };
    case 'quarantined': return { text: 'Quarantined', cls: 'badge--fail' };
    default: return { text: 'On record', cls: 'badge--pass' };
  }
}

// Sites with fewer than 3 pages are folded into one line, unless no site has 3.
function sites_foldSites(sites) {
  var main = sites.filter(function(s) { return s.pages >= 3; });
  if (main.length === 0) return { main: sites.slice(), small: [] };
  return { main: main, small: sites.filter(function(s) { return s.pages < 3; }) };
}

function sites_filterPages(pages, filter, query) {
  var q = (query || '').trim().toLowerCase();
  return pages.filter(function(p) {
    if (filter === 'attention' && !SITES_ATTENTION[p.state]) return false;
    if (filter === 'changed' && !(p.versions > 1)) return false;
    if (q && (p.path || '').toLowerCase().indexOf(q) === -1) return false;
    return true;
  });
}

// ---------------------------------------------------------------------------
// View state
// ---------------------------------------------------------------------------

var _sitesLiveEl = null;
var _sitesPages = [];
var _sitesFilter = 'all';
var _sitesQuery = '';
var _sitesTreeSeq = 0;

function sites_announce(message) {
  if (!_sitesLiveEl) return;
  _sitesLiveEl.textContent = '';
  setTimeout(function() { if (_sitesLiveEl) _sitesLiveEl.textContent = message; }, 50);
}

function sites_formatDate(isoStr) {
  if (!isoStr) return '';
  try {
    return new Date(isoStr).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch (e) {
    return isoStr;
  }
}

function sites_timeEl(isoStr) {
  var t = document.createElement('time');
  t.dateTime = isoStr;
  t.title = isoStr;
  t.textContent = sites_formatDate(isoStr);
  return t;
}

function sites_plural(n, word) {
  return n + ' ' + word + (n === 1 ? '' : 's');
}

function sites_view(title) {
  document.title = title + ' \\u2014 WRL';
  var view = document.getElementById('view');
  // Safe: clearing the static view container; no user or API data involved
  view.textContent = '';
  var liveEl = document.createElement('div');
  liveEl.setAttribute('aria-live', 'polite');
  liveEl.setAttribute('aria-atomic', 'true');
  liveEl.className = 'sr-only';
  view.appendChild(liveEl);
  _sitesLiveEl = liveEl;
  return view;
}

function sites_message(parent, text) {
  var p = document.createElement('p');
  p.className = 'sites-empty';
  p.textContent = text;
  parent.appendChild(p);
  return p;
}

// ---------------------------------------------------------------------------
// #/sites -- the list of sites
// ---------------------------------------------------------------------------

function renderSites() {
  var view = sites_view('Sites');
  var h1 = document.createElement('h1');
  h1.className = 'captures-heading';
  h1.tabIndex = -1;
  h1.textContent = 'Sites';
  view.appendChild(h1);

  var intro = document.createElement('p');
  intro.className = 'sites-intro';
  intro.textContent = 'Your captures grouped by website. Every capture belongs to the site of its URL, however it was made.';
  view.appendChild(intro);

  var list = document.createElement('div');
  list.id = 'sites-list';
  list.setAttribute('aria-busy', 'true');
  view.appendChild(list);
  sites_message(list, 'Loading sites\\u2026');
}

function sites_siteRow(site) {
  var li = document.createElement('li');
  li.className = 'sites-row';
  var a = document.createElement('a');
  a.className = 'sites-host';
  a.href = '#/sites/' + encodeURIComponent(site.host);
  a.textContent = site.host;
  li.appendChild(a);
  var meta = document.createElement('span');
  meta.className = 'sites-meta';
  meta.appendChild(document.createTextNode(
    sites_plural(site.pages, 'page') + ' \\u00b7 ' + sites_plural(site.captures, 'capture') +
    (site.lastCaptureAt ? ' \\u00b7 last capture ' : '')));
  if (site.lastCaptureAt) meta.appendChild(sites_timeEl(site.lastCaptureAt));
  li.appendChild(meta);
  return li;
}

function mountSites() {
  apiFetch('/v1/sites').then(function(res) {
    if (!res) return;
    if (!res.ok) throw new Error('status ' + res.status);
    return res.json();
  }).then(function(body) {
    if (!body) return;
    var list = document.getElementById('sites-list');
    if (!list) return;
    list.textContent = '';
    list.removeAttribute('aria-busy');
    var sites = body.data || [];
    if (sites.length === 0) {
      var empty = sites_message(list, 'No captures yet. Capture the pages of your website from its sitemap under ');
      var link = document.createElement('a');
      link.href = '#/captures';
      link.textContent = 'Captures';
      empty.appendChild(link);
      empty.appendChild(document.createTextNode(', and it shows up here.'));
      sites_announce('No sites yet.');
      return;
    }
    var folded = sites_foldSites(sites);
    var ul = document.createElement('ul');
    ul.className = 'sites-rows';
    folded.main.forEach(function(s) { ul.appendChild(sites_siteRow(s)); });
    list.appendChild(ul);
    if (folded.small.length > 0) {
      var more = document.createElement('button');
      more.type = 'button';
      more.className = 'btn btn--ghost btn--sm sites-more';
      more.setAttribute('aria-expanded', 'false');
      more.setAttribute('aria-controls', 'sites-small');
      more.textContent = sites_plural(folded.small.length, 'other site') + ' with 1 or 2 pages';
      var smallUl = document.createElement('ul');
      smallUl.className = 'sites-rows';
      smallUl.id = 'sites-small';
      smallUl.hidden = true;
      folded.small.forEach(function(s) { smallUl.appendChild(sites_siteRow(s)); });
      more.addEventListener('click', function() {
        var open = more.getAttribute('aria-expanded') === 'true';
        more.setAttribute('aria-expanded', open ? 'false' : 'true');
        smallUl.hidden = open;
      });
      list.appendChild(more);
      list.appendChild(smallUl);
    }
    sites_announce(sites_plural(sites.length, 'site') + '.');
  }).catch(function() {
    var list = document.getElementById('sites-list');
    if (!list) return;
    list.textContent = '';
    list.removeAttribute('aria-busy');
    sites_message(list, 'Could not load your sites. Reload the page to try again.');
  });
}

// ---------------------------------------------------------------------------
// #/sites/{host} -- the tree of one site
// ---------------------------------------------------------------------------

function renderSite(host) {
  var view = sites_view(host);
  _sitesPages = [];
  _sitesFilter = 'all';
  _sitesQuery = '';

  var back = document.createElement('a');
  back.href = '#/sites';
  back.className = 'detail-back-link';
  back.textContent = '\\u2190 All sites';
  view.appendChild(back);

  var h1 = document.createElement('h1');
  h1.className = 'captures-heading';
  h1.tabIndex = -1;
  h1.textContent = host;
  view.appendChild(h1);

  var summary = document.createElement('p');
  summary.id = 'site-summary';
  summary.className = 'sites-summary';
  view.appendChild(summary);

  var controls = document.createElement('div');
  controls.className = 'sites-controls';

  var group = document.createElement('div');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Show');
  group.className = 'sites-filters';
  [['all', 'All pages'], ['attention', 'Needs attention'], ['changed', 'Changed']].forEach(function(f) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn--ghost btn--sm sites-filter';
    b.dataset.filter = f[0];
    b.setAttribute('aria-pressed', f[0] === 'all' ? 'true' : 'false');
    b.textContent = f[1];
    b.addEventListener('click', function() {
      _sitesFilter = f[0];
      var all = group.querySelectorAll('button');
      for (var i = 0; i < all.length; i++) all[i].setAttribute('aria-pressed', all[i] === b ? 'true' : 'false');
      sites_renderPages();
    });
    group.appendChild(b);
  });
  controls.appendChild(group);

  var label = document.createElement('label');
  label.htmlFor = 'sites-search';
  label.className = 'sites-search-label';
  label.textContent = 'Find a page';
  controls.appendChild(label);
  var search = document.createElement('input');
  search.type = 'search';
  search.id = 'sites-search';
  search.className = 'input sites-search';
  search.placeholder = '/pricing';
  search.autocomplete = 'off';
  search.addEventListener('input', function() {
    _sitesQuery = search.value;
    sites_renderPages();
  });
  controls.appendChild(search);
  view.appendChild(controls);

  var pagesEl = document.createElement('div');
  pagesEl.id = 'site-pages';
  pagesEl.setAttribute('aria-busy', 'true');
  view.appendChild(pagesEl);
  sites_message(pagesEl, 'Loading pages\\u2026');
}

function sites_renderSummary(site) {
  var el = document.getElementById('site-summary');
  if (!el) return;
  el.textContent = '';
  el.appendChild(document.createTextNode(
    sites_plural(site.pages, 'page') + ' \\u00b7 ' + sites_plural(site.captures, 'capture') +
    ' \\u00b7 ' + site.attention + ' need' + (site.attention === 1 ? 's' : '') + ' attention'));
  if (site.lastChangeAt) {
    el.appendChild(document.createTextNode(' \\u00b7 last text change '));
    el.appendChild(sites_timeEl(site.lastChangeAt));
  }
  if (site.lastCaptureAt) {
    el.appendChild(document.createTextNode(' \\u00b7 last capture '));
    el.appendChild(sites_timeEl(site.lastCaptureAt));
  }
  var attentionBtn = document.querySelector('.sites-filter[data-filter="attention"]');
  if (attentionBtn) attentionBtn.textContent = 'Needs attention (' + site.attention + ')';
}

function sites_pageRow(p, showFullPath) {
  var li = document.createElement('li');
  li.className = 'sites-page';
  var a = document.createElement('a');
  a.className = 'sites-page-link';
  a.href = '#/captures/' + encodeURIComponent(p.last.id);
  a.textContent = showFullPath ? p.path : (p.path.length > 1 ? p.path : '/');
  a.setAttribute('aria-label', p.url + ', latest capture');
  li.appendChild(a);

  var label = sites_stateLabel(p);
  var badge = document.createElement('span');
  badge.className = 'badge ' + label.cls;
  badge.textContent = label.text;
  li.appendChild(badge);

  var meta = document.createElement('span');
  meta.className = 'sites-meta';
  var parts = [sites_plural(p.captures, 'capture'), sites_plural(p.versions, 'version')];
  meta.appendChild(document.createTextNode(parts.join(' \\u00b7 ')));
  if (p.versions > 1 && p.lastChangeAt) {
    meta.appendChild(document.createTextNode(' \\u00b7 changed '));
    meta.appendChild(sites_timeEl(p.lastChangeAt));
  }
  if (p.lastCaptureAt) {
    meta.appendChild(document.createTextNode(' \\u00b7 last capture '));
    meta.appendChild(sites_timeEl(p.lastCaptureAt));
  }
  li.appendChild(meta);
  return li;
}

function sites_folderRow(node) {
  var li = document.createElement('li');
  li.className = 'sites-folder';
  var listId = 'sites-folder-' + (++_sitesTreeSeq);
  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'sites-folder-toggle';
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', listId);
  btn.textContent = node.name + '/';
  li.appendChild(btn);

  var meta = document.createElement('span');
  meta.className = 'sites-meta';
  meta.appendChild(document.createTextNode(
    sites_plural(node.sums.pages, 'page') + ' \\u00b7 ' + sites_plural(node.sums.captures, 'capture')));
  if (node.sums.attention > 0) {
    meta.appendChild(document.createTextNode(' \\u00b7 ' + node.sums.attention + ' need' + (node.sums.attention === 1 ? 's' : '') + ' attention'));
  }
  if (node.sums.lastCaptureAt) {
    meta.appendChild(document.createTextNode(' \\u00b7 last capture '));
    meta.appendChild(sites_timeEl(node.sums.lastCaptureAt));
  }
  li.appendChild(meta);

  var ul = document.createElement('ul');
  ul.id = listId;
  ul.className = 'sites-tree';
  ul.hidden = true;
  li.appendChild(ul);
  var filled = false;
  btn.addEventListener('click', function() {
    var open = btn.getAttribute('aria-expanded') === 'true';
    if (!open && !filled) {
      sites_fillNode(ul, node);
      filled = true;
    }
    btn.setAttribute('aria-expanded', open ? 'false' : 'true');
    ul.hidden = open;
  });
  return li;
}

// Rows of one node: its own pages first, then subfolders and single pages by
// name. A child with no children and one page is shown as that page.
function sites_fillNode(ul, node) {
  node.pages.forEach(function(p) { ul.appendChild(sites_pageRow(p, true)); });
  var names = Object.keys(node.children).sort();
  var shown = 0;
  function addRows(limit) {
    var end = Math.min(names.length, shown + limit);
    for (; shown < end; shown++) {
      var child = node.children[names[shown]];
      if (Object.keys(child.children).length === 0 && child.pages.length === 1) {
        ul.appendChild(sites_pageRow(child.pages[0], true));
      } else {
        ul.appendChild(sites_folderRow(child));
      }
    }
  }
  addRows(SITES_FOLDER_PAGE_SIZE);
  if (shown < names.length) {
    var moreLi = document.createElement('li');
    var more = document.createElement('button');
    more.type = 'button';
    more.className = 'btn btn--ghost btn--sm';
    more.textContent = 'Show ' + Math.min(SITES_FOLDER_PAGE_SIZE, names.length - shown) + ' more';
    more.addEventListener('click', function() {
      moreLi.remove();
      addRows(SITES_FOLDER_PAGE_SIZE);
      if (shown < names.length) {
        more.textContent = 'Show ' + Math.min(SITES_FOLDER_PAGE_SIZE, names.length - shown) + ' more';
        ul.appendChild(moreLi);
      }
    });
    moreLi.appendChild(more);
    ul.appendChild(moreLi);
  }
}

function sites_renderPages() {
  var el = document.getElementById('site-pages');
  if (!el) return;
  el.textContent = '';
  el.removeAttribute('aria-busy');
  _sitesTreeSeq = 0;
  if (_sitesFilter === 'all' && !_sitesQuery.trim()) {
    var ul = document.createElement('ul');
    ul.className = 'sites-tree sites-tree--root';
    sites_fillNode(ul, sites_buildTree(_sitesPages));
    el.appendChild(ul);
    return;
  }
  var matches = sites_filterPages(_sitesPages, _sitesFilter, _sitesQuery);
  if (matches.length === 0) {
    sites_message(el, _sitesFilter === 'attention' && !_sitesQuery.trim() ? 'No pages need attention.' : 'No pages match.');
  } else {
    var flat = document.createElement('ul');
    flat.className = 'sites-tree';
    matches.forEach(function(p) { flat.appendChild(sites_pageRow(p, true)); });
    el.appendChild(flat);
  }
  sites_announce(sites_plural(matches.length, 'page') + ' shown.');
}

function mountSite(host) {
  var path = '/v1/sites/' + encodeURIComponent(host);
  Promise.all([
    apiFetch(path),
    apiFetch(path + '/pages?limit=5000'),
  ]).then(function(responses) {
    if (!responses[0] || !responses[1]) return null;
    if (responses[0].status === 404) return { notFound: true };
    if (!responses[0].ok || !responses[1].ok) throw new Error('status');
    return Promise.all([responses[0].json(), responses[1].json()]);
  }).then(function(result) {
    if (!result) return;
    var el = document.getElementById('site-pages');
    if (!el) return;
    if (result.notFound) {
      el.textContent = '';
      el.removeAttribute('aria-busy');
      sites_message(el, 'Your account has no captures of ' + host + '.');
      return;
    }
    sites_renderSummary(result[0]);
    _sitesPages = result[1].data || [];
    sites_renderPages();
    if (result[1].next) {
      sites_message(el, 'This site has more than 5,000 pages. The tree shows the first 5,000 in URL order.');
    }
    sites_announce(sites_plural(result[0].pages, 'page') + ', ' + result[0].attention + ' need attention.');
  }).catch(function() {
    var el = document.getElementById('site-pages');
    if (!el) return;
    el.textContent = '';
    el.removeAttribute('aria-busy');
    sites_message(el, 'Could not load this site. Reload the page to try again.');
  });
}
`;
