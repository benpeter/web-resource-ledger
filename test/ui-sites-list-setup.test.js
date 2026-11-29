// tva
/**
 * Sites PR 28 (UX review on staging, finding 7): the Sites list shows the
 * sites with settings first under "Your sites", never folded, each with a
 * second line: how it is kept current, what needs attention, ownership.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const splitSites = evalFromSource(SITES_JS, 'sites_splitSites');
const secondLine = evalFromSource(SITES_JS, 'sites_siteSecondLine');

describe('Sites list with set-up sites', () => {
  it('puts sites with settings apart from the others', () => {
    const out = splitSites([
      { host: 'a.com', keptCurrent: { onPublish: true, dailyCheck: false } },
      { host: 'b.com', keptCurrent: null },
      { host: 'c.com' },
    ]);
    expect(out.own.map((s) => s.host)).toEqual(['a.com']);
    expect(out.other.map((s) => s.host)).toEqual(['b.com', 'c.com']);
  });

  it('describes a set-up site in one line', () => {
    expect(secondLine({ keptCurrent: { onPublish: true, dailyCheck: true }, attention: 3, ownership: 'confirmed' }))
      .toBe('Kept current: on publish and by a daily check. 3 pages need attention. Ownership confirmed.');
    expect(secondLine({ keptCurrent: { onPublish: false, dailyCheck: true }, attention: 1, ownership: 'failing' }))
      .toBe('Kept current: by a daily check. 1 page needs attention. Ownership check failing.');
    expect(secondLine({ keptCurrent: { onPublish: false, dailyCheck: false }, attention: 0, ownership: 'pending' }))
      .toBe('Not kept current.');
    expect(secondLine({ keptCurrent: null })).toBe('');
  });

  it('names the two groups', () => {
    expect(SITES_JS).toContain("'Your sites'");
    expect(SITES_JS).toContain("'Other websites you captured'");
  });
});
