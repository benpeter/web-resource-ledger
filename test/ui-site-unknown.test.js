// tva
// Sites PR 65 (final staging pass, P3 14): the page of a site the account
// has no captures of still showed Settings, "Download pages (CSV)", the
// filters and the search above "Your account has no captures of ...", and
// offered no way to set the site up.

import { describe, it, expect, afterEach } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const showUnknownSite = evalFromSource(SITES_JS, 'sites_showUnknownSite');

afterEach(() => { delete globalThis.document; });

describe('sites_showUnknownSite', () => {
  it('hides what needs captures and offers Set up this site', () => {
    const els = {};
    for (const id of ['site-settings-link', 'site-pages-csv', 'site-controls', 'site-check-now', 'site-setup', 'site-check-hint']) {
      els[id] = { id, hidden: false, textContent: '', href: '' };
    }
    globalThis.document = { getElementById: (id) => els[id] || null };
    showUnknownSite('nothing.example');
    expect(els['site-settings-link'].hidden).toBe(true);
    expect(els['site-pages-csv'].hidden).toBe(true);
    expect(els['site-controls'].hidden).toBe(true);
    expect(els['site-check-now'].hidden).toBe(true);
    expect(els['site-setup'].hidden).toBe(false);
    expect(els['site-setup'].textContent).toBe('Set up this site');
    expect(els['site-setup'].href).toBe('#/sites?add=nothing.example');
  });
});
