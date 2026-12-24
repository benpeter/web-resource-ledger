// tva
/**
 * The Chat exports view (phase 0297). The browser hashes the user's files,
 * sends WRL the hashes and puts the files next to WRL's signature in a ZIP.
 * Pure helpers are pulled out of the view string the way test/ui-submit.test.js
 * does. test/integration/records-ui.test.js runs the view in a real browser and
 * records what it sends.
 */

import { env } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { unzipSync } from 'fflate';
import { RECORDS_JS } from '../src/ui/ui-records.js';
import { AUTH_JS } from '../src/ui/ui-auth.js';
import { htmlDashboard } from '../src/ui/ui-shell.js';
import { MAX_NOTE_LENGTH, MAX_RECORD_BYTES, MAX_RECORD_FILES, RECORD_TOOLS, parseFileRecord } from '../src/records.js';
import { signDatapackage } from '../src/sign-datapackage.js';
import { getSigningKeys } from '../src/signing.js';
import { verifyWacz } from '../src/verify.js';

function evalFromSource(functionName) {
  // eslint-disable-next-line no-new-func
  return new Function(RECORDS_JS + '\nreturn ' + functionName + ';')();
}

const NAME = 'WhatsApp Chat mit Anna Müller 😀.zip';
const CONTENT = '[24.12.26, 13:51] Anna: ja';
const file = (content = CONTENT, name = NAME) => new File([content], name);
const sha256 = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
  .map((b) => b.toString(16).padStart(2, '0')).join('');

// What POST /v1/records answers, without the timestamp
async function recordFor(files) {
  const datapackage = {
    profile: 'data-package',
    created: '2026-12-24T13:51:54.353Z',
    wrlRecord: { version: 1, kind: 'file-hashes' },
    resources: files.map(({ sha256: hash, bytes, extension }, i) => ({
      name: `file-${i + 1}`, path: `original/file-${i + 1}${extension ? `.${extension}` : ''}`, hash: `sha256:${hash}`, bytes,
    })),
  };
  const signed = await signDatapackage(datapackage, datapackage.created, { ...env, TSA_URL: undefined });
  return {
    createdAt: datapackage.created,
    files: datapackage.resources.map(({ path }) => ({ path })),
    signatureFiles: { 'datapackage.json': signed.datapackageText, 'datapackage-digest.json': signed.digestText },
  };
}

describe('reading a file', () => {
  const readFile = evalFromSource('records_readFile');
  const crc32 = evalFromSource('records_crc32');

  it('gives the hash, the size, the CRC-32 and the extension', async () => {
    const read = await readFile(file('123456789', 'a.TXT'));
    expect(read).toMatchObject({ bytes: 9, crc: 0xcbf43926, extension: 'txt' });
    expect(read.sha256).toBe(await sha256(new TextEncoder().encode('123456789')));
  });

  it('works out the CRC-32 across the pauses it makes every 8 MB', async () => {
    // CRC-32 of 9 MiB of zeros, from python3 -c 'import zlib; print(zlib.crc32(bytes(9 << 20)))'
    expect(await crc32(new Uint8Array(9 << 20))).toBe(1663126445);
  });

  it('names the file on the page when the browser cannot read it', async () => {
    const gone = { name: 'chat.zip', arrayBuffer: () => Promise.reject(new DOMException('gone', 'NotReadableError')) };
    await expect(readFile(gone)).rejects.toThrow('Your browser could not read chat.zip. Choose the file again.');
  });
});

describe('the file type', () => {
  const extension = evalFromSource('records_extension');

  it('is the extension in lower case', () => {
    expect(extension('Chat with Anna.zip')).toBe('zip');
    expect(extension('EXPORT.JSON')).toBe('json');
    expect(extension('mail.tar.gz')).toBe('gz');
  });

  it('is left out when it could be a part of a name', () => {
    for (const name of ['export', 'chat with anna.schmidt', '.zip', 'chat.müller', 'x.']) expect(extension(name)).toBeUndefined();
  });
});

