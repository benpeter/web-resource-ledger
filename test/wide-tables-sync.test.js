// tva
// A table with four or five columns is wider than a phone. Without a box that
// scrolls, it made the whole page wider: the API reference by 364 px, the data
// processing agreement, the whitepaper and the privacy policy by about 50 px.
// The comparison and pricing tables have their own layout for a phone.
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { describe, it, expect } from 'vitest';
import { scrollTables } from '../site/tables.js';

const root = join(import.meta.dirname, '..');
const read = (...path) => readFileSync(join(root, ...path), 'utf8');
const landingDir = join(root, 'landing', 'public');

describe('wide tables', () => {
  it('puts a table of the docs into a box that scrolls', () => {
    expect(scrollTables('<p>a</p><table><tr><td>b</td></tr></table><p>c</p>'))
      .toBe('<p>a</p><div class="table-scroll"><table><tr><td>b</td></tr></table></div><p>c</p>');
    expect(scrollTables('<table class="table"></table>')).toBe('<div class="table-scroll"><table class="table"></table></div>');
  });

  it('leaves the comparison table alone', () => {
    const html = '<table class="comparison-table comparison-table--flipped"></table>';
    expect(scrollTables(html)).toBe(html);
  });

  it('has the box around every plain table of the landing pages', () => {
    for (const name of readdirSync(landingDir).filter((file) => file.endsWith('.html'))) {
      const html = read('landing', 'public', name);
      const plain = html.match(/<table>/g) ?? [];
      const boxed = html.match(/<div class="table-scroll">\s*<table>/g) ?? [];
      expect(boxed.length, name).toBe(plain.length);
    }
  });

  it('scrolls the box in both stylesheets', () => {
    for (const css of [read('site', 'css', 'docs.css'), read('landing', 'public', 'css', 'landing.css')]) {
      expect(css).toMatch(/\.table-scroll \{[^}]*overflow-x: auto;/);
    }
  });
});
