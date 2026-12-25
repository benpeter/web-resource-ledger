// tva
/*
 * crawl-manifest.js -- the signed list of a crawl (phase 0294).
 *
 * Each capture proves what one page showed. The list ties them together: how the
 * pages were chosen, each capture with the hash of its bundle, and what failed or
 * was left out. It is a ZIP like a capture bundle: crawl.json for programs, a
 * README, and datapackage.json with WRL's signature and timestamp, so the same
 * code checks it. crawl.json never has the name of the crawl: anyone with the
 * link can read the list, and the name is a note of the account.
 *
 * The tick signs the list after the crawl has ended. Only then the email and the
 * webhook event go out, so the links in them work.
 *
 * When the owner deletes a capture of the crawl (phase 0355), the list is made
 * again: with the ID and the hashes of the capture, without the address of its page.
 *
 * Tests: test/crawl-manifest.test.js
 */

import { zipSync, unzipSync } from 'fflate';
import { archiveSigningKey, getEidasQualified } from './db.js';
import { getSigningKeys } from './signing.js';
import { signDatapackage } from './sign-datapackage.js';
import { offlineCheckText } from './offline-check.js';
import { softwareId } from './build-info.js';
import { sha256 } from './warc.js';
import { publicKeyFor, verifyWacz } from './verify.js';
import { caseFilePart } from './case-report.js';
import { apiOrigin, crawledHosts, listLinks, readCrawlPages, startUrlsOf } from './crawl-store.js';
import { siteOf } from './host.js';
import { sendFinishedEmail } from './crawl-emails.js';
import { dispatchCrawlWebhooks } from './webhook-dispatch.js';
import { log } from './log.js';

const enc = new TextEncoder();
const dec = new TextDecoder();

// So long a list waits for the timestamp service. Then it is signed without a timestamp.
const TIMESTAMP_WAIT_MS = 10 * 60 * 1000;
// The email about a crawl that ended before there were lists went out back then
const TELL_MS = 2 * 60 * 60 * 1000;
// A tick that dies while it makes a list leaves nothing but this count
const MAX_TRIES = 15;
// A list that is made again has a timestamp to lose, so it waits this many ticks for one
const TIMESTAMP_TRIES = 10;
const PAGES_PER_READ = 2000;
// Characters of addresses in the list. 10,000 captures and 10,000 other pages of an
// ordinary site have about 5 million. Beyond it, pages that were left out are only counted.
const MAX_ADDRESS_CHARS = 16_000_000;

/**
 * The crawl whose list is made next: the one tried least often, then the one that ended
 * first. The run of a schedule is compared before (crawl-compare.js), for the webhook.
 */
export const NEXT_LIST = `SELECT id FROM crawls INDEXED BY idx_crawls_list
  WHERE manifest_state = 'due' AND finished_at IS NOT NULL AND (schedule_id IS NULL OR compared IS NOT NULL)
  ORDER BY list_tries, finished_at LIMIT 1`;

export const listKey = (crawlId, hash) => `crawls/${crawlId}/${hash}.zip`;

export function listFileName(site, finishedAt) {
  return `wrl-crawl-${caseFilePart(site)}-${finishedAt.replace(/\.\d+/, '').replace(/[-:]/g, '')}.zip`;
}

export const checkCommand = (fileName, origin) => `npx @w-r-l/verify ${fileName} --origin ${origin}`;

const TITLE = 'WRL crawl of ';

/**
 * Makes and stores one list, and tells the account that the crawl is done. One a
 * tick, because a long list takes a part of the CPU time a tick has.
 *
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @param {Date} now
 */
