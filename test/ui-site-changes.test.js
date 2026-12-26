// tva
/**
 * Recent changes on the site page (sites PR 18): one line per text change,
 * with links to the comparison and the page history. The pure helper behind
 * it is pulled out of the view string as in test/ui-site-settings.test.js.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { miniDocument } from './mini-dom.js';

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

describe('sites_changePlaces (phase 0360)', () => {
  const placesOf = (change) => {
    const globals = { document: miniDocument() };
    // eslint-disable-next-line no-new-func
    return new Function(...Object.keys(globals), `${SITES_JS}\nreturn sites_changePlaces;`)(...Object.values(globals))(change);
  };

  it('shows each place before and after, and counts the others', () => {
    const el = placesOf({ places: [{ before: 'Team $49', after: 'Team $59' }, { before: '', after: 'New <b>plan</b>' }], placeCount: 4 });
    expect(el.querySelectorAll('p').map((p) => p.textContent)).toEqual(['Before: Team $49', 'Now: Team $59', 'Before: (no text)', 'Now: New <b>plan</b>', 'And 2 more places']);
  });

  it('says what the page hides (phase 0379)', () => {
    const texts = (change) => placesOf(change).querySelectorAll('p').map((p) => p.textContent);
    const hidden = { before: 'Team $490', after: 'Team $590', hidden: true };
    expect(texts({ places: [hidden], placeCount: 1, hiddenOnly: true }))
      .toEqual(['Only text that the page hides has changed. A visitor sees it after a click, or not at all.', 'Before: Team $490', 'Now: Team $590']);
    expect(texts({ places: [{ before: 'Team $49', after: 'Team $59' }, hidden], placeCount: 2, hiddenOnly: false }))
      .toEqual(['Before: Team $49', 'Now: Team $59', 'Hidden on the page:', 'Before: Team $490', 'Now: Team $590']);
  });

  it('is nothing for a change without them', () => {
    expect(placesOf({ places: [], placeCount: null })).toBeNull();
  });
});
