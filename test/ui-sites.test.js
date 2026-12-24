// tva
/**
 * Sites view (sites PR 4): the pure helpers of the dashboard's site tree,
 * pulled out of the view string the way test/ui-schedules.test.js does.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { htmlDashboard } from '../src/ui/ui-shell.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const buildTree = evalFromSource(SITES_JS, 'sites_buildTree');
const stateLabel = evalFromSource(SITES_JS, 'sites_stateLabel');
const foldSites = evalFromSource(SITES_JS, 'sites_foldSites');
const filterPages = evalFromSource(SITES_JS, 'sites_filterPages');

function page(path, extra = {}) {
  return {
    url: 'https://example.com' + path,
    path,
    state: 'on_record',
    captures: 1,
    versions: 1,
    lastCaptureAt: '2026-11-01T00:00:00.000Z',
    lastChangeAt: '2026-11-01T00:00:00.000Z',
    last: { id: 'cap_' + 'a'.repeat(32), status: 'complete' },
    ...extra,
  };
}

describe('SITES_SOURCE_LABEL', () => {
  it('names each way a capture can start', () => {
    expect(evalFromSource(SITES_JS, 'SITES_SOURCE_LABEL')).toEqual({
      publish: 'on publish', check: 'site check', schedule: 'schedule', crawl: 'by a crawl', request: 'by request',
    });
  });
});

describe('sites_buildTree', () => {
  it('puts / on the root and nests the rest by path segment', () => {
    const tree = buildTree([page('/'), page('/blog/a'), page('/blog/b'), page('/about')]);
    expect(tree.pages.map((p) => p.path)).toEqual(['/']);
    expect(Object.keys(tree.children).sort()).toEqual(['about', 'blog']);
    expect(tree.children.blog.children.a.pages[0].path).toBe('/blog/a');
    expect(tree.children.blog.path).toBe('/blog/');
  });

  it('sums each folder: pages, captures, attention, latest capture and change', () => {
    const tree = buildTree([
      page('/blog/a', { captures: 3, versions: 2, lastCaptureAt: '2026-11-03T00:00:00.000Z', lastChangeAt: '2026-11-02T00:00:00.000Z' }),
      page('/blog/b', { captures: 2, state: 'failed', lastCaptureAt: '2026-11-01T00:00:00.000Z' }),
      page('/blog/2026/c', { state: 'partial' }),
    ]);
    expect(tree.children.blog.sums).toEqual({
      pages: 3,
      captures: 6,
      attention: 2,
      lastCaptureAt: '2026-11-03T00:00:00.000Z',
      lastChangeAt: '2026-11-02T00:00:00.000Z',
    });
    expect(tree.sums.pages).toBe(3);
  });

  it('keeps /a, /a/ and /a?x=1 as three pages of one node, and a folder that is also a page', () => {
    const tree = buildTree([page('/a'), page('/a/'), page('/a?x=1'), page('/a/b')]);
    const a = tree.children.a;
    expect(a.pages.map((p) => p.path)).toEqual(['/a', '/a/', '/a?x=1']);
    expect(Object.keys(a.children)).toEqual(['b']);
    expect(a.sums.pages).toBe(4);
  });

  it('builds 2,000 pages quickly', () => {
    const pages = [];
    for (let i = 0; i < 2000; i++) pages.push(page(`/section-${i % 20}/item-${i}`));
    const t0 = Date.now();
    const tree = buildTree(pages);
    expect(Date.now() - t0).toBeLessThan(500);
    expect(Object.keys(tree.children).length).toBe(20);
    expect(tree.sums.pages).toBe(2000);
  });
});

describe('sites_stateLabel', () => {
  it('gives each state a text and a badge class, with the HTTP status for error pages', () => {
    expect(stateLabel(page('/'))).toEqual({ text: 'On record', cls: 'badge--pass' });
    expect(stateLabel(page('/', { state: 'error_status', last: { httpStatus: 404 } }))).toEqual({ text: 'HTTP 404', cls: 'badge--fail' });
    expect(stateLabel(page('/', { state: 'failed' })).cls).toBe('badge--fail');
    expect(stateLabel(page('/', { state: 'partial' })).text).toBe('Partial');
    expect(stateLabel(page('/', { state: 'capturing' })).text).toBe('Capturing');
    expect(stateLabel(page('/', { state: 'quarantined' })).text).toBe('Quarantined');
  });
});

describe('sites_foldSites', () => {
  it('keeps sites with 3 pages or more and folds the others', () => {
    const { main, small } = foldSites([
      { host: 'a.example', pages: 40 },
      { host: 'b.example', pages: 3 },
      { host: 'c.example', pages: 2 },
      { host: 'd.example', pages: 1 },
    ]);
    expect(main.map((s) => s.host)).toEqual(['a.example', 'b.example']);
    expect(small.map((s) => s.host)).toEqual(['c.example', 'd.example']);
  });

  it('shows everything when no site has 3 pages', () => {
    const { main, small } = foldSites([{ host: 'c.example', pages: 2 }]);
    expect(main.map((s) => s.host)).toEqual(['c.example']);
    expect(small).toEqual([]);
  });
});

describe('sites_filterPages', () => {
  const pages = [
    page('/pricing', { versions: 3 }),
    page('/blog/a', { state: 'error_status' }),
    page('/blog/b', { state: 'failed' }),
    page('/slow', { state: 'partial' }),
    page('/terms'),
  ];

  it('filters to the pages that need attention', () => {
    expect(filterPages(pages, 'attention', '').map((p) => p.path)).toEqual(['/blog/a', '/blog/b', '/slow']);
  });

  it('filters to pages whose text changed', () => {
    expect(filterPages(pages, 'changed', '').map((p) => p.path)).toEqual(['/pricing']);
  });

  it('finds pages by a part of the path, ignoring case', () => {
    expect(filterPages(pages, 'all', 'BLOG').map((p) => p.path)).toEqual(['/blog/a', '/blog/b']);
    expect(filterPages(pages, 'attention', 'slow').map((p) => p.path)).toEqual(['/slow']);
  });
});

describe('dashboard shell', () => {
  it('serves the sites view and routes #/sites', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('function renderSites(');
    expect(html).toContain("'#/sites', 'Sites'");
    expect(html).toMatch(/path === '\/sites'/);
  });
});
