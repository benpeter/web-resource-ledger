// tva
// Packs extension/ into the ZIP for the Chrome Web Store:
//   npm run build
//   npm run build -- --api https://staging.webresourceledger.com
// The same files give the same ZIP, byte for byte, on every machine.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { zipSync, strFromU8, strToU8 } from 'fflate';
import { API } from '../extension/lib/config.js';

const root = join(import.meta.dirname, '..');
const source = join(root, 'extension');

export function extensionFiles() {
  return readdirSync(source, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => relative(source, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
}

// { name: bytes }, with another WRL server's address if asked for.
export function buildFiles({ api = API } = {}) {
  const files = Object.fromEntries(extensionFiles().map((name) => [name, new Uint8Array(readFileSync(join(source, name)))]));
  if (api === API) return files;
  for (const name of Object.keys(files)) {
    if (/\.(js|json|html)$/.test(name)) files[name] = strToU8(strFromU8(files[name]).replaceAll(API, api));
  }
  const manifest = JSON.parse(strFromU8(files['manifest.json']));
  manifest.name = `Web Resource Ledger (${new URL(api).host})`;
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  return files;
}

export function zipExtension(options) {
  // A ZIP stores local time, so the date is made in local time too.
  return zipSync(buildFiles(options), { level: 9, mtime: new Date(2026, 0, 1) });
}

if (process.argv[1] === import.meta.filename) {
  const { api } = parseArgs({ options: { api: { type: 'string' } } }).values;
  const { version } = JSON.parse(readFileSync(join(source, 'manifest.json'), 'utf8'));
  const name = `wrl-chrome-extension-${version}${api ? `-${new URL(api).host}` : ''}.zip`;
  const zip = zipExtension({ api });
  mkdirSync(join(root, 'dist'), { recursive: true });
  writeFileSync(join(root, 'dist', name), zip);
  console.log(`packages/extension/dist/${name} (${Math.ceil(zip.length / 1024)} KB)`);
}