describe('the request', () => {
  const body = evalFromSource('records_body');
  const readFile = evalFromSource('records_readFile');

  it('holds hashes, sizes, extensions, the app and the note, and no file name', async () => {
    const sent = body('whatsapp', [await readFile(file()), await readFile(file('b', 'notes'))], ' Case 7 ', null);
    expect(sent).toEqual({
      tool: 'whatsapp',
      files: [
        { sha256: await sha256(new TextEncoder().encode(CONTENT)), bytes: CONTENT.length, extension: 'zip' },
        { sha256: await sha256(new TextEncoder().encode('b')), bytes: 1 },
      ],
      note: 'Case 7',
    });
    const text = JSON.stringify(sent);
    for (const part of ['Anna', 'WhatsApp Chat', 'notes', 'name']) expect(text).not.toContain(part);
    expect(parseFileRecord(JSON.parse(text), env).error).toBeUndefined();
  });

  it('has the qualified timestamp only when a choice was made, and no empty note', () => {
    expect(body('slack', [], '  ', null)).toEqual({ tool: 'slack', files: [] });
    expect(body('slack', [], '', true)).toEqual({ tool: 'slack', files: [], qualifiedTimestamp: true });
    expect(body('slack', [], '', false)).toEqual({ tool: 'slack', files: [], qualifiedTimestamp: false });
  });

  it('offers the apps and keeps the limits of the API', () => {
    expect(Object.keys(evalFromSource('RECORDS_APPS'))).toEqual(RECORD_TOOLS);
    expect(evalFromSource('RECORDS_MAX_FILES')).toBe(MAX_RECORD_FILES);
    expect(evalFromSource('RECORDS_MAX_BYTES')).toBe(MAX_RECORD_BYTES);
    expect(evalFromSource('RECORDS_MAX_NOTE')).toBe(MAX_NOTE_LENGTH);
  });
});

describe('the ZIP', () => {
  const readFiles = evalFromSource('records_readFiles');
  const zip = evalFromSource('records_zip');
  const make = async (files) => {
    const read = await readFiles(files, () => {});
    const record = await recordFor(read);
    return { record, bytes: new Uint8Array(await (await zip(record, read)).arrayBuffer()) };
  };

  it('opens, holds the files byte for byte and passes the check', async () => {
    const { record, bytes } = await make([file(), file('second', 'b.txt'), file('third', 'no extension')]);
    const entries = unzipSync(bytes);
    expect(Object.keys(entries)).toEqual(['datapackage.json', 'datapackage-digest.json', 'original/file-1.zip', 'original/file-2.txt', 'original/file-3']);
    expect(new TextDecoder().decode(entries['original/file-1.zip'])).toBe(CONTENT);
    expect(new TextDecoder().decode(entries['datapackage.json'])).toBe(record.signatureFiles['datapackage.json']);
    // The user's own file name is not in it: they may pass the record on
    expect(new TextDecoder('latin1').decode(bytes)).not.toContain('Anna M');

    const { publicKeyBytes } = await getSigningKeys(env);
    expect((await verifyWacz(bytes, publicKeyBytes)).verified).toBe(true);
    const at = new TextDecoder('latin1').decode(bytes).indexOf('Anna: ja');
    bytes[at] ^= 1;
    const changed = await verifyWacz(bytes, publicKeyBytes);
    expect(changed.verified).toBe(false);
    expect(changed.checks.filter((c) => c.status === 'fail').map((c) => c.name)).toEqual(['artifactHashes']);
  });

  it('has the CRC-32, the time of the record and no compression in both headers', async () => {
    const { bytes } = await make([file('123456789', 'a.txt')]);
    const view = new DataView(bytes.buffer);
    const end = bytes.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 10, true)).toBe(3);
    let at = view.getUint32(end + 16, true);
    expect(at + view.getUint32(end + 12, true)).toBe(end);
    for (let i = 0; i < 3; i++) {
      const local = view.getUint32(at + 42, true);
      expect(view.getUint32(at, true)).toBe(0x02014b50);
      expect(view.getUint32(local, true)).toBe(0x04034b50);
      expect(bytes.slice(at + 6, at + 32)).toEqual(bytes.slice(local + 4, local + 30));
      expect(view.getUint16(at + 10, true)).toBe(0);
      expect(view.getUint16(at + 12, true)).toBe((13 << 11) | (51 << 5) | 27);
      expect(view.getUint16(at + 14, true)).toBe((46 << 9) | (12 << 5) | 24);
      if (i === 2) expect(view.getUint32(at + 16, true)).toBe(0xcbf43926);
      at += 46 + view.getUint16(at + 28, true);
    }
  });

  it('reads one file at a time and says which', async () => {
    const seen = [];
    await readFiles([file('a'), file('b')], (i) => seen.push(i));
    expect(seen).toEqual([0, 1]);
  });
});

