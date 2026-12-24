// tva
/**
 * UX review on staging, findings 8 and 14 to 16: a page that needs attention
 * had no next step, ownership showed only in Settings and was asked for with
 * no visible result, empty states pointed the wrong way, and "Find a page"
 * failed on a pasted URL.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const filterPages = evalFromSource(SITES_JS, 'sites_filterPages');
const pageAction = evalFromSource(SITES_JS, 'sites_pageAction');
const ownershipNote = evalFromSource(SITES_JS, 'sites_ownershipNote');

const PAGES = [
  { path: '/uk', url: 'https://www.theguardian.com/uk', state: 'on_record' },
  { path: '/international', url: 'https://www.theguardian.com/international', state: 'failed' },
];

describe('Find a page', () => {
  it('takes a pasted URL or a host and path', () => {
    for (const q of ['https://www.theguardian.com/uk', 'theguardian.com/uk', 'www.theguardian.com/uk', '/uk']) {
      expect(filterPages(PAGES, 'all', q, 'www.theguardian.com').map((p) => p.path), q).toEqual(['/uk']);
    }
  });

  it('still matches part of a path, ignoring case', () => {
    expect(filterPages(PAGES, 'all', 'INTERNAT', 'www.theguardian.com').map((p) => p.path)).toEqual(['/international']);
  });

  it('says a full URL works', () => {
    expect(SITES_JS).toContain("search.placeholder = '/pricing or a full URL'");
  });
});

describe('next step for a page', () => {
  it('offers Capture again for pages that need attention, with a reason link', () => {
    expect(pageAction({ state: 'failed' })).toEqual({ label: 'Capture again', why: 'https://docs.webresourceledger.com/limits/#why-captures-fail' });
    expect(pageAction({ state: 'partial' })).toEqual({ label: 'Capture again', why: 'https://docs.webresourceledger.com/verification/#partial-captures' });
    expect(pageAction({ state: 'error_status' }).label).toBe('Capture again');
  });

  it('offers Capture now for a page in the sitemap without a capture', () => {
    expect(pageAction({ state: 'not_captured' })).toEqual({ label: 'Capture now', why: null });
  });

  it('offers nothing for a page on record', () => {
    expect(pageAction({ state: 'on_record' })).toBeNull();
  });

  it('captures one page through POST /v1/captures, not a site check', () => {
    expect(SITES_JS).toContain("sites_send('/v1/captures', 'POST', submit_captureBody(url, _sitesQualified))");
  });

  it('hides the CSV and the date question of a page without a complete capture', () => {
    expect(SITES_JS).toContain('if (h.versions.length) actions.appendChild(csv);');
    expect(SITES_JS).toContain('if (h.versions.length) body.appendChild(form);');
  });
});

describe('ownership outside Settings', () => {
  it('notes a confirmed or failing ownership on the site page', () => {
    expect(ownershipNote({ status: 'confirmed', confirmedAt: '2026-11-29T10:00:00.000Z' })).toBe('Ownership confirmed on Nov 29, 2026.');
    expect(ownershipNote({ status: 'failing' })).toBe('Ownership check failing.');
    expect(ownershipNote({ status: 'ended' })).toBe('Ownership verification ended.');
    expect(ownershipNote({ status: 'pending' })).toBe('');
    expect(ownershipNote(null)).toBe('');
  });

  it('says what verification is for and links the docs', () => {
    expect(SITES_JS).toContain('Today this changes nothing about your captures.');
    expect(SITES_JS).toContain('How verification works');
    expect(SITES_JS).toContain("'Cancel verification'");
  });
});

describe('empty states', () => {
  it('points to Add a site when there are no sites', () => {
    expect(SITES_JS).toContain("No sites yet. Choose Add a site and enter your website\\'s address.");
  });

  it('introduces the list as a record of a website', () => {
    expect(SITES_JS).toContain('A record of your website, page by page. Add your site to keep it current.');
  });

  it('links the settings when the record is not kept current', () => {
    expect(SITES_JS).toContain("setUp.href = '#/sites/' + encodeURIComponent(_sitesHost) + '/settings';");
  });
});
