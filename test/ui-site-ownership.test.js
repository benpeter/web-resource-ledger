// tva
/**
 * Ownership in the dashboard (sites PR 15): the Settings page gets an
 * Ownership section. The pure helpers behind it are pulled out of the view
 * string the way test/ui-site-settings.test.js does. The texts are the
 * spec's copy, in the form for the time before the public history ships.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const reasonText = evalFromSource(SITES_JS, 'sites_ownershipReason');
const stateText = evalFromSource(SITES_JS, 'sites_ownershipState');
const day = (iso) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

const TOKEN = 'wrlv_' + 'A'.repeat(43);
const own = {
  token: TOKEN,
  file: { url: 'https://example.com/.well-known/wrl-site-verification.txt', content: TOKEN },
  dns: { name: '_wrl.example.com', type: 'TXT', value: TOKEN },
};

describe('sites_ownershipReason', () => {
  const r = (method, reason, detail) => reasonText({ method, reason, detail }, own, 'example.com');

  it('says what WRL found for each reason', () => {
    expect(r('file', 'found', '')).toBe('Ownership confirmed. WRL found the token in the file.');
    expect(r('file', 'not_found', 'https://example.com/.well-known/wrl-site-verification.txt answered with HTTP 404.'))
      .toBe('WRL found no file at https://example.com/.well-known/wrl-site-verification.txt (HTTP 404). Check the folder name: it starts with a dot.');
    expect(r('file', 'http_status', '... answered with HTTP 500.'))
      .toBe('https://example.com/.well-known/wrl-site-verification.txt answered with HTTP 500. WRL needs HTTP 200 and the token.');
    expect(r('file', 'no_token', '')).toBe(`The file is there, but the token is not in it. It needs this line, with nothing else on the line: ${TOKEN}`);
    expect(r('file', 'redirect_other_host', 'https://example.com/.well-known/wrl-site-verification.txt redirects to www.example.com.'))
      .toBe('example.com sends this address on to www.example.com. For WRL a site is one host name. Verify www.example.com as its own site, serve the file on example.com without the redirect, or use the DNS record.');
    expect(r('file', 'blocked', '... answered with HTTP 403: a firewall ...'))
      .toBe("Your site refused WRL's request (HTTP 403). A firewall or bot protection may be in the way. Let requests for /.well-known/wrl-site-verification.txt through, or use the DNS record.");
    expect(r('file', 'unreachable', 'https://example.com/.well-known/wrl-site-verification.txt could not be reached: timeout'))
      .toBe('WRL could not reach example.com: timeout. Try again in a few minutes.');
    expect(r('dns', 'found', '')).toBe('Ownership confirmed. WRL found the token in the DNS record.');
    expect(r('dns', 'no_record', '')).toContain('WRL found no TXT record at _wrl.example.com.');
    expect(r('dns', 'no_token', 'The TXT record at _wrl.example.com has another value: v=spf1 -all'))
      .toBe('There is a TXT record at _wrl.example.com, but its value is not the token. WRL found: v=spf1 -all');
    expect(r('dns', 'dns_error', '')).toBe('The DNS lookup failed. Try again in a few minutes.');
  });
});

describe('sites_ownershipState', () => {
  const base = { ...own, method: 'file', failedChecks: 0, lastCheck: null, endedAt: null, unreachableSince: null };

  it('says nothing for pending', () => {
    expect(stateText({ ...base, status: 'pending', method: null }, 'example.com')).toEqual({ lines: [], warning: null });
  });

  it('confirmed by the file or the DNS record, with the next check', () => {
    const c = { ...base, status: 'confirmed', confirmedAt: '2026-12-02T10:00:00Z', lastCheckedAt: '2026-12-02T10:00:00Z', nextCheckAt: '2027-01-01T10:00:00Z' };
    const out = stateText(c, 'example.com');
    expect(out.lines).toEqual([
      `Ownership confirmed on ${day(c.confirmedAt)}, by the file on the site.`,
      `Last checked ${day(c.lastCheckedAt)}. Next check by ${day(c.nextCheckAt)}.`,
      "Leave the file where it is. When WRL can't find the token on three checks in a row, 30 days apart, verification ends.",
    ]);
    expect(out.warning).toBeNull();
    const d = stateText({ ...c, method: 'dns' }, 'example.com');
    expect(d.lines[0]).toBe(`Ownership confirmed on ${day(c.confirmedAt)}, by the DNS record.`);
    expect(d.lines[2]).toMatch(/^Leave the record where it is\./);
  });

  it('warns after the first and the second miss', () => {
    const f = { ...base, status: 'failing', confirmedAt: '2026-12-02T10:00:00Z', lastCheckedAt: '2027-01-01T10:00:00Z', nextCheckAt: '2027-01-31T10:00:00Z', failedChecks: 1 };
    expect(stateText(f, 'example.com').warning).toBe(
      `WRL did not find the token on ${day(f.lastCheckedAt)} (check 1 of 3). The next check is on ${day(f.nextCheckAt)}. After three misses, verification ends. Put the file or the DNS record back and check now.`,
    );
    expect(stateText({ ...f, failedChecks: 2 }, 'example.com').warning).toBe(
      `WRL did not find the token on ${day(f.lastCheckedAt)} (check 2 of 3). The next check is on ${day(f.nextCheckAt)}. If the token is still missing then, verification ends. Put the file or the DNS record back and check now.`,
    );
  });

  it('says when the site could not be reached for a 30-day check', () => {
    const u = { ...base, status: 'confirmed', confirmedAt: '2026-12-02T10:00:00Z', lastCheckedAt: '2027-01-02T10:00:00Z', nextCheckAt: '2027-01-03T10:00:00Z', unreachableSince: '2027-01-01T10:00:00Z' };
    expect(stateText(u, 'example.com').warning).toBe(
      `WRL could not reach example.com for its 30-day check on ${day(u.unreachableSince)}. It tries again each day. If that lasts 7 days it counts as one missed check.`,
    );
  });

  it('says when the verification ended', () => {
    const e = { ...base, status: 'ended', confirmedAt: null, endedAt: '2027-03-02T10:00:00Z', failedChecks: 3 };
    expect(stateText(e, 'example.com').warning).toBe(
      `Verification ended on ${day(e.endedAt)}: the token was missing on three checks in a row. Put the file or the DNS record back and check again.`,
    );
  });
});

describe('the Settings page', () => {
  it('is headed "Settings for" and has the Ownership section with its two tabs', () => {
    expect(SITES_JS).not.toContain("'Keep ' + host + ' current'");
    expect(SITES_JS).toContain("'Settings for ' + host");
    for (const text of ['Verify ownership', 'File on the site', 'DNS record', 'Download the file', 'Check the file', 'Check the record', 'Remove verification', "'tablist'", "'tabpanel'", 'wrl-site-verification.txt']) {
      expect(SITES_JS).toContain(text);
    }
  });
});