describe('what stops a record in the browser', () => {
  const problem = evalFromSource('records_problem');
  const sized = (size, name = 'chat.zip') => ({ name, size });

  it('has the text of the spec for each', () => {
    expect(problem('', [sized(1)])).toEqual({ field: 'app', text: 'Choose the app the export comes from.' });
    expect(problem('slack', [])).toEqual({ field: 'files', text: 'Choose at least one file.' });
    expect(problem('slack', [sized(1), sized(0, 'Anna.txt')])).toEqual({ field: 'files', text: 'Anna.txt is empty.' });
    expect(problem('slack', Array(21).fill(sized(1)))).toEqual({ field: 'files', text: 'A record can hold 20 files.' });
    expect(problem('slack', [sized(300 << 20), sized((200 << 20) + 1)]))
      .toEqual({ field: 'files', text: 'These files are 501 MB together. A record can hold 500 MB.' });
  });

  it('lets a record at the limits through', () => {
    expect(problem('slack', [sized(500 << 20)])).toBeNull();
    expect(problem('slack', Array(20).fill(sized(1)))).toBeNull();
  });
});

describe('the answer of the API', () => {
  const errorText = evalFromSource('records_errorText');

  it('is shown as it is, also for a quota', () => {
    const detail = 'The timestamp service did not answer. Nothing was recorded or counted. Try again in a few minutes.';
    expect(errorText(503, { detail })).toBe(detail);
    expect(errorText(429, { detail: 'Monthly capture limit reached.', limitType: 'quota' })).toBe('Monthly capture limit reached.');
    expect(errorText(502, null)).toBe('Could not create the record (HTTP 502). Try again.');
  });
});

describe('the banner for 429', () => {
  const banner = async (retryAfter) => {
    const shown = [];
    const fetch = async () => new Response('{}', { status: 429, headers: { 'Retry-After': retryAfter } });
    // eslint-disable-next-line no-new-func
    const apiFetch = new Function('fetch', 'sessionStorage', 'shown', AUTH_JS + `
      showGlobalError = function(message) { shown.push(message); };
      return apiFetch;`)(fetch, { getItem: () => null }, shown);
    expect((await apiFetch('/v1/records')).status).toBe(429);
    return shown;
  };

  it('gives the seconds of a rate limit, and leaves a used-up quota to the view', async () => {
    expect(await banner('12')).toEqual(['Too many requests. Please wait 12 seconds and try again.']);
    // The day the quota resets, not a wait
    expect(await banner('Fri, 01 Jan 2027 00:00:00 GMT')).toEqual([]);
  });
});

describe('the dashboard', () => {
  it('has the view, its route and a link that API keys see too', async () => {
    const html = await htmlDashboard().text();
    expect(html).toContain('function renderRecords(');
    expect(html).toMatch(/path === '\/records'/);
    const links = AUTH_JS.slice(AUTH_JS.indexOf("'#/sites', 'Sites'"), AUTH_JS.indexOf("'#/schedules', 'Schedules'"));
    expect(links).toContain("'#/records', 'Chat exports'");
    expect(links.indexOf("'#/records'")).toBeLessThan(links.indexOf("_authMethod === 'session'"));
  });
});
