// tva
// The quality audit of 2026-12-24 found pages WRL could not capture because
// their own script or meta refresh sends the visitor to another host name:
// transparencia.betha.cloud signs its visitors in on plataforma-oauth.betha.cloud
// and comes back. WRL blocked every such move, while a redirect by the server
// (301, 302) to any host went through unchecked. Both now get the same check.

import { describe, it, expect } from 'vitest';
import { checkMoveTarget, categorizeError } from '../src/capture.js';

const publicHost = { resolve4: async () => ['93.184.215.14'], resolve6: async () => [] };
const privateHost = { resolve4: async () => ['10.0.0.7'], resolve6: async () => [] };
const noHost = { resolve4: async () => [], resolve6: async () => [] };
const withKey = { GOOGLE_WEB_RISK_API_KEY: 'test' };
const answer = (body) => async () => new Response(JSON.stringify(body), { status: 200 });

describe('checkMoveTarget', () => {
  it('lets a page move to another public host', async () => {
    expect(await checkMoveTarget('https://www.example.com/', {}, { resolvers: publicHost })).toEqual({ ok: true });
  });

  it('refuses private addresses, by name and by number', async () => {
    const refused = { ok: false, detail: 'Host resolves to a private IP address' };
    expect(await checkMoveTarget('https://intranet.example/', {}, { resolvers: privateHost })).toEqual(refused);
    expect(await checkMoveTarget('http://169.254.169.254/latest/meta-data/', {}, { resolvers: publicHost })).toEqual(refused);
    expect(await checkMoveTarget('http://[::1]:8080/', {}, { resolvers: publicHost })).toEqual(refused);
  });

  it('refuses a host that does not exist', async () => {
    expect(await checkMoveTarget('https://gone.example/', {}, { resolvers: noHost })).toEqual({ ok: false, detail: 'Could not resolve hostname' });
  });

  it('takes the long, doubly encoded addresses of sign-in pages, which a URL to capture may not have', async () => {
    const signIn = `https://login.example/authorize?redirect_uri=https%3A%2F%2Fexample.com%2F%3Fnext%3D%252Fhome&state=${'a'.repeat(3000)}`;
    expect(await checkMoveTarget(signIn, {}, { resolvers: publicHost })).toEqual({ ok: true });
  });

  it('refuses an address Google Web Risk lists, and asks about the whole address', async () => {
    const asked = [];
    const lookup = async (requestUrl) => {
      asked.push(new URL(requestUrl).searchParams.get('uri'));
      return new Response(JSON.stringify({ threat: { threatTypes: ['SOCIAL_ENGINEERING'] } }), { status: 200 });
    };
    expect(await checkMoveTarget('https://phish.example/login', withKey, { resolvers: publicHost, lookup }))
      .toEqual({ ok: false, detail: 'URL flagged by content security screening' });
    expect(asked).toEqual(['https://phish.example/login']);
    expect(await checkMoveTarget('https://fine.example/', withKey, { resolvers: publicHost, lookup: answer({}) })).toEqual({ ok: true });
  });
});

describe('the reason of a capture whose redirect ends at a refused address', () => {
  it('names what is wrong with the address and does not try again', () => {
    expect(categorizeError(new Error('Redirect target refused: Host resolves to a private IP address'))).toEqual({
      message: 'The URL redirects to an address WRL does not capture: Host resolves to a private IP address',
      retryable: false,
    });
  });

  it('tries again when the name could not be looked up, since the browser did reach it', () => {
    expect(categorizeError(new Error('Redirect target refused: Could not resolve hostname')).retryable).toBe(true);
  });
});
