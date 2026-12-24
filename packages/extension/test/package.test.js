// tva
// The shipped folder as a whole: manifest, texts and the ZIP.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { extensionFiles, zipExtension } from '../scripts/build.js';
import { REASON_KEYS } from '../extension/lib/reasons.js';

const dir = join(import.meta.dirname, '..');
const shipped = join(dir, 'extension');
const read = (name) => readFileSync(join(shipped, name), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const messages = JSON.parse(read('_locales/en/messages.json'));
const API = 'https://api.webresourceledger.com';

test('the manifest asks for no more than decided in phase 0290', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'alarms', 'contextMenus', 'storage']);
  assert.deepEqual(manifest.optional_permissions, ['tabs']);
  assert.deepEqual(manifest.host_permissions, [`${API}/*`]);
  assert.equal(manifest.content_scripts, undefined);
  assert.equal(manifest.externally_connectable, undefined);
  assert.equal(manifest.content_security_policy.extension_pages,
    `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src ${API}`);
});

test('the versions agree and every file the manifest names exists', () => {
  assert.equal(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version, manifest.version);
  const files = [manifest.background.service_worker, manifest.action.default_popup, manifest.options_ui.page, ...Object.values(manifest.icons)];
  for (const file of files) assert.ok(existsSync(join(shipped, file)), file);
});

const codeFiles = readdirSync(shipped, { recursive: true }).filter((name) => /\.(js|html)$/.test(name));

test('no address but WRL\'s own, no code from elsewhere, no synced storage', () => {
  for (const name of codeFiles) {
    const text = read(name);
    for (const [url] of text.matchAll(/https?:\/\/[a-z0-9.-]+/gi)) assert.match(url, /^https:\/\/([a-z]+\.)?webresourceledger\.com$/, `${name}: ${url}`);
    assert.doesNotMatch(text, /storage\.sync|\beval\(|new Function|innerHTML|on(click|load)="/, name);
  }
});

test('every text that is used exists, and every text that exists is used', () => {
  const used = new Set(REASON_KEYS);
  const source = codeFiles.map(read).join('\n');
  for (const [, key] of source.matchAll(/data-i18n(?:-[a-z]+)?="([A-Za-z0-9_]+)"/g)) used.add(key);
  for (const [, key] of source.matchAll(/\bt\('([A-Za-z0-9_]+)'/g)) used.add(key);
  for (const [, key] of source.matchAll(/\bcount\('([A-Za-z0-9_]+)'/g)) { used.add(`${key}One`); used.add(`${key}Many`); }
  for (const [, key] of JSON.stringify(manifest).matchAll(/__MSG_([A-Za-z0-9_]+)__/g)) used.add(key);
  assert.deepEqual([...used].filter((key) => !messages[key]), []);
  assert.deepEqual(Object.keys(messages).filter((key) => !used.has(key)), []);
});

test('texts are plain: placeholders match, no dashes or curly quotes', () => {
  for (const [key, { message, placeholders = {} }] of Object.entries(messages)) {
    assert.doesNotMatch(message, /[—–“”‘’]| -- /, key);
    const names = [...message.matchAll(/\$([A-Z]+)\$/g)].map((m) => m[1].toLowerCase());
    assert.deepEqual([...new Set(names)].sort(), Object.keys(placeholders).sort(), key);
  }
  assert.ok(messages.extensionName.message.length <= 75);
  assert.ok(messages.extensionDescription.message.length <= 132);
});

test('the ZIP has exactly the shipped files, with the manifest at the top level', () => {
  const zip = unzipSync(zipExtension());
  assert.deepEqual(Object.keys(zip).sort(), extensionFiles().sort());
  assert.deepEqual(JSON.parse(strFromU8(zip['manifest.json'])), manifest);
  assert.ok(extensionFiles().every((name) => /\.(js|json|html|css|png)$/.test(name)));
});

test('the ZIP is the same byte for byte in every time zone', () => {
  const hash = (TZ) => execFileSync(process.execPath, ['-e', `
    import('${join(dir, 'scripts/build.js')}').then(async ({ zipExtension }) =>
      console.log((await import('node:crypto')).createHash('sha256').update(zipExtension()).digest('hex')))`],
  { env: { ...process.env, TZ }, encoding: 'utf8' });
  assert.equal(hash('Pacific/Auckland'), hash('America/Los_Angeles'));
});

test('a build for another WRL server changes the address everywhere and says so in the name', () => {
  const zip = unzipSync(zipExtension({ api: 'https://staging.webresourceledger.com' }));
  const other = JSON.parse(strFromU8(zip['manifest.json']));
  assert.deepEqual(other.host_permissions, ['https://staging.webresourceledger.com/*']);
  assert.match(other.name, /staging\.webresourceledger\.com/);
  for (const [name, data] of Object.entries(zip)) if (/\.(js|json|html)$/.test(name)) assert.ok(!strFromU8(data).includes(API), name);
});
