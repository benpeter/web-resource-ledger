// tva
// Live test on staging (2026-11-29, P1-4): no http:// page could be
// captured. Chromium moves http://host/ to https://host/, and WRL blocked
// that main-frame navigation as another origin ("Could not navigate to the
// target URL. WRL tried 4 times."). A sitemap with http addresses failed on
// every page. The same host name over https is still the target site.

import { describe, it, expect } from 'vitest';
import { allowsMainFrameNavigation } from '../src/capture.js';

describe('allowsMainFrameNavigation', () => {
  it('allows the same origin', () => {
    expect(allowsMainFrameNavigation('https://example.com/a', 'https://example.com/b')).toBe(true);
    expect(allowsMainFrameNavigation('http://example.com/', 'http://example.com/x')).toBe(true);
  });

  it('allows an http page to move to https on the same host name', () => {
    expect(allowsMainFrameNavigation('http://example.com/', 'https://example.com/')).toBe(true);
    expect(allowsMainFrameNavigation('http://securitytxt.org/contact.html', 'https://securitytxt.org/contact.html')).toBe(true);
  });

  it('blocks other host names, downgrades and other ports', () => {
    expect(allowsMainFrameNavigation('https://example.com/', 'https://evil.example/')).toBe(false);
    expect(allowsMainFrameNavigation('http://example.com/', 'https://www.example.com/')).toBe(false);
    expect(allowsMainFrameNavigation('https://example.com/', 'http://example.com/')).toBe(false);
    expect(allowsMainFrameNavigation('http://example.com/', 'https://example.com:8443/')).toBe(false);
    expect(allowsMainFrameNavigation('http://example.com:8080/', 'https://example.com/')).toBe(false);
  });

  it('blocks addresses it cannot parse', () => {
    expect(allowsMainFrameNavigation('http://example.com/', 'not a url')).toBe(false);
  });
});
