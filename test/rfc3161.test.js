// tva
import { fetchMock } from './fetch-mock.js';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { requestTimestamp, verifyTimestamp } from '../src/rfc3161.js';
import { buildTSTInfo, buildTimeStampToken, stubTsa } from './tsa-stub.js';

// ---------------------------------------------------------------------------
// Shared test bundle hash (valid sha256: format)
// ---------------------------------------------------------------------------

const BUNDLE_HASH = 'sha256:' + 'ab'.repeat(32); // 64 hex chars, deterministic

// ---------------------------------------------------------------------------
// fetchMock lifecycle
// ---------------------------------------------------------------------------

beforeEach(() => {
  fetchMock.activate();
  fetchMock.disableNetConnect();
});

afterEach(() => {
  fetchMock.deactivate();
});

// ---------------------------------------------------------------------------
// verifyTimestamp: valid token round-trip
// ---------------------------------------------------------------------------

describe('verifyTimestamp -- valid token round-trip', () => {
  it('token built from bundleHash verifies successfully', () => {
    const token = buildTimeStampToken(buildTSTInfo(
      (() => {
        const hex = BUNDLE_HASH.slice(7);
        const b = new Uint8Array(32);
        for (let i = 0; i < 32; i++) b[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
        return b;
      })(),
    ));
    const tokenBase64 = btoa(String.fromCharCode(...token));

    const result = verifyTimestamp(tokenBase64, BUNDLE_HASH);
    expect(result.valid).toBe(true);
    expect(result.genTime).toBe('2026-03-16T12:00:00.000Z');
  });

  it('genTime is returned as ISO 8601 string', () => {
    const hashBytes = new Uint8Array(32).fill(0xcd);
    const bundleHash = 'sha256:' + [...hashBytes].map(b => b.toString(16).padStart(2, '0')).join('');
    const token = buildTimeStampToken(buildTSTInfo(hashBytes, '20260101093045Z'));
    const tokenBase64 = btoa(String.fromCharCode(...token));

    const result = verifyTimestamp(tokenBase64, bundleHash);
    expect(result.valid).toBe(true);
    expect(result.genTime).toBe('2026-01-01T09:30:45.000Z');
  });
});

// ---------------------------------------------------------------------------
// verifyTimestamp: hash mismatch
// ---------------------------------------------------------------------------

describe('verifyTimestamp -- hash mismatch', () => {
  it('returns valid: false when expectedBundleHash does not match token imprint', () => {
    // Token contains BUNDLE_HASH but we verify against a different hash
    const hashBytes = new Uint8Array(32).fill(0xab);
    const token = buildTimeStampToken(buildTSTInfo(hashBytes));
    const tokenBase64 = btoa(String.fromCharCode(...token));

    const wrongHash = 'sha256:' + 'ff'.repeat(32);
    const result = verifyTimestamp(tokenBase64, wrongHash);
    expect(result.valid).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// verifyTimestamp: malformed input
// ---------------------------------------------------------------------------

describe('verifyTimestamp -- malformed input', () => {
  it('returns valid: false for malformed base64', () => {
    const result = verifyTimestamp('!!!not-base64!!!', BUNDLE_HASH);
    expect(result.valid).toBe(false);
    expect(result.reason).toBeDefined();
  });

  it('returns valid: false for empty string', () => {
    const result = verifyTimestamp('', BUNDLE_HASH);
    expect(result.valid).toBe(false);
  });

  it('returns valid: false for valid base64 that is not DER', () => {
    const garbleBase64 = btoa('this is not DER at all, just ascii noise 12345');
    const result = verifyTimestamp(garbleBase64, BUNDLE_HASH);
    expect(result.valid).toBe(false);
    expect(result.reason).toBeDefined();
  });

  it('returns valid: false when expectedBundleHash lacks sha256: prefix', () => {
    const hashBytes = new Uint8Array(32).fill(0xab);
    const token = buildTimeStampToken(buildTSTInfo(hashBytes));
    const tokenBase64 = btoa(String.fromCharCode(...token));

    const result = verifyTimestamp(tokenBase64, 'ab'.repeat(32));
    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/sha256:/);
  });
});

// ---------------------------------------------------------------------------
// requestTimestamp: input validation
// ---------------------------------------------------------------------------

describe('requestTimestamp -- input validation', () => {
  it('throws when bundleHash lacks sha256: prefix', async () => {
    await expect(
      requestTimestamp('https://tsa.example.com', 'deadbeef'.repeat(8)),
    ).rejects.toThrow(/sha256:/);
  });

  it('throws when bundleHash hex is too short (< 64 chars)', async () => {
    await expect(
      requestTimestamp('https://tsa.example.com', 'sha256:abc123'),
    ).rejects.toThrow(/64/);
  });

  it('throws when bundleHash hex is too long (> 64 chars)', async () => {
    await expect(
      requestTimestamp('https://tsa.example.com', 'sha256:' + 'a'.repeat(66)),
    ).rejects.toThrow(/64/);
  });
});

// ---------------------------------------------------------------------------
// requestTimestamp: HTTP error paths
// ---------------------------------------------------------------------------

describe('requestTimestamp -- HTTP error paths', () => {
  it('throws on TSA HTTP 500 response', async () => {
    fetchMock
      .get('https://tsa.example.com')
      .intercept({ path: '/', method: 'POST' })
      .reply(500, 'Internal Server Error');

    await expect(
      requestTimestamp('https://tsa.example.com', BUNDLE_HASH),
    ).rejects.toThrow(/500/);
  });

  it('throws on TSA HTTP 503 response', async () => {
    fetchMock
      .get('https://tsa.example.com')
      .intercept({ path: '/', method: 'POST' })
      .reply(503, 'Service Unavailable');

    await expect(
      requestTimestamp('https://tsa.example.com', BUNDLE_HASH),
    ).rejects.toThrow(/503/);
  });

  it('throws when TSA response exceeds 64 KB', async () => {
    // Build a >64 KB response body (65537 bytes)
    const bigBody = new Uint8Array(65537).fill(0x30);

    fetchMock
      .get('https://tsa.example.com')
      .intercept({ path: '/', method: 'POST' })
      .reply(200, bigBody, { headers: { 'content-type': 'application/timestamp-reply' } });

    await expect(
      requestTimestamp('https://tsa.example.com', BUNDLE_HASH),
    ).rejects.toThrow(/too large/i);
  });
});

// ---------------------------------------------------------------------------
// requestTimestamp: happy path with mocked TSA
// ---------------------------------------------------------------------------

describe('requestTimestamp -- mocked TSA happy path', () => {
  it('returns token, genTime, tsa when TSA responds with valid DER', async () => {
    stubTsa(fetchMock, 'https://tsa.example.com');

    const result = await requestTimestamp('https://tsa.example.com', BUNDLE_HASH);
    expect(typeof result.token).toBe('string');
    expect(result.token.length).toBeGreaterThan(0);
    expect(result.genTime).toBe('2026-03-16T12:00:00.000Z');
    expect(result.tsa).toBe('https://tsa.example.com');
  });

  it('returned token verifies against the bundle hash', async () => {
    stubTsa(fetchMock, 'https://tsa.example.com');

    const { token } = await requestTimestamp('https://tsa.example.com', BUNDLE_HASH);
    const verification = verifyTimestamp(token, BUNDLE_HASH);
    expect(verification.valid).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// requestTimestamp: a stamp that is stored has to be the answer to the request,
// and unchanged. It comes over plain http.
// ---------------------------------------------------------------------------

describe('requestTimestamp -- what is not stored', () => {
  const TSA = 'https://tsa.example.com';
  const request = (options) => {
    stubTsa(fetchMock, TSA, undefined, options);
    return requestTimestamp(TSA, BUNDLE_HASH);
  };

  it('a stamp without the nonce of the request', async () => {
    await expect(request({ nonce: () => undefined })).rejects.toThrow(/nonce/i);
  });

  it('a stamp with another nonce', async () => {
    await expect(request({ nonce: () => new Uint8Array(16).fill(1) })).rejects.toThrow(/nonce/i);
  });

  it('a stamp whose time was changed after it was signed', async () => {
    await expect(request({ shownTime: '20250316120000Z' })).rejects.toThrow(/changed/);
  });

  it('a stamp without signed attributes', async () => {
    await expect(request({ signed: false })).rejects.toThrow(/sign/i);
  });

  it('a stamp with an outdated digest algorithm', async () => {
    await expect(request({ hash: 'md5' })).rejects.toThrow(/algorithm/);
  });

  it('accepts SHA-384, which the qualified authority uses', async () => {
    expect((await request({ hash: 'sha384' })).genTime).toBe('2026-03-16T12:00:00.000Z');
  });

  it('accepts a nonce that starts with zeros, without the zeros', async () => {
    const random = vi.spyOn(crypto, 'getRandomValues').mockImplementation((bytes) => bytes.fill(0).fill(0x7f, 2));
    try {
      await expect(request({ nonce: (requested) => requested.slice(2) })).resolves.toBeDefined();
    } finally {
      random.mockRestore();
    }
  });
});

// ---------------------------------------------------------------------------
// DER encoding: TimeStampReq structure validation
// ---------------------------------------------------------------------------

describe('requestTimestamp -- DER request encoding', () => {
  it('sends a POST request to the TSA URL', async () => {
    // The stub only answers POST requests
    stubTsa(fetchMock, 'https://tsa.example.com');

    // If the mock is satisfied (POST matched), this resolves without error
    const result = await requestTimestamp('https://tsa.example.com', BUNDLE_HASH);
    expect(typeof result.token).toBe('string');
  });
});

// ---------------------------------------------------------------------------
// verifyTimestamp: GeneralizedTime fractional seconds
// ---------------------------------------------------------------------------

describe('verifyTimestamp -- GeneralizedTime parsing', () => {
  it('parses fractional seconds correctly', () => {
    const hashBytes = new Uint8Array(32).fill(0x11);
    const bundleHash = 'sha256:' + [...hashBytes].map(b => b.toString(16).padStart(2, '0')).join('');
    // GeneralizedTime with .5 fractional seconds
    const token = buildTimeStampToken(buildTSTInfo(hashBytes, '20260316120000.5Z'));
    const tokenBase64 = btoa(String.fromCharCode(...token));

    const result = verifyTimestamp(tokenBase64, bundleHash);
    expect(result.valid).toBe(true);
    // .5 seconds = 500 ms
    expect(result.genTime).toBe('2026-03-16T12:00:00.500Z');
  });
});
