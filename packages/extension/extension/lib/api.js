// tva
// The WRL API. Requests go out with the API key and without cookies, because the
// API prefers a session cookie over a key and could then capture for another
// account. Only signing in and disconnecting use the browser's WRL session.
import { API } from './config.js';

const TIMEOUT_MS = 25_000; // Chrome stops a service worker whose request takes 30 s
const KEY = /^wrl_live_[\w-]{20,}$/;
const CAPTURE_ID = /^cap_[a-f0-9]{32}$/;

export const dashboardUrl = (id) => `${API}/ui#/captures${id ? `/${id}` : ''}`;
export const verifyUrl = (id) => `${API}/v1/verify/${id}`;
export const isCaptureId = (id) => CAPTURE_ID.test(id);

export function createApi({ origin = API, fetch = globalThis.fetch.bind(globalThis), today = () => new Date().toISOString().slice(0, 10) } = {}) {
  async function call(path, { method = 'GET', body, key, session = false } = {}) {
    const headers = {};
    if (key) headers.Authorization = `Bearer ${key}`;
    if (session && method !== 'GET') headers['X-WRL-CSRF'] = '1';
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch(origin + path, {
      method,
      headers,
      body: body && JSON.stringify(body),
      credentials: session ? 'include' : 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await response.text();
    return { status: response.status, headers: response.headers, body: parse(text) };
  }

  // The answer's status, or 0 when WRL can't be reached.
  async function tryCall(path, options) {
    try {
      return await call(path, options);
    } catch {
      return { status: 0, body: null };
    }
  }

  const failure = (status) => ({ status: { 0: 'unreachable', 429: 'busy' }[status] ?? 'error' });

  return {
    async signedInAs() {
      const { body } = await tryCall('/auth/session', { session: true });
      return body?.authenticated ? body.user.displayName : null;
    },

    // Creates an API key for this browser from the WRL session.
    async connect() {
      const session = await tryCall('/auth/session', { session: true });
      if (session.status !== 200) return failure(session.status);
      if (!session.body?.authenticated) return { status: 'signedOut' };
      if (!session.body.user.tosAcceptedAt) return { status: 'terms' };
      const created = await tryCall('/v1/account/keys', {
        method: 'POST', session: true, body: { name: `Chrome extension ${today()}`, scopes: ['capture'] },
      });
      if (created.status === 409) return { status: 'keyLimit' };
      if (created.status === 401) return { status: 'signedOut' };
      if (created.status !== 201) return failure(created.status);
      const { key, keyHash, name } = created.body;
      return { status: 'connected', account: { key, keyHash, keyName: name, name: session.body.user.displayName } };
    },

    // An empty batch: 400 for a key that can capture, and nothing is captured.
    async checkKey(pasted) {
      const key = pasted.trim();
      if (!KEY.test(key)) return { status: 'invalid' };
      const { status } = await tryCall('/v1/captures/batch', { method: 'POST', key, body: {} });
      if (status === 400) return { status: 'connected', account: { key, name: null } };
      if (status === 401) return { status: 'invalid' };
      if (status === 403) return { status: 'readOnly' };
      return failure(status);
    },

    // Needs the WRL session, so it can fail. WRL never revokes an account's last key.
    async revoke({ keyHash }) {
      if (!keyHash) return 'pasted';
      const { status } = await tryCall(`/v1/account/keys/${keyHash}`, { method: 'DELETE', session: true });
      return { 200: 'revoked', 404: 'revoked', 409: 'onlyKey' }[status] ?? 'failed';
    },

    async send(key, urls, qualified) {
      const body = { urls: urls.map((url) => ({ url })) };
      if (qualified !== null) body.qualifiedTimestamp = qualified;
      const answer = await call('/v1/captures/batch', { method: 'POST', key, body });
      const number = (name) => {
        const value = parseInt(answer.headers.get(name), 10);
        return Number.isNaN(value) ? null : value;
      };
      return {
        status: answer.status,
        body: answer.body,
        limit: number('X-RateLimit-Limit'),
        remaining: number('X-RateLimit-Remaining'),
        reset: number('X-RateLimit-Reset'),
        retryAfter: number('Retry-After'),
      };
    },

    async status(key, id) {
      const { status, body } = await call(`/v1/captures/${id}/status`, { key });
      return { status, body };
    },

    async usage(key) {
      const { status, body } = await tryCall('/v1/account/usage', { key });
      return status === 200 ? body : null;
    },
  };
}

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
