// tva
/**
 * Sites PR 38 (UX review P3): the tree made a folder for a single page, so
 * "tools/ 1 page" had to be opened to reach /tools/link-rot-checker, and rows
 * sorted as text, so /page10 came before /page2 and ?a=10 before ?a=2.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const buildTree = evalFromSource(SITES_JS, 'sites_buildTree');
const onlyPage = evalFromSource(SITES_JS, 'sites_onlyPage');
const nameCompare = evalFromSource(SITES_JS, 'sites_nameCompare');

const page = (path) => ({ url: 'https://example.com' + path, path, captures: 1, versions: 1, state: 'on_record' });

describe('single pages in the tree', () => {
  it('finds the one page under a folder, however deep', () => {
    const root = buildTree([page('/tools/link-rot-checker'), page('/a'), page('/b/c/d')]);
    expect(onlyPage(root.children.tools).path).toBe('/tools/link-rot-checker');
    expect(onlyPage(root.children.b).path).toBe('/b/c/d');
  });

  it('finds none in a folder of two pages', () => {
    const root = buildTree([page('/blog/a'), page('/blog/b')]);
    expect(onlyPage(root.children.blog)).toBe(null);
  });

  it('is used when filling a folder', () => {
    expect(SITES_JS).toContain('sites_onlyPage(child)');
  });
});

describe('order of names and pages', () => {
  it('sorts numbers inside names by value', () => {
    expect(['page10', 'page2', 'page1'].sort(nameCompare)).toEqual(['page1', 'page2', 'page10']);
    expect(['/europe?a=10', '/europe?a=2', '/europe'].sort(nameCompare)).toEqual(['/europe', '/europe?a=2', '/europe?a=10']);
  });
});
