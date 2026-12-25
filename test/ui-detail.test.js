// tva
/**
 * What the capture page of the dashboard says about a screenshot (phase 0329). The
 * view code is a string served to the browser, so the helper is pulled out of it the
 * same way test/ui-schedules.test.js does.
 */

import { describe, it, expect } from 'vitest';
import { DETAIL_VIEW_JS } from '../src/ui/ui-detail.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

describe('the further screenshots of a long page in the capture view', () => {
  const detail_moreScreenshots = evalFromSource(DETAIL_VIEW_JS, 'detail_moreScreenshots');

  it('names the part of the page each one shows', () => {
    expect(detail_moreScreenshots('cap_1', { moreScreenshots: [{ from: 8000, to: 16000 }, { from: 16000, to: 18060 }] })).toEqual([
      { src: '/v1/captures/cap_1/artifacts/screenshot-2', label: '8,000 to 16,000 px' },
      { src: '/v1/captures/cap_1/artifacts/screenshot-3', label: '16,000 to 18,060 px' },
    ]);
  });

  it('begin with the one without a popup (phase 0331)', () => {
    const render = { popup: { pressed: 'Escape', closed: true, screenshotHeight: 8000 }, moreScreenshots: [{ from: 8000, to: 9000 }] };
    expect(detail_moreScreenshots('cap_1', render)).toEqual([
      { src: '/v1/captures/cap_1/artifacts/screenshot-uncovered', label: 'after WRL pressed Escape' },
      { src: '/v1/captures/cap_1/artifacts/screenshot-2', label: '8,000 to 9,000 px' },
    ]);
    expect(detail_moreScreenshots('cap_1', { popup: { pressed: 'Escape', closed: false } })).toEqual([]);
  });

  it('are none on a page that one screenshot shows', () => {
    for (const render of [undefined, null, {}]) expect(detail_moreScreenshots('cap_1', render)).toEqual([]);
  });
});
