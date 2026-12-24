// tva
import { env } from 'cloudflare:test';
import { fetchMock } from './fetch-mock.js';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { performCapture, captureHeaders } from '../src/capture.js';
import { createCapture, getCapture, getArchivedSigningKey } from '../src/db.js';
import { buildWacz } from '../src/wacz.js';
import { buildWarc } from '../src/warc.js';
import { toSurt } from '../src/cdxj.js';
import { canonicalize } from '../src/canonical-json.js';
import { verifyTimestamp } from '../src/rfc3161.js';
import { softwareId } from '../src/build-info.js';
import { unzipSync } from 'fflate';
import { stubTsa } from './tsa-stub.js';
import { PNG_BYTES, TEST_HTML, TEST_URL, TEST_IP, stubRenderer } from './fixtures.js';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const TEST_ID = 'cap_ac20001234567890abcdef1234560001';
const TEST_ORIGIN = 'https://example.com';

// ---------------------------------------------------------------------------
// KV / R2 cleanup
// ---------------------------------------------------------------------------

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM captures WHERE id = ?').bind(TEST_ID).run();
  // Clean up per-capture individual artifacts
  const prefix = `captures/${TEST_ID}`;
  await Promise.all([
    env.BUCKET.delete(`${prefix}/screenshot.png`),
    env.BUCKET.delete(`${prefix}/screenshot-before.png`),
    env.BUCKET.delete(`${prefix}/rendered.html`),
    env.BUCKET.delete(`${prefix}/headers.json`),
  ]);
  // Clean up any .wacz objects from prior tests (content-addressed, unpredictable keys)
  const listed = await env.BUCKET.list({ prefix: 'captures/' });
  await Promise.all(
    listed.objects
      .filter(obj => obj.key.endsWith('.wacz'))
      .map(obj => env.BUCKET.delete(obj.key)),
  );
});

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

function mockHeaderFetch(opts = {}) {
  fetchMock
    .get(TEST_ORIGIN)
    .intercept({ path: '/', method: 'GET' })
    .reply(opts.status ?? 200, opts.body ?? 'ok', {
      headers: opts.headers ?? { 'content-type': 'text/html' },
    });
}

// ---------------------------------------------------------------------------
// Integration tests: WACZ written to R2 and KV
// ---------------------------------------------------------------------------

