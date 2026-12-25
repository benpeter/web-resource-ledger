// tva
// Sites PR 33 (docs review M11, code note 6): a plain-text hook body counted
// as a list of addresses when every line started with "/" or a scheme-like
// word and a colon, so "status: done" or "ref: main" was read as an address,
// rejected, and no check ran. Only paths and http(s) URLs are addresses now;
// any other body asks for a check, as the docs say.

import { describe, it, expect } from 'vitest';
import { parseHookBody } from '../src/site-check.js';

describe('plain-text hook bodies', () => {
  it('reads key: value lines as a request for a check', () => {
    expect(parseHookBody('status: done', 'example.com')).toEqual({ urls: null, rejected: [] });
    expect(parseHookBody('ref: main\nsha: abc123', 'example.com')).toEqual({ urls: null, rejected: [] });
  });

  it('still reads paths and http(s) URLs as addresses', () => {
    expect(parseHookBody('/pricing\nhttps://example.com/terms\nHTTP://example.com/a', 'example.com').urls)
      .toEqual(['https://example.com/pricing', 'https://example.com/terms', 'http://example.com/a']);
  });

  it('takes the addresses of a body that has other lines too (phase 0351)', () => {
    expect(parseHookBody('/pricing\nstatus: done', 'example.com')).toMatchObject({ urls: ['https://example.com/pricing'], rejected: [{ url: 'status: done' }] });
  });
});
