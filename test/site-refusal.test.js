// tva
// Which captures count as "the site refused WRL". Failed captures keep only the
// message for people, so the real render errors go through categorizeError().

import { describe, it, expect } from 'vitest';
import { categorizeError } from '../src/capture.js';
import { isRefusal, answeredStatus, slowDownSeconds } from '../src/site-refusal.js';

const failed = (message) => ({ httpStatus: null, error: categorizeError(new Error(message)).message });

describe('isRefusal', () => {
  it('goes by the HTTP status of a captured page', () => {
    for (const httpStatus of [401, 403, 429, 503]) expect(isRefusal({ httpStatus, error: null })).toBe(true);
    for (const httpStatus of [200, 301, 404, 410, 500, null]) expect(isRefusal({ httpStatus, error: null })).toBe(false);
  });

  it('knows a bot check, a missing answer and an empty error page', () => {
    for (const message of [
      'Bot check: Cloudflare challenge (title)',
      'Bot check: DataDome challenge (iframe)',
      'Bot check: Cloudflare block page (title, error-details)',
      'Target site did not respond (possible bot protection or geo-restriction)',
      'page.goto: net::ERR_CONNECTION_REFUSED at https://example.com/',
      'page.goto: net::ERR_NAME_NOT_RESOLVED at https://example.com/',
      'Captured page is not target content (blank-page, http 403)',
      'Captured page is not target content (chromium-error-page, http 403)',
      'Captured page is not target content (chromium-error-page, http 429)',
      'File fetch answered HTTP 429',
    ]) expect([message, isRefusal(failed(message))]).toEqual([message, true]);
  });

  it('keeps the count after four attempts', () => {
    const { error } = failed('Target site did not respond');
    expect(isRefusal({ httpStatus: null, error: `${error}. WRL tried 4 times.` })).toBe(true);
  });

  it('leaves out what is not the site refusing', () => {
    for (const message of [
      'HTML exceeded 15 MB', 'File exceeded 10 MB', 'Target crashed', 'page.goto: net::ERR_CERT_DATE_INVALID',
      'Captured page is not target content (blank-page, http 404)', 'Captured page is not target content (blank-page)', 'Deadline exceeded', 'session pool', 'x',
    ]) expect([message, isRefusal(failed(message))]).toEqual([message, false]);
  });
});

describe('answeredStatus', () => {
  it('reads the status of a failed capture from its message', () => {
    expect(answeredStatus(failed('Captured page is not target content (blank-page, http 503)'))).toBe(503);
    expect(answeredStatus(failed('File fetch answered HTTP 429'))).toBe(429);
    expect(answeredStatus(failed('Captured page is not target content (chromium-error-page, http 403)'))).toBe(403);
    expect(answeredStatus(failed('Target crashed'))).toBeNull();
    expect(answeredStatus({ httpStatus: 200, error: null })).toBe(200);
  });
});

describe('slowDownSeconds', () => {
  const now = new Date('2026-12-24T12:00:00.000Z');

  it('is what the site asks for, up to an hour', () => {
    expect(slowDownSeconds('120', now)).toBe(120);
    expect(slowDownSeconds('Thu, 24 Dec 2026 12:05:00 GMT', now)).toBe(300);
    expect(slowDownSeconds('86400', now)).toBe(3600);
    expect(slowDownSeconds('9'.repeat(400), now)).toBe(3600);
  });

  it('is 10 minutes when the site names no time', () => {
    for (const value of [null, undefined, '', '0', '-5', 'soon', 'Thu, 24 Dec 2026 11:00:00 GMT']) expect(slowDownSeconds(value, now)).toBe(600);
  });
});