describe('WACZ integration -- R2 storage', () => {
  it('writes at least one .wacz object to R2 after capture', async () => {
    mockHeaderFetch();
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stubRenderer);

    const listed = await env.BUCKET.list({ prefix: 'captures/' });
    const waczObjects = listed.objects.filter(obj => obj.key.endsWith('.wacz'));
    expect(waczObjects.length).toBeGreaterThanOrEqual(1);
  });

  it('WACZ contains expected files', async () => {
    mockHeaderFetch();
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stubRenderer);

    const listed = await env.BUCKET.list({ prefix: 'captures/' });
    const waczKey = listed.objects.find(obj => obj.key.endsWith('.wacz'))?.key;
    expect(waczKey).toBeDefined();

    const obj = await env.BUCKET.get(waczKey);
    const waczBytes = new Uint8Array(await obj.arrayBuffer());
    const files = unzipSync(waczBytes);

    expect(files['datapackage.json']).toBeDefined();
    expect(files['datapackage-digest.json']).toBeDefined();
    expect(files['archive/data.warc']).toBeDefined();
    expect(files['indexes/index.cdxj']).toBeDefined();
    expect(files['pages/pages.jsonl']).toBeDefined();
  });

  it('datapackage.json has correct structure', async () => {
    mockHeaderFetch();
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stubRenderer);

    const listed = await env.BUCKET.list({ prefix: 'captures/' });
    const waczKey = listed.objects.find(obj => obj.key.endsWith('.wacz'))?.key;
    const obj = await env.BUCKET.get(waczKey);
    const waczBytes = new Uint8Array(await obj.arrayBuffer());
    const files = unzipSync(waczBytes);

    const dp = JSON.parse(new TextDecoder().decode(files['datapackage.json']));
    expect(dp.profile).toBe('data-package');
    expect(dp.wacz_version).toBe('1.1.1');
    expect(Array.isArray(dp.resources)).toBe(true);
    expect(dp.resources.length).toBe(3);

    const names = dp.resources.map(r => r.name);
    expect(names).toContain('data.warc');
    expect(names).toContain('index.cdxj');
    expect(names).toContain('pages.jsonl');

    for (const resource of dp.resources) {
      expect(typeof resource.name).toBe('string');
      expect(typeof resource.path).toBe('string');
      expect(typeof resource.hash).toBe('string');
      expect(typeof resource.bytes).toBe('number');
    }
  });

  it('resource hashes in datapackage.json match actual file bytes', async () => {
    mockHeaderFetch();
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stubRenderer);

    const listed = await env.BUCKET.list({ prefix: 'captures/' });
    const waczKey = listed.objects.find(obj => obj.key.endsWith('.wacz'))?.key;
    const obj = await env.BUCKET.get(waczKey);
    const waczBytes = new Uint8Array(await obj.arrayBuffer());
    const files = unzipSync(waczBytes);

    const dp = JSON.parse(new TextDecoder().decode(files['datapackage.json']));

    // path-to-zip-key mapping
    const pathToKey = {
      'archive/data.warc': 'archive/data.warc',
      'indexes/index.cdxj': 'indexes/index.cdxj',
      'pages/pages.jsonl': 'pages/pages.jsonl',
    };

    for (const resource of dp.resources) {
      const fileBytes = files[pathToKey[resource.path]];
      expect(fileBytes).toBeDefined();
      const hashBuf = await crypto.subtle.digest('SHA-256', fileBytes);
      const computed = 'sha256:' + [...new Uint8Array(hashBuf)]
        .map(b => b.toString(16).padStart(2, '0')).join('');
      expect(computed).toBe(resource.hash);
    }
  });

  it('datapackage-digest.json includes keyId in self-signature (v0.2.0)', async () => {
    mockHeaderFetch();
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stubRenderer);

    const listed = await env.BUCKET.list({ prefix: 'captures/' });
    const waczKey = listed.objects.find(obj => obj.key.endsWith('.wacz'))?.key;
    const obj = await env.BUCKET.get(waczKey);
    const waczBytes = new Uint8Array(await obj.arrayBuffer());
    const files = unzipSync(waczBytes);

    const digest = JSON.parse(new TextDecoder().decode(files['datapackage-digest.json']));
    // v0.2.0: keyId lives in the self-signature entry
    expect(digest.signedData.version).toBe('0.2.0');
    const selfSig = digest.signedData.signatures.find(s => s.type === 'self');
    expect(selfSig).toBeDefined();
    expect(selfSig.keyId).toBeDefined();
    expect(typeof selfSig.keyId).toBe('string');
    expect(selfSig.keyId).toMatch(/^[0-9a-f]{8}$/);
  });

  it('KV record includes wacz.keyId after capture', async () => {
    mockHeaderFetch();
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stubRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.wacz.keyId).toBeDefined();
    expect(typeof record.wacz.keyId).toBe('string');
    expect(record.wacz.keyId).toMatch(/^[0-9a-f]{8}$/);
  });

  it('datapackage-digest.json has a valid Ed25519 signature (v0.2.0)', async () => {
    mockHeaderFetch();
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stubRenderer);

    const listed = await env.BUCKET.list({ prefix: 'captures/' });
    const waczKey = listed.objects.find(obj => obj.key.endsWith('.wacz'))?.key;
    const obj = await env.BUCKET.get(waczKey);
    const waczBytes = new Uint8Array(await obj.arrayBuffer());
    const files = unzipSync(waczBytes);

    const digest = JSON.parse(new TextDecoder().decode(files['datapackage-digest.json']));
    // v0.2.0: hash is at signedData.hash; signature and publicKey are in the self entry
    const { hash } = digest.signedData;
    const selfSig = digest.signedData.signatures.find(s => s.type === 'self');
    expect(selfSig).toBeDefined();
    const { signature, publicKey } = selfSig;

    // Import the embedded public key (raw 32-byte Ed25519 key)
    const publicKeyBytes = Uint8Array.from(atob(publicKey), c => c.charCodeAt(0));
    const pubKey = await crypto.subtle.importKey('raw', publicKeyBytes, 'Ed25519', true, ['verify']);

    // Signed payload: UTF-8 bytes of the bundleHash string "sha256:{hex}"
    const signatureBytes = Uint8Array.from(atob(signature), c => c.charCodeAt(0));
    const dataBytes = new TextEncoder().encode(hash);

    const valid = await crypto.subtle.verify('Ed25519', pubKey, signatureBytes, dataBytes);
    expect(valid).toBe(true);
  });

  it('signing key is archived in KV after capture', async () => {
    mockHeaderFetch();
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stubRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    const keyId = record.wacz.keyId;
    expect(keyId).toBeDefined();

    // Verify the key is archived in D1
    const archived = await getArchivedSigningKey(env.DB, keyId);
    expect(archived).not.toBeNull();
    expect(archived.algorithm).toBe('Ed25519');
    expect(typeof archived.publicKey).toBe('string');
    expect(typeof archived.archivedAt).toBe('string');
  });

  it('KV record includes wacz.key, wacz.bundleHash, wacz.size after capture', async () => {
    mockHeaderFetch();
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stubRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.wacz).toBeDefined();
    expect(typeof record.wacz.key).toBe('string');
    expect(record.wacz.key).toMatch(/^captures\/.+\.wacz$/);
    expect(typeof record.wacz.bundleHash).toBe('string');
    expect(record.wacz.bundleHash).toMatch(/^sha256:/);
    expect(typeof record.wacz.size).toBe('number');
    expect(record.wacz.size).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Graceful degradation
// ---------------------------------------------------------------------------

describe('WACZ -- graceful degradation', () => {
  it('buildWacz returns null when env has no SIGNING_KEY', async () => {
    const result = await buildWacz(
      TEST_URL,
      new Date().toISOString(),
      { screenshotBefore: PNG_BYTES, screenshotAfter: null, html: TEST_HTML, headers: null, captureSettings: null },
      {}, // env with no SIGNING_KEY
    );
    expect(result).toBeNull();
  });

  it('timestampStatus is skipped when env has no TSA_URL', async () => {
    const result = await buildWacz(
      TEST_URL,
      new Date().toISOString(),
      { screenshotBefore: PNG_BYTES, screenshotAfter: null, html: TEST_HTML, headers: null, captureSettings: null },
      { SIGNING_KEY: env.SIGNING_KEY },
    );
    expect(result).not.toBeNull();
    expect(result.timestampStatus).toBe('skipped');
  });

  it('timestampStatus is error when TSA returns HTTP 500', async () => {
    fetchMock
      .get('https://tsa-fail.test')
      .intercept({ method: 'POST', path: '/' })
      .reply(500);

    const result = await buildWacz(
      TEST_URL,
      new Date().toISOString(),
      { screenshotBefore: PNG_BYTES, screenshotAfter: null, html: TEST_HTML, headers: null, captureSettings: null },
      { SIGNING_KEY: env.SIGNING_KEY, TSA_URL: 'https://tsa-fail.test/' },
    );
    expect(result).not.toBeNull();
    expect(result.timestampStatus).toBe('error');
  });

  it('timestampStatus is error when TSA is unreachable', async () => {
    const result = await buildWacz(
      TEST_URL,
      new Date().toISOString(),
      { screenshotBefore: PNG_BYTES, screenshotAfter: null, html: TEST_HTML, headers: null, captureSettings: null },
      { SIGNING_KEY: env.SIGNING_KEY, TSA_URL: 'https://tsa-unreachable.test/' },
    );
    expect(result).not.toBeNull();
    expect(result.timestampStatus).toBe('error');
  });
});

// ---------------------------------------------------------------------------
// datapackage-digest.json, byte for byte. The expected file is put together here
// from datapackage.json, the key and the tokens, so a change in the signing code
// that moves a field or signs other bytes fails.
// ---------------------------------------------------------------------------

describe('datapackage-digest.json', () => {
  const CREATED = '2026-12-24T13:51:54.353Z';
  const TSA_URL = 'http://tsa.test/';
  const QUALIFIED_TSA_URL = 'https://qualified-tsa.test/';
  const base64 = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer)));
  const sha256Text = async (bytes) => 'sha256:' + [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map(b => b.toString(16).padStart(2, '0')).join('');

  async function buildWith(tsaEnv, options) {
    const result = await buildWacz(
      TEST_URL,
      CREATED,
      { screenshotBefore: PNG_BYTES, screenshotAfter: null, html: TEST_HTML, headers: null, captureSettings: null },
      { SIGNING_KEY: env.SIGNING_KEY, ...tsaEnv },
      options,
    );
    const files = unzipSync(new Uint8Array(await new Blob(result.waczParts).arrayBuffer()));
    return { result, dpBytes: files['datapackage.json'], digestText: new TextDecoder().decode(files['datapackage-digest.json']) };
  }

  async function expectedDigest({ result, dpBytes, digestText }, tsaUrls) {
    const enc = new TextEncoder();
    const bundleHash = await sha256Text(enc.encode(canonicalize(JSON.parse(new TextDecoder().decode(dpBytes)))));
    const key = await crypto.subtle.importKey(
      'pkcs8', Uint8Array.from(atob(env.SIGNING_KEY), c => c.charCodeAt(0)), 'Ed25519', false, ['sign'],
    );
    const tokens = JSON.parse(digestText).signedData.signatures.slice(1).map(entry => entry.token);
    tokens.forEach(token => expect(verifyTimestamp(token, bundleHash).valid).toBe(true));
    return JSON.stringify({
      path: 'datapackage.json',
      hash: await sha256Text(dpBytes),
      signedData: {
        hash: bundleHash,
        created: CREATED,
        software: softwareId(),
        version: '0.2.0',
        signatures: [
          {
            type: 'self',
            // Ed25519 has no random part: the same key and bytes give the same signature
            signature: base64(await crypto.subtle.sign('Ed25519', key, enc.encode(bundleHash))),
            publicKey: result.publicKeyBase64,
            keyId: result.keyId,
          },
          ...tsaUrls.map(([type, tsa], i) => ({ type, token: tokens[i], tsa })),
        ],
      },
    }, null, 2);
  }

  it('has the signature and both timestamps', async () => {
    stubTsa(fetchMock, TSA_URL);
    stubTsa(fetchMock, QUALIFIED_TSA_URL);
    const built = await buildWith({ TSA_URL, QUALIFIED_TSA_URL }, { qualifiedTimestamps: true });
    expect(built.digestText).toBe(await expectedDigest(built, [['rfc3161', TSA_URL], ['rfc3161_qualified', QUALIFIED_TSA_URL]]));
    expect([built.result.timestampStatus, built.result.qualifiedTimestampStatus]).toEqual(['present', 'present']);
  });

  it('leaves out the qualified timestamp nobody asked for', async () => {
    stubTsa(fetchMock, TSA_URL);
    const built = await buildWith({ TSA_URL, QUALIFIED_TSA_URL });
    expect(built.digestText).toBe(await expectedDigest(built, [['rfc3161', TSA_URL]]));
    expect([built.result.timestampStatus, built.result.qualifiedTimestampStatus]).toEqual(['present', 'skipped']);
  });

  it('has the signature alone when both authorities fail', async () => {
    const built = await buildWith({ TSA_URL, QUALIFIED_TSA_URL }, { qualifiedTimestamps: true });
    expect(built.digestText).toBe(await expectedDigest(built, []));
    expect([built.result.timestampStatus, built.result.qualifiedTimestampStatus]).toEqual(['error', 'error']);
  });
});

