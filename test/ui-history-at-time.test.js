// tva
/**
 * Sites PR 41 (UX review P3): "What did this page say on" took a day only,
 * although the API's `at` also takes a time and the spec promised "a day or
 * a time". An optional time field (UTC) now narrows the question.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const atQuery = evalFromSource(SITES_JS, 'sites_atQuery');
const atWhen = evalFromSource(SITES_JS, 'sites_atWhen');

describe('history: a day or a time', () => {
  it('asks for the end of the day without a time', () => {
    expect(atQuery('2026-10-05', '')).toBe('2026-10-05');
    expect(atWhen('2026-10-05', '')).toEqual({ before: 'the end of Oct 5, 2026 (UTC)', by: 'the end of Oct 5, 2026 (UTC)' });
  });

  it('asks for that minute in UTC with a time', () => {
    expect(atQuery('2026-10-05', '12:30')).toBe('2026-10-05T12:30:00Z');
    expect(atWhen('2026-10-05', '12:30')).toEqual({ before: 'Oct 5, 2026, 12:30 UTC', by: 'Oct 5, 2026, 12:30 UTC' });
  });

  it('has an optional time field', () => {
    expect(SITES_JS).toContain("timeInput.type = 'time'");
    expect(SITES_JS).toContain('Time (UTC), optional');
  });
});
