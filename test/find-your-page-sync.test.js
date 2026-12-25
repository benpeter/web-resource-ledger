// tva
// People who are not developers find the page written for them: the landing page
// shows one real record and links the guides by what somebody wants to prove.
// Reads the sources as text, like page-meta-sync.test.js.
import { readFileSync, readdirSync, existsSync, statSync } from 'fs';
import { resolve, dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { describe, it, expect } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const landing = read('landing/public/index.html');
const block = landing.match(/<section id="what-to-prove"[\s\S]*?<\/section>/)?.[0] ?? '';

describe('landing page', () => {
  it('shows one real record, with address, time and a link to check it', () => {
    const figure = landing.match(/<figure class="hero__record"[\s\S]*?<\/figure>/)?.[0] ?? '';
    expect(figure).toContain('en.wikipedia.org/wiki/Link_rot');
    expect(figure).toContain('<time datetime="2026-10-23T07:57:00Z">');
    expect(figure).toContain('Verified');
    expect(figure).toContain('https://api.webresourceledger.com/v1/verify/cap_af88b2740dea4903b3eb98fdf68e1390');
  });

  it('has a small picture with its size and a text for those who cannot see it', () => {
    const img = landing.match(/<img [^>]*src="(\/assets\/[^"]+\.webp)"[^>]*>/);
    expect(img?.[0]).toMatch(/ width="\d+" height="\d+"/);
    expect(img?.[0]).toMatch(/ alt="[^"]{20,}"/);
    expect(statSync(join(root, 'landing/public', img[1])).size).toBeLessThan(60_000);
  });

  it('asks what you need to prove and links guides that exist', () => {
    expect(block).toContain('What do you need to prove?');
    const paths = [...block.matchAll(/href="https:\/\/docs\.webresourceledger\.com\/([^"#]+?)\/"/g)].map((m) => m[1]);
    expect(paths).toEqual([
      'use-cases/online-shop',
      'use-cases/marketplace-evidence',
      'use-cases/preserve-a-site',
      'cases',
      'use-cases/website-record',
    ]);
    for (const path of paths) expect(existsSync(join(root, `site/content/${path}.md`)), path).toBe(true);
  });
});

describe('docs', () => {
  it('list the page for private people and the seller guide first under Use Cases', () => {
    const urls = [...read('site/_data/site.js').matchAll(/url: "(\/use-cases\/[^"]+)"/g)].map((m) => m[1]);
    expect(urls.slice(0, 2)).toEqual(['/use-cases/online-shop/', '/use-cases/marketplace-evidence/']);
  });

  it('say what the police portal takes, with the source', () => {
    for (const page of ['online-shop', 'marketplace-evidence']) {
      const text = read(`site/content/use-cases/${page}.md`);
      expect(text, page).toContain('at most 5 MB');
      expect(text, page).toContain('https://www.polizei-praevention.de/themen-und-tipps/serviceangebot/ihr-weg-zur-strafanzeige');
    }
  });

  it('break a long address in inline code instead of making the page wider than a phone', () => {
    const rule = read('site/css/docs.css').match(/\n\.docs-prose code \{([^}]*)\}/)[1];
    expect(rule).toContain('overflow-wrap: anywhere');
  });
});

describe('what a record cannot show', () => {
  it('has a page, linked where people judge a record', () => {
    expect(existsSync(join(root, 'site/content/what-a-record-cant-show.md'))).toBe(true);
    for (const page of ['verification', 'legal-evidence', 'screenshots-in-court']) {
      expect(read(`site/content/${page}.md`), page).toContain('(/what-a-record-cant-show/)');
    }
    expect(read('site/_data/site.js')).toContain('url: "/what-a-record-cant-show/"');
  });
});

describe('accessibility', () => {
  const page = 'site/content/accessibility.md';

  it('has a page that the footers of the docs, the landing page and the dashboard link', () => {
    expect(existsSync(join(root, page))).toBe(true);
    const footers = ['site/_includes/layouts/base.njk', 'src/ui/ui-auth.js',
      ...readdirSync(join(root, 'landing/public')).filter((name) => name.endsWith('.html')).map((name) => `landing/public/${name}`)];
    for (const file of footers) {
      const footer = read(file).split('site-footer__links')[1];
      expect(footer, file).toContain('https://docs.webresourceledger.com/accessibility/');
    }
    expect(read('site/_data/site.js')).toContain('url: "/accessibility/"');
  });

  it('says how it was tested and whom to write to, and claims no conformity', () => {
    const text = read(page);
    expect(text).toMatch(/keyboard/);
    expect(text).toMatch(/axe-core/);
    expect(text).toMatch(/not (yet )?been tested with a (real )?screen reader/i);
    expect(text).toContain('mailto:hello@webresourceledger.com');
    expect(text).not.toMatch(/complian|conform|WCAG|ADA\b|BFSG|EN 301/i);
  });
});