// ---------------------------------------------------------------------------
// Signing round-trip (acceptance criteria)
// ---------------------------------------------------------------------------

describe('Signing round-trip', () => {
  it('sign -> verify returns true; tampered byte returns false', async () => {
    const { privateKey, publicKey } = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);

    const manifest = { url: TEST_URL, ts: '20260101000000', hash: 'sha256:abc123' };
    const data = new TextEncoder().encode(canonicalize(manifest));

    const sig = await crypto.subtle.sign('Ed25519', privateKey, data);

    const valid = await crypto.subtle.verify('Ed25519', publicKey, sig, data);
    expect(valid).toBe(true);

    // Tamper: flip one byte
    const tampered = new Uint8Array(data);
    tampered[0] ^= 0x01;
    const invalid = await crypto.subtle.verify('Ed25519', publicKey, sig, tampered);
    expect(invalid).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Canonical JSON stability (acceptance criteria)
// ---------------------------------------------------------------------------

describe('Canonical JSON stability', () => {
  it('produces byte-identical output regardless of key insertion order', () => {
    const a = { z: 3, wacz_version: '1.1.1', profile: 'data-package', resources: [] };
    const b = { profile: 'data-package', resources: [], wacz_version: '1.1.1', z: 3 };
    const ca = new TextEncoder().encode(canonicalize(a));
    const cb = new TextEncoder().encode(canonicalize(b));
    expect(ca).toEqual(cb);
  });
});

// ---------------------------------------------------------------------------
// WARC structure unit assertions
// ---------------------------------------------------------------------------

describe('WARC structure', () => {
  it('produces records with WARC/1.1 header and CRLF line endings', async () => {
    const { warcParts } = await buildWarc(
      TEST_URL,
      new Date().toISOString(),
      { screenshotBefore: PNG_BYTES, screenshotAfter: null, html: TEST_HTML, headers: null, captureSettings: null },
    );
    const text = await new Blob(warcParts).text();
    expect(text.startsWith('WARC/1.1\r\n')).toBe(true);
    // All header lines use CRLF
    expect(text).toContain('\r\n');
  });
});

// ---------------------------------------------------------------------------
// CDXJ SURT transform unit assertions
// ---------------------------------------------------------------------------

describe('CDXJ SURT transform', () => {
  it('toSurt transforms https://example.com/path to com,example)/path', () => {
    expect(toSurt('https://example.com/path')).toBe('com,example)/path');
  });

  it('toSurt passes through urn: URIs unchanged', () => {
    expect(toSurt('urn:wrl:screenshot:https://example.com')).toBe('urn:wrl:screenshot:https://example.com');
  });

  it('toSurt returns unparseable URL as-is', () => {
    expect(toSurt('not a valid url')).toBe('not a valid url');
  });
});

// ---------------------------------------------------------------------------
// ReplayWeb.page found no page in WRL bundles (backlog #109): the index named
// the WARC 'archive/data.warc' where WACZ names files relative to archive/, and
// the headers record, indexed under the page URL and timestamp, replaced the
// page in the replay tool's lookup.
// ---------------------------------------------------------------------------

describe('CDXJ index that replay tools can read', () => {
  async function bundleFiles() {
    const result = await buildWacz(
      TEST_URL,
      new Date().toISOString(),
      {
        screenshotBefore: PNG_BYTES, screenshotAfter: null, html: TEST_HTML,
        headers: { status: 200, statusText: 'OK', headers: { 'content-type': 'text/html' } },
        captureSettings: null,
      },
      { SIGNING_KEY: env.SIGNING_KEY },
    );
    const files = unzipSync(new Uint8Array(await new Blob(result.waczParts).arrayBuffer()));
    const text = (name) => new TextDecoder().decode(files[name]);
    const index = text('indexes/index.cdxj').trim().split('\n')
      .map(line => JSON.parse(line.slice(line.indexOf('{'))));
    return { index, warc: text('archive/data.warc') };
  }

  it('names the WARC relative to archive/', async () => {
    const { index } = await bundleFiles();
    expect(index.map(entry => entry.filename)).toEqual(['data.warc', 'data.warc']);
  });

  it('indexes the page URL once, pointing to the page', async () => {
    const { index } = await bundleFiles();
    const page = index.filter(entry => entry.url === TEST_URL);
    expect(page).toHaveLength(1);
    expect(page[0].mime).toBe('text/html');
    expect(page[0].status).toBe('200');
  });

  it('keeps the headers record in the WARC', async () => {
    const { warc } = await bundleFiles();
    expect(warc).toContain('WARC-Type: metadata\r\n');
  });
});

// ---------------------------------------------------------------------------
// Bundles name the WRL build that made them; before phase 0161 they all said WRL/0.1.
// BUILD_VERSION and BUILD_COMMIT come from `wrangler deploy --define`.
// ---------------------------------------------------------------------------

describe('WRL build in bundles and the header fetch', () => {
  afterEach(() => {
    delete globalThis.BUILD_VERSION;
    delete globalThis.BUILD_COMMIT;
  });

  async function bundleSoftware() {
    const result = await buildWacz(
      TEST_URL,
      new Date().toISOString(),
      { screenshotBefore: PNG_BYTES, screenshotAfter: null, html: TEST_HTML, headers: null, captureSettings: null },
      { SIGNING_KEY: env.SIGNING_KEY },
    );
    const files = unzipSync(new Uint8Array(await new Blob(result.waczParts).arrayBuffer()));
    const text = (name) => new TextDecoder().decode(files[name]);
    return {
      datapackage: JSON.parse(text('datapackage.json')).software,
      digest: JSON.parse(text('datapackage-digest.json')).signedData.software,
      warc: text('archive/data.warc'),
    };
  }

  it('records the release and commit in datapackage.json, the signed digest and the WARC warcinfo', async () => {
    globalThis.BUILD_VERSION = '1.3.0';
    globalThis.BUILD_COMMIT = '564eae405f3ca21247c1e347a7195ce5bd245f12';
    const software = await bundleSoftware();
    expect(software.datapackage).toBe('WRL/1.3.0+564eae4');
    expect(software.digest).toBe('WRL/1.3.0+564eae4');
    expect(software.warc).toContain('software: WRL/1.3.0+564eae4\r\n');
  });

  it('says dev when the build is not stamped (tests, wrangler dev)', async () => {
    const software = await bundleSoftware();
    expect(software.datapackage).toBe('WRL/dev');
    expect(software.digest).toBe('WRL/dev');
    expect(software.warc).toContain('software: WRL/dev\r\n');
  });

  it('sends the release and commit as the header fetch User-Agent', async () => {
    globalThis.BUILD_VERSION = '1.3.0';
    globalThis.BUILD_COMMIT = '564eae405f3ca21247c1e347a7195ce5bd245f12';
    let userAgent;
    fetchMock
      .get(TEST_ORIGIN)
      .intercept({ path: '/', method: 'GET' })
      .reply(200, ({ headers }) => { userAgent = headers['user-agent']; return ''; });
    await captureHeaders(TEST_ORIGIN + '/');
    expect(userAgent).toBe('WRL/1.3.0+564eae4 (Web Resource Ledger)');
  });
});
