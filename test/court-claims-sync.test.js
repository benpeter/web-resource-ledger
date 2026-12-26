// tva
// Phase 0382: the website, the docs and the texts that machines read say what the two
// court forms are and what a capture shows. Each pattern is a sentence that was wrong.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const under = (dir) => readdirSync(join(root, dir), { recursive: true })
  .filter((file) => /\.(md|njk|html|txt)$/.test(file)).map((file) => join(dir, file));
const pages = [
  ...under('site/content'), ...under('landing/public'), ...under('docs/product-management'),
  'README.md', 'PRODUCT.md', 'openapi.yaml', 'server.json', 'src/mcp.js', 'src/ui/ui-detail.js', 'packages/verify/README.md', 'packages/verify/lib/format-legal.js',
].map((path) => ({ path, text: readFileSync(join(root, path), 'utf8').replace(/\s+/g, ' ') }));
const read = (path) => pages.find((page) => page.path === path).text;

const WRONG = {
  'one form for a Rule 902(13) certification: the default one is a declaration': /certification forms?\b(?! or testimony)|form for (a )?902\(13\)|902\(13\) certification (form|document|PDF)/i,
  'Article 41(3) of Regulation 910/2014, which was deleted: it is Article 24a(6)': /41\(3\)/,
  'a number of court cases that Page Vault does not name': /(10\+|more than ten) (documented )?(federal |court )/i,
  'a process that always gives the same result': /\bdeterministic (configuration|config|output)|((?<!verification )is|automated,) deterministic\b/i,
  'proof that a page is authentic': /proof[- ]of[- ]authenticity|(confirm|verify)( capture)? authenticity|prove this content existed/i,
  'a chain of custody without people': /no human (in|handling)/i,
  'a main frame that stays on its site': /cannot take its main frame/i,
  'a copy that is the original, or a check of the authority that the page does not make': /preserves the original|timestamp is authentic/i,
  'a paper that replaces a witness': /eliminat\w+ the need for live/i,
};

describe('claims about courts and evidence', () => {
  for (const [claim, pattern] of Object.entries(WRONG)) {
    it(`nowhere says: ${claim}`, () => {
      const found = pages.flatMap(({ path, text }) => {
        const match = pattern.exec(text);
        return match ? [`${path}: ${text.slice(Math.max(0, match.index - 60), match.index + 80)}`] : [];
      });
      expect(found).toEqual([]);
    });
  }

  it('names both forms where it explains them', () => {
    for (const path of ['site/content/legal-evidence.md', 'site/content/mcp.md', 'landing/public/index.html', 'landing/public/llms.txt', 'README.md']) {
      expect(read(path), path).toMatch(/declaration of the person who ordered the capture/i);
      expect(read(path), path).toMatch(/certification (by|of) a qualified person/i);
    }
  });

  it('no text says that a lawyer has read the forms', () => {
    for (const { path, text } of pages) expect(text, path).not.toMatch(/(lawyer|attorney)[- ](reviewed|approved|checked)|(reviewed|checked|approved) by (a|an|our) (\w+ )?(lawyer|attorney)/i);
  });

  it('the docs name the browser that a site sees', () => {
    expect(read('site/content/security/swgde-compliance.md')).toContain('Chrome on Windows');
  });
});
