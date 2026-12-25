// tva
/*
 * crawl-public.js -- what everybody with the link can read of a crawl (phase
 * 0294): its signed list, and the page that checks the list. Like a capture, a
 * crawl is found by its random ID only. Neither shows the name of the crawl or
 * whose it is.
 *
 * The page has no script. Addresses and errors come from someone else's website,
 * so they are escaped, and an address links to the capture, not to the website.
 *
 * Tests: test/crawl-manifest.test.js
 */

import { buildCacheKey, getCache, wantsHtml } from './cache.js';
import { checkCommand, listFileName, listKey, verifyCrawlList } from './crawl-manifest.js';
import { PAGE_REASON_TEXT } from './crawl-reasons.js';
import { apiOrigin, getPublicCrawlRow, listLinks } from './crawl-store.js';
import { DESIGN_SYSTEM_CSS } from './design-system.js';
import { FAVICON_SVG } from './favicon.js';
import { log } from './log.js';
import { jsonResponse, problemResponse } from './responses.js';
import { noRecordResponse } from './shared-case.js';
import { escapeHtml } from './verify-page.js';

const NO_STORE = { 'Cache-Control': 'no-store' };
// Short: a capture can be deleted or closed later, and the check says so
const CACHE_CONTROL = 'public, max-age=300';
const ROWS = 1000;
const CARD_IMAGE = 'https://webresourceledger.com/assets/og-image.png';

/** @returns {Promise<{ row: object } | { response: Response }>}  response: why there is no signed list */
async function signedCrawl(env, id) {
  const row = await getPublicCrawlRow(env.DB, id);
  if (!row) return { response: problemResponse(404, 'Crawl not found', NO_STORE) };
  if (row.manifest_state === 'done') return { row };
  // Runs of a schedule with a list of pages have none, and it can't be made without a signing key
  if (row.manifest_state !== 'due') return { response: problemResponse(404, 'This crawl has no signed list', NO_STORE) };
  if (!row.finished_at) return { response: problemResponse(409, 'The signed list is made when the crawl ends. This crawl is still running.', NO_STORE) };
  return { response: problemResponse(409, 'The signed list of this crawl is being made. Try again in a minute.', { ...NO_STORE, 'Retry-After': '60' }) };
}

/** GET /v1/crawls/{id}/manifest */
export async function crawlListResponse(env, id) {
  const { row, response } = await signedCrawl(env, id);
  if (response) return response;
  const list = await env.BUCKET.get(listKey(id, row.manifest_hash));
  if (!list) return problemResponse(404, 'This crawl has no signed list', NO_STORE);
  return new Response(list.body, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': list.httpMetadata.contentDisposition,
      'Content-Length': String(list.size),
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Access-Control-Allow-Origin': '*',
    },
  });
}

/** GET /v1/verify/{crawlId}: the page for people, JSON for programs. */
export async function crawlVerifyResponse(request, env, ctx, id) {
  const start = Date.now();
  const html = wantsHtml(request);
  const { row, response } = await signedCrawl(env, id);
  if (response) return html && response.status === 404 ? noRecordResponse() : response;

  const cache = getCache(env);
  // With the hash: a list that was signed again is another page (phase 0355)
  const cacheKey = new Request(`${buildCacheKey(request).url}&_list=${row.manifest_hash}`);
  const cached = await cache?.match(cacheKey);
  if (cached) return new Response(cached.body, cached);

  const result = await verifyCrawlList(env, row);
  if (!result) {
    ctx.waitUntil(log(env, 5, 'security', { event: 'signing.key_unavailable', crawlId: id }) ?? Promise.resolve());
    return problemResponse(503, 'Verification service is not configured');
  }
  const { verified, checks, signing } = result;
  const failed = checks.filter((check) => check.status === 'fail').map((check) => check.name);
  ctx.waitUntil(log(env, verified ? 3 : 4, 'verify', {
    event: 'verify.crawl', crawlId: id, verified, failed, contentType: html ? 'html' : 'json', durationMs: Date.now() - start,
  }) ?? Promise.resolve());

  const headers = { 'Cache-Control': verified ? CACHE_CONTROL : 'no-store', Vary: 'Accept' };
  const { reasons, found, captured, failed: failures, leftOut } = JSON.parse(row.counts);
  const answer = html
    ? new Response(crawlPage(row, reasons, result, apiOrigin(env)), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': CSP, ...headers },
    })
    : jsonResponse({
      verified,
      crawl: {
        id,
        startUrls: row.start_urls ? JSON.parse(row.start_urls) : null,
        scope: row.scope,
        status: row.status,
        endReason: row.end_reason,
        counts: { found, captured, failed: failures, leftOut },
        startedAt: row.created_at,
        finishedAt: row.finished_at,
        manifestUrl: listLinks(env, id, true).manifestUrl,
      },
      signing,
      checks,
    }, 200, { ...headers, 'Access-Control-Allow-Origin': '*' });
  if (cache && verified) ctx.waitUntil(cache.put(cacheKey, answer.clone()));
  return answer;
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

const CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const STYLE = `
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: var(--font-sans); font-size: var(--text-base); line-height: var(--leading-normal); color: var(--color-text); background: var(--color-bg); padding: var(--space-6) var(--space-4); }
.page-wrap { max-width: 720px; margin: 0 auto; }
header { margin-bottom: var(--space-6); font-size: var(--text-md); font-weight: var(--weight-medium); color: var(--color-primary); }
main { background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-lg); overflow: hidden; }
.status { margin: 0; padding: var(--space-4) var(--space-6); font-size: var(--text-lg); font-weight: var(--weight-bold); }
.status--pass { background: var(--color-success-bg); color: var(--color-success-text); }
.status--fail { background: var(--color-error-bg); color: var(--color-error-text); }
section { padding: var(--space-5) var(--space-6); border-top: 1px solid var(--color-border-subtle); }
h1 { font-size: var(--text-2xl); line-height: var(--leading-tight); overflow-wrap: anywhere; margin-bottom: var(--space-1); }
h2 { font-size: var(--text-md); margin-bottom: var(--space-2); }
p { margin-bottom: var(--space-2); overflow-wrap: anywhere; }
a { color: var(--color-accent-hover); }
a:focus-visible, summary:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 2px; border-radius: var(--radius-sm); }
.checks, .pages { list-style: none; }
.checks li { display: grid; grid-template-columns: 4.5rem 1fr; gap: var(--space-3); align-items: start; padding: var(--space-2) 0; }
.checks strong { display: block; }
.checks .badge { justify-self: start; }
.badge--partial { background: var(--color-warning-bg); color: var(--color-warning-text); border-color: var(--color-warning); }
.pages li { padding: var(--space-2) 0; border-top: 1px solid var(--color-border-subtle); overflow-wrap: anywhere; }
.pages span { display: block; color: var(--color-text-muted); font-size: var(--text-sm); }
summary { cursor: pointer; font-size: var(--text-md); font-weight: var(--weight-bold); padding: var(--space-1) 0; }
code { display: block; font-family: var(--font-mono); font-size: var(--text-sm); background: var(--color-surface-muted); border: 1px solid var(--color-border); border-radius: var(--radius-md); padding: var(--space-3); overflow-wrap: anywhere; }
footer { margin-top: var(--space-6); text-align: center; font-size: var(--text-sm); color: var(--color-text-muted); }
footer a { color: var(--color-text); }
@media (max-width: 640px) { body { padding: var(--space-4) var(--space-3); } .status, section { padding-left: var(--space-4); padding-right: var(--space-4); } }
`;

const number = (n) => n.toLocaleString('en-US');
const pages = (n) => `${number(n)} ${n === 1 ? 'page' : 'pages'}`;

/** ['28 Dec 2026', '09:14'] */
function dayAndTime(iso) {
  const [, day, month, year, time] = new Date(iso).toUTCString().split(' ');
  return [`${Number(day)} ${month} ${year}`, time.slice(0, 5)];
}

const utc = (iso) => `${dayAndTime(iso).join(', ')} UTC`;

const CHECK_LABELS = {
  list: 'List unchanged',
  signature: 'Signature',
  timestamp: 'Timestamp',
  qualifiedTimestamp: 'Qualified timestamp (eIDAS)',
  captures: 'Captures match the list',
};
const STATUS = {
  pass: ['Pass', 'badge--pass'],
  fail: ['Fail', 'badge--fail'],
  partial: ['Partly', 'badge--partial'],
  skip: ['None', 'badge--skip'],
};

