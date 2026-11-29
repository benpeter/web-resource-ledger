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
    expect(DIFF_VIEW_JS).toContain('include=summary,html,screenshot,headers,text');
    expect(DIFF_VIEW_JS).toContain('function buildTextDiffSection(');
    expect(DIFF_VIEW_JS).toContain('Text Changes');
  });
});
