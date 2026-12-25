// tva
/**
 * Text diff in the dashboard's comparison (sites PR 12).
 */

import { describe, it, expect } from 'vitest';
import { DIFF_VIEW_JS } from '../src/ui/ui-diff.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const skipLabel = evalFromSource(DIFF_VIEW_JS, 'diff_skipLabel');

describe('text diff view', () => {
  it('labels a shortened unchanged stretch', () => {
    expect(skipLabel(1234)).toBe(' [\u2026 1,234 unchanged characters \u2026] ');
    expect(skipLabel(1)).toBe(' [\u2026 1 unchanged character \u2026] ');
  });

  it('asks for the text section and shows it', () => {
    expect(DIFF_VIEW_JS).toContain('include=summary,text,screenshot,headers');
    expect(DIFF_VIEW_JS).toContain('function buildTextDiffSection(');
    expect(DIFF_VIEW_JS).toContain('Text Changes');
  });
});

// Five comparisons in a minute use up the limit, and the HTML part then said it
// took too long (phase 0319)
describe('diff_htmlFailed', () => {
  const failed = evalFromSource(DIFF_VIEW_JS, 'diff_htmlFailed');

  it('says "took too long" only when it did', () => {
    expect(failed(new TypeError('fetch_timeout'))).toBe('The HTML comparison of these two captures took too long. The text comparison above is complete.');
    expect(failed(new Error('http_429'))).toBe('Could not load the HTML comparison (HTTP 429). Reload the page in a minute. The text comparison above is complete.');
    expect(failed(new TypeError('Failed to fetch'))).toBe('Could not load the HTML comparison. Reload the page in a minute. The text comparison above is complete.');
  });
});