function checkRows({ checks, signing }) {
  const stamp = (kind, data) => `${kind}, ${hostname(data.tsa)}, ${utc(data.genTime)}`;
  const text = {
    list: () => 'The list matches the SHA-256 hash that is signed.',
    signature: () => 'Signed by Web Resource Ledger.',
    timestamp: () => stamp('RFC 3161', signing.timestamp),
    qualifiedTimestamp: () => stamp('Qualified electronic timestamp', signing.qualifiedTimestamp),
  };
  // Two hashes, of the file and of the package around it, are one thing for a reader
  const [files, bundle, ...others] = checks;
  const list = { ...([files, bundle].find((check) => check.status !== 'pass') ?? bundle), name: 'list' };
  return [list, ...others].map(({ name, status, detail }) => {
    const [label, badge] = STATUS[status];
    return `<li><span class="badge ${badge}">${label}</span><div><strong>${CHECK_LABELS[name]}</strong>${escapeHtml(detail ?? text[name]())}</div></li>`;
  }).join('\n');
}

function hostname(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

/** How WRL chose the pages, in sentences. */
function choice({ crawl, counts }, reasons) {
  const lines = [];
  if (crawl.scope === 'list') {
    lines.push(`The account gave a list of ${pages(counts.found)}. No links were followed.`);
  } else {
    const others = crawl.startUrls.length - 1;
    const start = `Started at ${crawl.startUrls[0]}${others > 0 ? ` and ${number(others)} more ${others === 1 ? 'address' : 'addresses'}` : ''}`;
    const links = `followed links on the same ${others > 0 ? 'hosts' : 'host'}${crawl.scope === 'subdomains' ? ` and ${others > 0 ? 'their' : 'its'} subdomains` : ''}`;
    const only = [
      ...(crawl.pathPrefix ? [`only below ${crawl.pathPrefix}`] : []),
      ...(crawl.maxDepth !== null ? [`at most ${number(crawl.maxDepth)} ${crawl.maxDepth === 1 ? 'link' : 'links'} from the start`] : []),
    ].join(' and ');
    lines.push(`${crawl.sitemap ? `${start}, ${links} and read the sitemap` : `${start} and ${links}`}${only ? `, ${only}` : ''}.`);
    lines.push(`Limit: ${pages(crawl.maxPages)}. ${crawl.robots === 'ignore'
      ? 'robots.txt was not followed: the account has proved that the site is its own.'
      : 'robots.txt was followed.'}`);
    for (const host of crawl.hosts) {
      if (host.robots.startAllowed === false) lines.push(`robots.txt of ${host.host} did not let WRL follow links there. Only the pages the account named were captured.`);
      if (host.sitemapError) lines.push(`WRL could not read a sitemap of ${host.host}.`);
      if (host.refused) lines.push(`${host.host} refused 5 pages in a row, so WRL left its other pages out.`);
    }
  }
  const left = reasons[crawl.endReason] ?? 0;
  const missing = `${pages(left)} ${left === 1 ? 'was' : 'were'} not captured.`;
  const ended = {
    page_limit: `The crawl reached its limit of ${pages(crawl.maxPages)}. WRL found ${number(left)} more.`,
    cancelled: `The crawl was cancelled. ${missing}`,
    site_refused: `The crawl stopped because the site refused WRL. ${missing}`,
    quota: `The crawl ended after waiting 7 days for new captures. ${missing}`,
    time_limit: `The crawl ended after 7 days. ${missing}`,
    account: `The crawl ended because the account could not capture. ${missing}`,
  }[crawl.endReason];
  if (ended) lines.push(ended);
  if (crawl.notListed > 0) lines.push(`${number(crawl.notListed)} more ${crawl.notListed === 1 ? 'address was found and is' : 'addresses were found and are'} not in the list.`);
  if (crawl.scope !== 'list') lines.push(`The list shows the pages WRL found by following links${crawl.sitemap ? ' and reading the sitemap' : ''}. The site may have more.`);
  return lines;
}

function rows(entries, row) {
  const more = entries.length > ROWS ? `<p>The first ${number(ROWS)} of ${number(entries.length)} pages are shown. The signed list has all of them.</p>\n` : '';
  return `${more}<ul class="pages">\n${entries.slice(0, ROWS).map((entry) => `<li>${row(entry)}</li>`).join('\n')}\n</ul>`;
}

function listHtml({ captures, failed, leftOut, deleted = [] }) {
  const captured = ({ url, finalUrl, captureId, capturedAt, httpStatus }) => `<a href="/v1/verify/${escapeHtml(captureId)}">${escapeHtml(url)}</a><span>${[
    ...(capturedAt ? [utc(capturedAt)] : []),
    ...(httpStatus ? [`HTTP ${Number(httpStatus)}`] : []),
    ...(finalUrl ? [`redirected to ${escapeHtml(finalUrl)}`] : []),
  ].join(' · ')}</span>`;
  const why = ({ url, reason, duplicateOf }) => (reason === 'duplicate' && duplicateOf
    ? `Same page as ${duplicateOf}`
    : PAGE_REASON_TEXT[reason]);
  const removed = ({ captureId, capturedAt, deletedAt }) => `<a href="/v1/verify/${escapeHtml(captureId)}">${escapeHtml(captureId)}</a><span>${
    capturedAt ? `Captured on ${utc(capturedAt)}. ` : ''}Its owner deleted it on ${utc(deletedAt)}.</span>`;
  const section = (title, entries, row) => (entries.length === 0 ? '' : `<section><details><summary>${title} (${number(entries.length)})</summary>
${rows(entries, row)}</details></section>`);
  return `${captures.length > 0 ? `<section><h2>Pages (${number(captures.length)})</h2>
<p>Each address opens the verification page of its capture.</p>
${rows(captures, captured)}</section>` : ''}
${section('Failed', failed, (entry) => `${escapeHtml(entry.url)}<span>${escapeHtml(PAGE_REASON_TEXT[entry.error] ?? entry.error ?? '')}</span>`)}
${section('Left out', leftOut, (entry) => `${escapeHtml(entry.url)}<span>${escapeHtml(why(entry))}</span>`)}
${section('Deleted', deleted, removed)}`;
}

function crawlPage(row, reasons, result, origin) {
  const { verified, record, site } = result;
  const heading = site ? `Crawl of ${site}` : `Crawl ${row.id}`;
  const { captured } = JSON.parse(row.counts);
  const [day, from] = dayAndTime(row.created_at);
  const [lastDay, to] = dayAndTime(row.finished_at);
  const when = `${pages(captured)} captured on ${day}, ${from} to ${lastDay === day ? '' : `${lastDay}, `}${to} UTC`;
  const about = verified
    ? `${when}. Signed by Web Resource Ledger. Open the link to see the checks and the pages.`
    : 'Web Resource Ledger could not verify this list. Open the link to see which checks failed.';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(heading)} - Web Resource Ledger</title>
<meta name="description" content="${escapeHtml(about)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Web Resource Ledger">
<meta property="og:title" content="${escapeHtml(verified ? `Verified: ${heading}` : `${heading} did not pass verification`)}">
<meta property="og:description" content="${escapeHtml(about)}">
<meta property="og:image" content="${CARD_IMAGE}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${encodeURIComponent(FAVICON_SVG)}">
<style>
${DESIGN_SYSTEM_CSS}
${STYLE}
</style>
</head>
<body>
<div class="page-wrap">
<header>Web Resource Ledger</header>
<main>
<p class="status status--${verified ? 'pass' : 'fail'}">${verified ? 'Verified' : 'Not verified'}</p>
<section><h1>${escapeHtml(heading)}</h1>
<p>${when}</p></section>
<section><h2>Checks</h2>
<ul class="checks">
${checkRows(result)}
</ul></section>
${record ? `<section><h2>How the pages were chosen</h2>
${choice(record, reasons).map((line) => `<p>${escapeHtml(line)}</p>`).join('\n')}</section>
${listHtml(record)}
<section><h2>Check it yourself</h2>
<p><a href="/v1/crawls/${row.id}/manifest">Download the signed list (ZIP)</a></p>
<p>It has all pages with their hashes, WRL's signature and the timestamp. With Node.js, this checks it on your computer:</p>
<code>${escapeHtml(checkCommand(listFileName(site, row.finished_at), origin))}</code></section>` : '<section><p>The pages are not shown, because the stored list is not the one WRL signed.</p></section>'}
</main>
<footer>Web Resource Ledger · <a href="https://webresourceledger.com/terms">Terms</a> · <a href="https://webresourceledger.com/content-policy#abuse-reporting">Report Abuse</a></footer>
</div>
</body>
</html>`;
}