export async function signCrawlList(env, ctx, now) {
  const row = await env.DB.prepare(
    `UPDATE crawls SET list_tries = list_tries + 1 WHERE id = (${NEXT_LIST})
     RETURNING *, (SELECT COUNT(*) FROM deleted_captures WHERE crawl_id = crawls.id) AS deleted_before`,
  ).first();
  if (!row) return;

  const age = now.getTime() - Date.parse(row.finished_at);
  const isAgain = row.manifest_hash !== null;
  const waited = isAgain ? row.list_tries > TIMESTAMP_TRIES : age >= TIMESTAMP_WAIT_MS;
  const say = (severity, data) => ctx.waitUntil(log(env, severity, 'crawl', { crawlId: row.id, tenantId: row.tenant_id, ...data }) ?? Promise.resolve());
  let hash = null;
  try {
    if (row.list_tries > MAX_TRIES) throw new Error('Too many tries');
    const signingKeys = await getSigningKeys(env);
    if (signingKeys) hash = await storeList(env, row, { requireTimestamp: !waited, say, keyId: signingKeys.keyId });
    else say(5, { event: 'crawl.list_error', errorMessage: 'Signing key not configured' });
  } catch (err) {
    const again = !waited && row.list_tries <= MAX_TRIES;
    say(again ? 4 : 5, { event: 'crawl.list_error', tries: row.list_tries, again, errorMessage: String(err?.message ?? '').slice(0, 128) });
    if (again) return;
  }

  // Of two ticks that overlap, one gets the row and tells the account. None does when a
  // capture was deleted since the row was read, which this list can still have: the next
  // tick makes another.
  const { meta } = await env.DB.prepare(
    `UPDATE crawls SET manifest_state = ?1, manifest_hash = ?2 WHERE id = ?3 AND manifest_state = 'due'
       AND (?2 IS NULL OR (SELECT COUNT(*) FROM deleted_captures WHERE crawl_id = ?3) = ?4)`,
  ).bind(hash ? 'done' : 'failed', hash, row.id, row.deleted_before).run();
  if (meta.changes === 0 && hash) {
    const signed = await env.DB.prepare('SELECT manifest_hash FROM crawls WHERE id = ?').bind(row.id).first('manifest_hash');
    if (signed !== hash) await env.BUCKET.delete(listKey(row.id, hash));
  }
  if (meta.changes === 0 || isAgain || age > TELL_MS) return;
  await sendFinishedEmail(env, ctx, row);
  await dispatchCrawlWebhooks(env, row, { startUrls: await startUrlsOf(env.DB, row), ...listLinks(env, row.id, hash !== null) });
}

/** @returns {Promise<string>}  The hash that is signed */
async function storeList(env, row, { requireTimestamp, say, keyId }) {
  const started = Date.now();
  const startUrls = await startUrlsOf(env.DB, row);
  const record = await buildRecord(env, row);
  const site = siteOf(startUrls);
  const fileName = listFileName(site, row.finished_at);
  const files = {
    'crawl.json': enc.encode(JSON.stringify(record, null, 1)),
    'README.txt': enc.encode(readme(record, { site, fileName, origin: apiOrigin(env), keyId })),
  };
  const qualifiedTimestamps = row.qualified_timestamp === null ? await getEidasQualified(env.DB, row.tenant_id) : row.qualified_timestamp === 1;
  // The time in the list is the end of the crawl, so a second try gives the same hash
  const signed = await signDatapackage({
    profile: 'data-package',
    title: TITLE + site,
    software: softwareId(),
    created: row.finished_at,
    wrlRecord: { kind: 'crawl' },
    resources: await Promise.all(Object.entries(files).map(async ([path, bytes]) => ({
      name: path, path, hash: await sha256(bytes), bytes: bytes.byteLength,
    }))),
  }, row.finished_at, env, { qualifiedTimestamps, requireTimestamp });
  if (!signed.digestText) throw signed.timestampError;
  // The published list of keys, where the verifier looks up who signed
  await archiveSigningKey(env.DB, signed.keyId, signed.publicKeyBase64);
  const zip = zipSync({ ...files, 'datapackage.json': enc.encode(signed.datapackageText), 'datapackage-digest.json': enc.encode(signed.digestText) });
  await env.BUCKET.put(listKey(row.id, signed.bundleHash), zip, {
    httpMetadata: { contentType: 'application/zip', contentDisposition: `attachment; filename="${fileName}"` },
    customMetadata: { keyId: signed.keyId },
  });
  const failed = [signed.timestampError, signed.qualifiedTimestampError].filter(Boolean).map((err) => err.message.slice(0, 128));
  say(failed.length > 0 ? 4 : 3, {
    event: 'crawl.list_signed',
    tries: row.list_tries,
    captures: record.captures.length,
    bytes: zip.byteLength,
    timestampStatus: signed.timestampStatus,
    qualifiedTimestampStatus: signed.qualifiedTimestampStatus,
    ...(failed.length > 0 ? { errorMessage: failed.join('; ') } : {}),
    durationMs: Date.now() - started,
  });
  return signed.bundleHash;
}

