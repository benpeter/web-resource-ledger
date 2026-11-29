// tva
/**
 * UX review on staging, finding 5: the site tree showed local dates, the page
 * history UTC, and Compare local time with no zone, so one capture read
 * "Nov 26" in the tree and "Nov 25, 11:41 PM UTC" in its history. Every Sites
 * and Compare date is UTC, like the capture records and the emails.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { DIFF_VIEW_JS } from '../src/ui/ui-diff.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const formatDate = evalFromSource(SITES_JS, 'sites_formatDate');
const formatDateTime = evalFromSource(SITES_JS, 'sites_formatDateTime');
const diffFormatDatetime = evalFromSource(DIFF_VIEW_JS, 'diffFormatDatetime');

// Late on Nov 25 in UTC is already Nov 26 in Kiritimati (UTC+14).
const LATE = '2026-11-25T23:41:07.000Z';
let savedTz;

beforeAll(() => {
  savedTz = process.env.TZ;
  process.env.TZ = 'Pacific/Kiritimati';
});

afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

describe('Sites and Compare dates are UTC', () => {
  it('sites_formatDate gives the UTC day', () => {
    expect(formatDate(LATE)).toMatch(/25/);
    expect(formatDate(LATE)).not.toMatch(/Nov 26|26 Nov/);
  });

  it('sites_formatDateTime gives the UTC time with its zone', () => {
    expect(formatDateTime(LATE)).toMatch(/25/);
    expect(formatDateTime(LATE)).toMatch(/UTC/);
  });

  it('Compare gives the UTC time with its zone', () => {
    const out = diffFormatDatetime(LATE);
    expect(out).toMatch(/25/);
    expect(out).toMatch(/11:41|23:41/);
    expect(out).toMatch(/UTC/);
  });
});
