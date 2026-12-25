// tva
// Descriptions in openapi.yaml are Markdown. A folded block (>) joins its lines,
// so "```bash" and the command after it became one line and a list became one
// sentence, for everybody who reads the file and on /api-reference/.
import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, it, expect } from 'vitest';
import { parse } from 'yaml';

const api = parse(readFileSync(join(import.meta.dirname, '..', 'openapi.yaml'), 'utf8'));

function descriptions(node, path = '') {
  if (!node || typeof node !== 'object') return [];
  return Object.entries(node).flatMap(([key, value]) =>
    key === 'description' && typeof value === 'string' ? [{ path, text: value }] : descriptions(value, `${path}/${key}`));
}

describe('Markdown in the API description', () => {
  it('has each code fence on a line of its own', () => {
    const joined = descriptions(api).filter(({ text }) => /\S[ \t]*```|```\w*[ \t]+\S/.test(text)).map(({ path }) => path);
    expect(joined).toEqual([]);
  });
});