/** crawl.json. The pages are in the order WRL found them. */
async function buildRecord(env, row) {
  const origin = apiOrigin(env);
  const { found, captured, failed: failures, leftOut: left } = JSON.parse(row.counts);
  const raw = JSON.parse(row.hosts ?? '{}');
  const captures = [];
  const failed = [];
  const leftOut = [];
  let chars = 0;
  let after = 0;
  for (;;) {
    const pages = await readCrawlPages(env.DB, row.id, { after, limit: PAGES_PER_READ });
    for (const page of pages) {
      chars += page.url.length + (page.found_on?.length ?? 0) + (page.final_url?.length ?? 0) + (page.capture_url?.length ?? 0);
      const where = { url: page.url, foundBy: page.found_by, foundOn: page.found_on };
      if (page.state === 'captured') {
        captures.push({
          url: page.url,
          ...(page.final_url ? { finalUrl: page.final_url } : {}),
          captureId: page.capture_id,
          capturedAt: page.completed_at,
          httpStatus: page.http_status,
          bundleHash: page.bundle_hash,
          waczSha256: page.wacz_key?.match(/sha256:[a-f0-9]{64}/)?.[0] ?? null,
          verifyUrl: `${origin}/v1/verify/${page.capture_id}`,
          depth: page.depth,
          foundBy: page.found_by,
          foundOn: page.found_on,
        });
      } else if (page.state === 'failed') {
        failed.push({ ...where, captureId: page.capture_id, error: page.error ?? page.reason });
      } else if (chars <= MAX_ADDRESS_CHARS) {
        leftOut.push({ ...where, reason: page.reason, ...(page.reason === 'duplicate' ? { duplicateOf: page.capture_url } : {}) });
      }
    }
    if (pages.length < PAGES_PER_READ) break;
    after = pages.at(-1).n;
  }
  const { results: deleted } = await env.DB.prepare(
    `SELECT id AS captureId, completed_at AS capturedAt, bundle_hash AS bundleHash, wacz_sha256 AS waczSha256, deleted_at AS deletedAt
     FROM deleted_captures WHERE crawl_id = ? ORDER BY deleted_at, id`,
  ).bind(row.id).all();
  // The path the crawl was limited to can be most of a deleted page's address
  const showPath = deleted.length === 0 || row.path_prefix === null
    || [...captures, ...failed, ...leftOut].some(({ url }) => new URL(url).pathname.startsWith(row.path_prefix));
  return {
    recordType: 'wrl-crawl',
    recordVersion: 1,
    issuer: { name: 'Web Resource Ledger', origin },
    crawl: {
      id: row.id,
      startUrls: row.start_urls ? JSON.parse(row.start_urls) : null,
      scope: row.scope,
      pathPrefix: showPath ? row.path_prefix : '/[deleted]',
      maxDepth: row.max_depth,
      maxPages: row.max_pages,
      sitemap: row.use_sitemap === 1,
      robots: row.scope === 'list' ? null : row.ignore_robots === 1 ? 'ignore' : 'respect',
      status: row.status,
      endReason: row.end_reason,
      startedAt: row.created_at,
      finishedAt: row.finished_at,
      hosts: crawledHosts(row).map((host) => ({ ...host, robots: { ...host.robots, sha256: raw[host.host].robots.sha256 ?? null } })),
      linksOutsideScope: row.outside_links,
      notListed: row.not_listed + left - leftOut.length,
    },
    counts: { found, captured, failed: failures, leftOut: left },
    captures,
    failed,
    leftOut,
    ...(deleted.length > 0 ? { deleted } : {}),
  };
}

function readme({ crawl, counts, deleted }, { site, fileName, origin, keyId }) {
  return `Signed list of a crawl by Web Resource Ledger (WRL)

Website    ${site}
Finished   ${crawl.finishedAt}
Captured   ${counts.captured} pages
${deleted ? `Deleted    ${deleted.length} ${deleted.length === 1 ? 'capture' : 'captures'}, by ${deleted.length === 1 ? 'its' : 'their'} owner after the crawl\n` : ''}
crawl.json               The settings of the crawl, each capture with its hashes, and the
                         pages that failed or were left out.
datapackage.json         The files above with their SHA-256 hashes.
datapackage-digest.json  WRL's signature and timestamp of datapackage.json.

To check that nothing was changed, install Node.js and run:

  ${checkCommand(fileName, origin)}

The captures are separate files. To check one, run the same command with its
verifyUrl from crawl.json. The bundleHash of the capture has to be the one in
crawl.json. This page compares all of them:

  ${origin}/v1/verify/${crawl.id}

The list has the pages WRL found. The website may have more.

${offlineCheckText(fileName, origin, keyId)}`;
}

