// tva
/**
 * Sites PR 48 (UX re-review finding 11): a failed page's history offered
 * "Capture now" where the tree says "Capture again", listed the attempt as
 * "failed: <reason>" with no "Why?", and announced "0 versions."; "Why?" for
 * Partial and HTTP errors opened the page states table, which repeats the
 * badge; docs links from the Sites views replaced the dashboard.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const pageAction = evalFromSource(SITES_JS, 'sites_pageAction');
const historyButtonLabel = evalFromSource(SITES_JS, 'sites_historyButtonLabel');
const attemptText = evalFromSource(SITES_JS, 'sites_attemptText');
const historyAnnouncement = evalFromSource(SITES_JS, 'sites_historyAnnouncement');

const failed = { createdAt: '2026-11-29T11:04:00Z', status: 'failed', error: 'The browser showed an error page instead of the site' };

describe('failed page next step and "Why?" targets', () => {
  it('names the history button as the tree does', () => {
    expect(historyButtonLabel({ captures: 0, versions: [], attempts: [failed] })).toBe('Capture again');
    expect(historyButtonLabel({ captures: 3, versions: [{}], attempts: [] })).toBe('Capture again');
    expect(historyButtonLabel({ captures: 0, versions: [], attempts: [] })).toBe('Capture now');
  });

  it('lists the reason of an attempt without the status word', () => {
    expect(attemptText(failed)).toBe('The browser showed an error page instead of the site');
    expect(attemptText({ createdAt: '2026-11-29T11:04:00Z', status: 'failed', error: null })).toBe('Failed');
    expect(attemptText({ createdAt: '2026-11-29T11:04:00Z', status: 'quarantined', error: null })).toBe('Quarantined');
  });

  it('announces a page with no capture', () => {
    expect(historyAnnouncement({ versions: [], attempts: [failed] })).toBe('No capture yet. 1 attempt did not complete.');
    expect(historyAnnouncement({ versions: [], attempts: [failed, failed] })).toBe('No capture yet. 2 attempts did not complete.');
    expect(historyAnnouncement({ versions: [], attempts: [] })).toBe('No capture yet.');
    expect(historyAnnouncement({ versions: [{}, {}], attempts: [failed] })).toBe('2 versions.');
  });

  it('points "Why?" to the docs that explain the state', () => {
    expect(pageAction({ state: 'partial' }).why).toBe('https://docs.webresourceledger.com/verification/#partial-captures');
    expect(pageAction({ state: 'error_status' }).why).toBe('https://docs.webresourceledger.com/verification/#captures-of-an-error-answer');
    expect(pageAction({ state: 'failed' }).why).toBe('https://docs.webresourceledger.com/limits/#why-captures-fail');
  });

  it('opens docs links from the Sites views in a new tab', () => {
    expect(SITES_JS).toContain('sites_docsLink(why)');
    expect(SITES_JS).toContain('sites_docsLink(docsLink)');
    expect(SITES_JS).toContain('sites_docsLink(how)');
    const docsLink = evalFromSource(SITES_JS, 'sites_docsLink');
    expect(docsLink.toString()).toContain("target = '_blank'");
    expect(docsLink.toString()).toContain('noopener');
    expect(docsLink.toString()).toContain('sites_newTabHint');
  });
});
