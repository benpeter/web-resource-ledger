// tva
/**
 * Download pages (CSV) on the site page: one row per page of the tree, in URL
 * order, with its state, counts, dates and the latest capture's verification
 * link, for an audit of the whole site. Sites PR 64 adds the latest capture's
 * HTTP status, so error answers show in the file. Pages a check left out (not captured)
 * have empty capture fields.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const pagesCsv = evalFromSource(SITES_JS, 'sites_pagesCsv');
const cap = (n) => 'cap_' + String(n).padStart(32, '0');

describe('sites_pagesCsv', () => {
  it('lists every page in URL order with its latest capture', () => {
    const csv = pagesCsv([
      {
        url: 'https://example.com/terms', path: '/terms', state: 'on_record', captures: 3, versions: 2,
        firstCaptureAt: '2026-10-01T06:00:00.000Z', lastCaptureAt: '2026-11-01T06:00:00.000Z', lastChangeAt: '2026-10-15T06:00:00.000Z',
        last: { id: cap(3), title: '-Terms', status: 'complete', httpStatus: 200, verifyUrl: `https://api.webresourceledger.com/v1/verify/${cap(3)}` },
      },
      { url: 'https://example.com/a,b', path: '/a,b', state: 'not_captured', captures: 0, versions: 0 },
      {
        url: 'https://example.com/', path: '/', state: 'failed', captures: 1, versions: 0,
        firstCaptureAt: '2026-10-01T06:00:00.000Z', lastCaptureAt: '2026-10-01T06:00:00.000Z', lastChangeAt: null,
        last: { id: cap(1), status: 'failed', verifyUrl: `https://api.webresourceledger.com/v1/verify/${cap(1)}` },
      },
    ]);
    expect(csv.split('\n')).toEqual([
      'url,path,state,captures,versions,first_capture_at,last_capture_at,last_change_at,latest_capture_id,latest_status,latest_http_status,verify_url,latest_title',
      `https://example.com/,/,failed,1,0,2026-10-01T06:00:00.000Z,2026-10-01T06:00:00.000Z,,${cap(1)},failed,,https://api.webresourceledger.com/v1/verify/${cap(1)},`,
      '"https://example.com/a,b","/a,b",not_captured,0,0,,,,,,,,',
      `https://example.com/terms,/terms,on_record,3,2,2026-10-01T06:00:00.000Z,2026-11-01T06:00:00.000Z,2026-10-15T06:00:00.000Z,${cap(3)},complete,200,https://api.webresourceledger.com/v1/verify/${cap(3)},'-Terms`,
    ]);
  });
});
