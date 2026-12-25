// tva
/**
 * record-verdict.test.js -- the sentence at the end of the output for a file
 * record. It has to say what was checked, and what a record does not show.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { recordVerdict } from '../lib/format.js';

const LIMITS = 'WRL did not receive the files and did not check where they come from.';

function verdict(statuses, supplied = [true]) {
  const names = ['artifactHashes', 'bundleHash', 'signature', 'timeVerification', 'timestampChain'];
  return recordVerdict(
    statuses.map((status, i) => ({ name: names[i], status })),
    { signedAt: '2026-12-24T13:51:54.353Z', files: supplied.map((s, i) => ({ path: `original/file-${i + 1}`, supplied: s })) },
  );
}

describe('recordVerdict', () => {
  it('all checks passed', () => {
    assert.strictEqual(verdict(['pass', 'pass', 'pass', 'pass', 'pass']),
      `All 5 checks passed. These files have not changed since WRL signed their hashes on 2026-12-24. ${LIMITS}`);
  });

  it('no file supplied', () => {
    assert.strictEqual(verdict(['skip', 'pass', 'pass', 'pass', 'pass'], [false, false]),
      `The signature and the timestamp are valid. The files were not checked. ${LIMITS}`);
  });

  it('some files supplied', () => {
    assert.strictEqual(verdict(['skip', 'pass', 'pass', 'pass', 'pass'], [true, false, true]),
      `The signature and the timestamp are valid. 2 of 3 files have not changed since WRL signed their hashes on 2026-12-24. The rest were not checked. ${LIMITS}`);
  });

  it('no timestamp', () => {
    assert.strictEqual(verdict(['pass', 'pass', 'pass', 'skip']),
      `All 3 checks passed. These files have not changed since WRL signed their hashes on 2026-12-24. The record has no independent timestamp, so the date rests on WRL's statement alone. ${LIMITS}`);
    assert.strictEqual(verdict(['skip', 'pass', 'pass', 'skip'], [false]),
      `The signature is valid. The files were not checked. The record has no independent timestamp, so the date rests on WRL's statement alone. ${LIMITS}`);
  });

  it('a failed check', () => {
    assert.strictEqual(verdict(['fail', 'pass', 'pass', 'pass', 'pass']),
      '1 of 5 checks failed. This record can\'t be verified. Failed: File integrity.');
  });
});
