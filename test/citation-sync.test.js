// tva
/**
 * The docs page "Cite a Web Page" shows the words that Cite gives (phase 0370).
 */
import { readFileSync } from 'fs';
import { describe, it, expect } from 'vitest';
import { citation } from '../src/citation.js';

const page = readFileSync(new URL('../site/content/cite-a-web-page.md', import.meta.url), 'utf8');

describe('the docs page on citing', () => {
  it('has the citation of its example as the verification page and the dashboard give it', () => {
    const id = 'cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6';
    expect(page).toContain(citation({
      id, title: 'Example Domain', url: 'https://example.com/', completedAt: '2026-12-25T13:51:07.000Z',
      fileHash: 'sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08', link: `https://api.webresourceledger.com/v1/verify/${id}`,
    }).text);
  });

  it('has a script whose citation says the same about the capture', () => {
    expect(page).toContain('UTC by Web Resource Ledger). ${link}`');
  });
});
