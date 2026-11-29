// tva
/**
 * Recent changes on the site page (sites PR 18): one line per text change,
 * with links to the comparison and the page history. The pure helper behind
 * it is pulled out of the view string as in test/ui-site-settings.test.js.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const changeItem = evalFromSource(SITES_JS, 'sites_changeItem');
const cap = (n) => 'cap_' + String(n).padStart(32, '0');

describe('sites_changeItem', () => {
  it('names the page and the version, and links the comparison and the history', () => {
    const item = changeItem({
      url: 'https://example.com/pricing', path: '/pricing', at: '2026-10-06T06:00:00.000Z',
      captureId: cap(6), version: 3, previousCaptureId: cap(4),
    }, 'example.com');
    expect(item.path).toBe('/pricing');
    expect(item.version).toBe('version 3');
    expect(item.compareLabel).toBe('Compare with version 2');
    expect(item.compareHash).toBe(`#/diff/${cap(4)}/${cap(6)}`);
    expect(item.historyHash).toBe('#/sites/example.com/history?url=https%3A%2F%2Fexample.com%2Fpricing');
    expect(item.at).toBe('2026-10-06T06:00:00.000Z');
  });

  it('shows the home page as a slash', () => {
    expect(changeItem({ url: 'https://example.com/', path: '/', at: 'x', captureId: cap(2), version: 2, previousCaptureId: cap(1) }, 'example.com').path).toBe('/');
  });
});