// ---------------------------------------------------------------------------
// The check
// ---------------------------------------------------------------------------

/**
 * Checks the stored list of a crawl: the file itself, its signature and
 * timestamps, that it is the one WRL signed for this crawl, and that each capture
 * still has the hash the list gives.
 *
 * @param {object} env
 * @param {object} row  A crawl whose manifest_state is 'done'
 * @returns {Promise<{ verified: boolean, checks: { name: string, status: 'pass'|'fail'|'skip'|'partial', detail?: string }[],
 *                     signing: object|null, record: object|null, site: string|null } | null>}
 *   record and site only when the list is as WRL signed it. null without a public key.
 */
export async function verifyCrawlList(env, row) {
  const stored = await env.BUCKET.get(listKey(row.id, row.manifest_hash));
  if (!stored) {
    const detail = 'The signed list is not in storage';
    return { verified: false, checks: ['artifactHashes', 'bundleHash', 'signature'].map((name) => ({ name, status: 'fail', detail })), signing: null, record: null, site: null };
  }
  const publicKeyBytes = await publicKeyFor(env, stored.customMetadata?.keyId);
  if (!publicKeyBytes) return null;

  const zip = new Uint8Array(await stored.arrayBuffer());
  const { checks, capture: signing = null } = await verifyWacz(zip, publicKeyBytes);
  const timestamp = checks.find((check) => check.name === 'timestamp' && check.status === 'skip');
  if (timestamp) timestamp.detail = 'No independent timestamp was obtained for this list.';
  for (const check of checks) if (check.detail) check.detail = check.detail.replace('WACZ bundle', 'The signed list');
  const bundle = checks.find((check) => check.name === 'bundleHash');
  if (bundle.status === 'pass' && signing.bundleHash !== row.manifest_hash) {
    Object.assign(bundle, { status: 'fail', detail: 'This is not the list WRL signed for this crawl' });
  }
  if (checks.some((check) => check.status === 'fail')) return { verified: false, checks, signing, record: null, site: null };

  const files = unzipSync(zip, { filter: ({ name }) => name === 'crawl.json' || name === 'datapackage.json' });
  const record = JSON.parse(dec.decode(files['crawl.json']));
  checks.push(await checkCaptures(env.DB, row.id, record.captures));
  return {
    verified: checks.every((check) => check.status !== 'fail'),
    checks,
    signing,
    record,
    site: JSON.parse(dec.decode(files['datapackage.json'])).title.slice(TITLE.length),
  };
}

async function checkCaptures(db, crawlId, listed) {
  const { results } = await db.prepare(
    "SELECT id, json_extract(wacz, '$.bundleHash') AS hash FROM captures WHERE crawl_id = ? AND status = 'complete' AND quarantined = 0",
  ).bind(crawlId).all();
  const now = new Map(results.map((capture) => [capture.id, capture.hash]));
  // A capture without a hash in the list was never signed, so there is nothing to compare
  const signed = listed.filter((capture) => capture.bundleHash);
  const missing = signed.filter((capture) => !now.has(capture.captureId)).length;
  const same = signed.filter((capture) => now.get(capture.captureId) === capture.bundleHash).length;
  const other = signed.length - missing - same;
  if (signed.length === 0) return { name: 'captures', status: 'skip', detail: 'The list has no signed captures' };
  const number = (n) => n.toLocaleString('en-US');
  const parts = [`${number(same)} of ${number(signed.length)} captures have the hash given in the list`];
  if (other > 0) parts.push(`${number(other)} ${other === 1 ? 'has another one' : 'have other ones'}`);
  if (missing > 0) parts.push(`${number(missing)} ${missing === 1 ? 'is' : 'are'} no longer available`);
  return {
    name: 'captures',
    status: other > 0 ? 'fail' : missing > 0 ? 'partial' : 'pass',
    detail: parts.length === 1 ? parts[0] : `${parts.join('. ')}.`,
  };
}
