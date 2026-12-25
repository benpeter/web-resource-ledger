// tva
// The dashboard and the emails link to pages on three hosts. The terms dialog
// linked /terms and /content-policy, which exist on webresourceledger.com but
// not on the host the dashboard runs on, and answered 404 (phase 0327). Reads
// the sources as text, like docs-links-sync.test.js.
import { readFileSync, readdirSync, existsSync } from 'fs';
import { join } from 'path';
import { describe, it, expect } from 'vitest';

const root = join(import.meta.dirname, '..');
const read = (path) => readFileSync(join(root, path), 'utf8');

const SOURCES = readdirSync(join(root, 'src'), { recursive: true })
  .filter((path) => path.endsWith('.js') && !path.startsWith('vendor'))
  .map((path) => ({ path: `src/${path}`, text: read(`src/${path}`) }));

const matches = (pattern) => SOURCES.flatMap(({ path, text }) => [...text.matchAll(pattern)].map(([, target]) => ({ path, target })));

describe('links in the dashboard and the emails', () => {
  it('a link without a host is a path the Worker answers', () => {
    const links = matches(/(?:\.href = |href=)\\?['"](\/[a-z][^'"?#$]*)/g);
    expect(links.length).toBeGreaterThan(3);
    expect(links.filter(({ target }) => !/^\/(v1|auth|ui|favicon\.ico)(\/|$)/.test(target))).toEqual([]);
  });

  it('a link to webresourceledger.com is a page of the landing site', () => {
    const links = matches(/https:\/\/webresourceledger\.com\/([a-z][a-z-]*)(?=['"#?<])/g);
    expect(links.map(({ target }) => target)).toContain('terms');
    expect(links.filter(({ target }) => !existsSync(join(root, `landing/public/${target}.html`)))).toEqual([]);
  });

  it('a link to the docs is a docs page', () => {
    const links = matches(/['"]https:\/\/docs\.webresourceledger\.com\/([a-z][a-z/-]*?)\/?(?=['"#?])/g)
      .filter(({ path }) => path !== 'src/deprecations.js'); // an example in a comment
    expect(links.length).toBeGreaterThan(5);
    const exists = (page) => [`${page}.md`, `${page}/index.md`, `${page}.njk`].some((file) => existsSync(join(root, 'site/content', file)));
    expect(links.filter(({ target }) => !exists(target))).toEqual([]);
  });
});

// The page a person agrees to has to say what TERMS.md says
describe('the terms and the content policy on the landing site', () => {
  const plain = (text) => text.replace(/&mdash;/g, '--').replace(/&[lr]squo;/g, "'").replace(/&[lr]dquo;/g, '"').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
  const page = (name) => plain(read(`landing/public/${name}.html`).replace(/<[^>]+>/g, ' ')).replace(/ ([.,:;)])/g, '$1');
  const blocks = (path) => read(path).split(/\n\s*\n|\n(?=[-#])/)
    .map((block) => plain(block.trim().replace(/^[-#]+ /, '').replace(/\*\*|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')))
    .filter((block) => block && !block.startsWith('Content Moderation Policy'));

  // Every page linked the copy on GitHub, and the landing site had an older one
  it('nothing links another copy', () => {
    expect(matches(/(github\.com\/[^'" ]*(?:TERMS|CONTENT-POLICY)\.md)/g)).toEqual([]);
    expect(read('openapi.yaml')).not.toMatch(/github\.com\S*(TERMS|CONTENT-POLICY)\.md/);
  });

  it('accepting the terms records the date they have', () => {
    const [, effective] = read('TERMS.md').match(/Effective: (\d{4}-\d\d-\d\d)/);
    expect(read('src/ui/ui-tos.js')).toContain(`tosVersion: '${effective}'`);
  });

  it.each([['TERMS.md', 'terms'], ['CONTENT-POLICY.md', 'content-policy']])('%s is on the page word for word', (path, name) => {
    const text = page(name);
    expect(blocks(path).length).toBeGreaterThan(20);
    expect(blocks(path).filter((block) => !text.includes(block))).toEqual([]);
  });
});
