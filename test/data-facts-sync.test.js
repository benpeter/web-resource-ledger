// tva
// What the papers say about the customer's data (phase 0357). A buyer found the
// whitepaper, the DPA and the subprocessor list saying three things about where
// data is stored, and two about who is the controller. Reads the sources as
// text, like docs-links-sync.test.js.
import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, it, expect } from 'vitest';

const root = join(import.meta.dirname, '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const plain = (path) => read(path).replace(/&rsquo;/g, "'").replace(/<\/?(strong|em)>|\*\*/g, '').replace(/\s+/g, ' ');

const WHITEPAPER = 'site/content/security/whitepaper.md';
const DPA = 'site/content/security/dpa.md';
const SUBPROCESSORS = 'site/content/security/subprocessors.md';
const RETENTION = 'site/content/security/data-retention.md';
const PRIVACY = 'landing/public/privacy.html';

describe('where the data is', () => {
  const PLACE = "WRL's database and the captured files are stored in Cloudflare's region Eastern Europe (checked on 2026-12-25), but Cloudflare gives no guarantee for this location.";

  it.each([WHITEPAPER, DPA, SUBPROCESSORS, PRIVACY])('%s has the one sentence', (path) => {
    expect(plain(path)).toContain(PLACE);
  });

  it('none of the older ones is left', () => {
    const all = [WHITEPAPER, DPA, SUBPROCESSORS, PRIVACY].map(plain).join(' ');
    expect(all).not.toMatch(/primarily EU where configured|distributes D1|Global \(/);
  });
});

describe('who is responsible for which data', () => {
  it.each([WHITEPAPER, PRIVACY])('%s names both roles', (path) => {
    expect(plain(path)).toMatch(/controller for (your|the) account data/);
    expect(plain(path)).toMatch(/personal data in captured pages, cases and file records[^.]* controller/);
  });

  it('the terms say what WRL stores about a person who signs in', () => {
    expect(plain('TERMS.md')).not.toContain('identity beyond the API key');
    expect(plain('TERMS.md')).toContain('your GitHub user ID and username, or your email address');
  });
});

describe('the public link of a capture', () => {
  it('is in the privacy policy, for a capture and for a case', () => {
    expect(plain(PRIVACY)).toContain('Anyone who has the link to a capture can open it without an account');
    expect(plain(PRIVACY)).toContain('Each capture in the case also has a public link of its own, which keeps working');
  });

  it('is next to "Turn off link"', () => {
    expect(read('src/ui/ui-cases.js')).toContain('Each capture in the case has a public link of its own. It keeps working when you turn this link off.');
  });
});

describe('the retention page', () => {
  it('has a way to export that works', () => {
    const text = plain(RETENTION);
    expect(text).not.toContain('artifact URLs are in the response');
    expect(text).not.toMatch(/prepaid/i);
    expect(text).toContain('/artifacts/wacz');
    expect(text).toContain('limit=100&offset=0');
    expect(text).toContain('Download bundles');
  });
});

it('the footer of the docs links the DPA and the subprocessors', () => {
  const footer = read('site/_includes/layouts/base.njk').split('<footer').at(-1);
  expect(footer).toContain('href="/security/dpa/"');
  expect(footer).toContain('href="/security/subprocessors/"');
});

it('every row of a table in the privacy policy has a cell for each column', () => {
  for (const [table] of read(PRIVACY).matchAll(/<table>[\s\S]*?<\/table>/g)) {
    const columns = table.match(/<th>/g).length;
    const rows = [...table.matchAll(/<tr>[\s\S]*?<\/tr>/g)].slice(1);
    for (const [row] of rows) expect(row.match(/<td>/g), row).toHaveLength(columns);
  }
});
