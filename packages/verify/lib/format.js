/**
 * format.js -- Human-readable and JSON output formatters for wrl-verify.
 *
 * Human output is designed for terminal consumption with ANSI color.
 * Color is suppressed when:
 *   - stdout is not a TTY
 *   - --no-color flag was passed
 *   - NO_COLOR env var is set
 *
 * JSON output is a single machine-readable object to stdout.
 * All human messages in JSON mode go to stderr.
 */ // tva

// ---------------------------------------------------------------------------
// ANSI color helpers
// ---------------------------------------------------------------------------

const ANSI_GREEN  = '\x1b[32m';
const ANSI_RED    = '\x1b[31m';
const ANSI_DIM    = '\x1b[2m';
const ANSI_BOLD   = '\x1b[1m';
const ANSI_RESET  = '\x1b[0m';

/**
 * Returns true when color output should be used.
 *
 * @param {{ noColor?: boolean }} opts
 * @returns {boolean}
 */
function shouldColor(opts = {}) {
  if (opts.noColor) return false;
  if (process.env.NO_COLOR !== undefined) return false;
  return process.stdout.isTTY === true;
}

function green(text, color)  { return color ? `${ANSI_GREEN}${text}${ANSI_RESET}` : text; }
function red(text, color)    { return color ? `${ANSI_RED}${text}${ANSI_RESET}` : text; }
function dim(text, color)    { return color ? `${ANSI_DIM}${text}${ANSI_RESET}` : text; }
function bold(text, color)   { return color ? `${ANSI_BOLD}${text}${ANSI_RESET}` : text; }

// ---------------------------------------------------------------------------
// Check label mapping
// ---------------------------------------------------------------------------

const CHECK_LABELS = {
  artifactHashes:       'File integrity',
  bundleHash:           'Bundle integrity',
  signature:            'Digital signature',
  timestamp:            'Timestamp imprint',
  qualifiedTimestamp:   'Qualified timestamp',
  timeVerification:     'Time verification',
  timestampChain:       'Timestamp chain',
  qualifiedTimestampChain: 'Qualified chain',
  timestampRequired:    'Timestamp required',
  signingKey:           'Signing key',
};

// Fixed display order
const CHECK_ORDER = [
  'artifactHashes',
  'bundleHash',
  'signature',
  'signingKey',
  'timeVerification',
  'timestampChain',
  'qualifiedTimestampChain',
];

/**
 * Returns the human-readable label for a check name.
 *
 * @param {string} name
 * @returns {string}
 */
export function checkLabel(name) {
  return CHECK_LABELS[name] ?? name;
}

export { CHECK_LABELS };

// ---------------------------------------------------------------------------
// Timestamp check merging
// ---------------------------------------------------------------------------

/**
 * Merges `timestamp` and `qualifiedTimestamp` checks into a single
 * `timeVerification` check. The merged entry replaces the first removed entry
 * in the array, preserving display order. Used only by the human formatter --
 * JSON output is not affected.
 *
 * Status priority: fail > pass > skip. A timestamp whose authority check failed
 * verifies no time, so it counts as failed here too.
 *
 * @param {Array<{ name: string, status: string, detail?: string }>} checks
 * @returns {Array<{ name: string, status: string, detail?: string }>}
 */
function mergeTimestampChecks(checks) {
  const ts  = checks.find(c => c.name === 'timestamp');
  const qts = checks.find(c => c.name === 'qualifiedTimestamp');

  if (!ts && !qts) return checks;
  const unsigned = checks.some(c => ['timestampChain', 'qualifiedTimestampChain'].includes(c.name) && c.status === 'fail');

  // Determine merged status: fail > pass > skip
  let mergedStatus = 'skip';
  let mergedDetail;
  if ((ts && ts.status === 'fail') || (qts && qts.status === 'fail')) {
    mergedStatus = 'fail';
    mergedDetail = (ts && ts.status === 'fail') ? ts.detail : qts.detail;
  } else if (unsigned) {
    mergedStatus = 'fail';
    mergedDetail = 'The authority did not confirm this time';
  } else if ((ts && ts.status === 'pass') || (qts && qts.status === 'pass')) {
    mergedStatus = 'pass';
  }

  // Determine detail text for the merged check
  if (mergedStatus !== 'fail') {
    if (qts && qts.status === 'pass') {
      mergedDetail = 'Qualified electronic timestamp (eIDAS Art. 41)';
    } else if (!qts && ts && ts.status === 'pass') {
      mergedDetail = 'Independent RFC 3161 timestamp';
    } else if (!qts && ts && ts.status === 'skip') {
      mergedDetail = 'No independent timestamp obtained';
    }
  }

  const merged = { name: 'timeVerification', status: mergedStatus };
  if (mergedDetail !== undefined) merged.detail = mergedDetail;

  // Replace at position of first removed entry
  const firstIdx = checks.findIndex(c => c.name === 'timestamp' || c.name === 'qualifiedTimestamp');
  const result = [];
  const removed = new Set(['timestamp', 'qualifiedTimestamp']);
  let inserted = false;
  for (let i = 0; i < checks.length; i++) {
    if (removed.has(checks[i].name)) {
      if (!inserted) {
        result.push(merged);
        inserted = true;
      }
    } else {
      result.push(checks[i]);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Files without a timestamp
// ---------------------------------------------------------------------------

const DATE_BY_WRL = "so the date rests on WRL's statement alone.";

/**
 * Whether no authority has a say about the date. Older captures are like that,
 * and later ones when the authority did not answer. WRL's signature does not
 * record that a timestamp existed, so a removed one looks the same.
 *
 * @param {Array<{ name: string, status: string }>} checks
 * @returns {boolean}
 */
export function hasNoTimestamp(checks) {
  return !checks.some(c => ['timestamp', 'qualifiedTimestamp', 'timeVerification'].includes(c.name) && c.status !== 'skip');
}

/**
 * What the checks say about a capture that passed them without a timestamp.
 *
 * @returns {string}
 */
export function undatedVerdict() {
  return `Nothing was changed since WRL signed this capture. It has no independent timestamp, ${DATE_BY_WRL}`;
}

/** Name of the authority from its certificate. tsa is what the file says, which nobody signed. */
export function authorityName(timestamp) {
  return timestamp.authority ?? timestamp.tsa;
}

// ---------------------------------------------------------------------------
// Browser location
// ---------------------------------------------------------------------------

/**
 * "LAX, US (Cloudflare data center)", or null when the archive records none.
 *
 * @param {{ colo: string, country: string }|null|undefined} location  result.capture.browserLocation
 * @returns {string|null}
 */
export function browserLocationText(location) {
  if (!location?.colo || !location?.country) return null;
  return `${location.colo}, ${location.country} (Cloudflare data center)`;
}

// ---------------------------------------------------------------------------
// Capture quality notes
// ---------------------------------------------------------------------------

/**
 * What a reader should know about the capture before relying on it, from the
 * capture service's signed record: a partial render, a screenshot that has a
 * blank part or shows only the top of the page, an error answer from the site.
 * Empty for a full capture of a page that answered normally.
 *
 * @param {object|null|undefined} quality  result.capture.quality
 * @returns {string[]}  sentences without a full stop
 */
export function captureQualityNotes(quality) {
  if (!quality) return [];
  const notes = [];
  const blank = quality.screenshotBlank
    ? `screenshot is blank ${quality.screenshotBlank.map(({ from, to }) => `from ${from} to ${to} px`).join(' and ')}, although the page has text there; the HTML has that text`
    : null;
  const onlyBlank = blank && !quality.screenshotFallback && !quality.timedOut && !quality.subresourceLimitReached && !quality.sizeLimitReached;
  if (quality.renderQuality === 'partial') {
    if (onlyBlank) {
      notes.push(`Partial capture: the ${blank}`);
    } else if (quality.screenshotFallback === 'earlier') {
      notes.push('Partial capture: the page stopped answering before the last screenshot, so the screenshot and the HTML are from the moment before the cookie banner was answered or the page changed');
    } else if (quality.screenshotFallback === 'window') {
      notes.push('Partial capture: the browser could not take a screenshot of the whole page, so it shows only the part that was in the window');
    } else if (quality.subresourceLimitReached && !quality.timedOut) {
      notes.push('Partial capture: the page made more requests than the capture service allows, so content that loads late may be missing');
    } else if (quality.sizeLimitReached && !quality.timedOut) {
      notes.push('Partial capture: the page loaded more data than the capture service allows, so content that loads late may be missing');
    } else {
      notes.push('Partial capture: the page had not finished loading, so content that loads late may be missing');
    }
  }
  if (blank && !onlyBlank) notes.push(`The ${blank}`);
  if (quality.requestsHeldBack > 0) {
    notes.push(`The capture service held back ${quality.requestsHeldBack} ${quality.requestsHeldBack === 1 ? 'request' : 'requests'} the page started while it took the screenshots, mostly ads; an ad slot that would only have filled then is empty in the screenshot`);
  }
  if (quality.screenshotClipped && quality.screenshotHeight && quality.pageHeight) {
    notes.push(`The screenshot shows the top ${quality.screenshotHeight} px of a ${quality.pageHeight} px page; the HTML has the whole page`);
  }
  if (quality.httpStatus >= 400) {
    notes.push(`The site answered with HTTP ${quality.httpStatus}; the capture shows that answer, which can be an error page or a block page`);
  }
  return notes;
}

// ---------------------------------------------------------------------------
// File records
// ---------------------------------------------------------------------------

const STATED = '(stated by the account holder)';

const TOOL_LABELS = {
  webpage:     'Web page',
  slack:       'Slack',
  teams:       'Microsoft Teams',
  google_chat: 'Google Chat',
  zoom:        'Zoom',
  discord:     'Discord',
  whatsapp:    'WhatsApp',
  telegram:    'Telegram',
  sms:         'SMS',
  email:       'Email',
  other:       'Other',
};

/**
 * "Slack (stated by the account holder)": the app a file record names. WRL
 * does not check it, so the text always says whose statement it is.
 *
 * @param {object} record  result.record
 * @returns {string}
 */
function recordAppText(record) {
  return `${TOOL_LABELS[record.tool] ?? record.tool ?? 'unknown'} ${STATED}`;
}

/**
 * What a file record says about its files, as label and text: the app, or for a
 * web page the account holder saved its address and when they saw it.
 *
 * @param {object} record  result.record
 * @returns {Array<[string, string]>}
 */
export function recordLines(record) {
  return [
    [record.tool === 'webpage' ? 'Kind' : 'App', recordAppText(record)],
    ...(record.pageUrl ? [['Page', `${record.pageUrl} ${STATED}`]] : []),
    ...(record.seenAt ? [['Seen', `${record.seenAt} ${STATED}`]] : []),
  ];
}

/**
 * What WRL signed about a file record, or null when the signature does not
 * cover it: then anyone can have written it.
 *
 * @param {object} result  verifyWacz result
 * @returns {string|null}
 */
export function signedStatement({ checks, record }) {
  const passed = (name) => checks.some(c => c.name === name && c.status === 'pass');
  return passed('bundleHash') && passed('signature') ? record.statement : null;
}

/**
 * The first words on a record that passed. Not "Verified": WRL did not see the
 * files, so all there is to say is that they have not changed.
 */
function recordHeader(record) {
  const date     = String(record.signedAt).slice(0, 10);
  const supplied = record.files.filter(f => f.supplied).length;
  if (supplied === record.files.length) return `Unchanged since ${date}`;
  return `Signed on ${date}, ${supplied === 0 ? 'files not checked' : 'not all files checked'}`;
}

/** Breaks a text into lines for the terminal. */
function wrapLines(text, width = 76) {
  const lines = [];
  for (const word of text.split(' ')) {
    const longer = `${lines.at(-1)} ${word}`;
    if (lines.length > 0 && longer.length <= width) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}

/**
 * Note on files in the ZIP that a file record does not list, or null. In a
 * capture and in a case report such a file fails the check.
 *
 * @param {object} result  verifyWacz result
 * @returns {string|null}  without a full stop
 */
export function unlistedFilesNote(result) {
  const n = result.record?.unlistedFiles;
  if (!n) return null;
  return n === 1
    ? '1 other file in this ZIP is not part of the record and was not checked'
    : `${n} other files in this ZIP are not part of the record and were not checked`;
}

/**
 * What the checks say about a file record, and what a record does not show.
 *
 * @param {Array<{ name: string, status: string }>} checks
 * @param {{ signedAt: string, files: Array<{ supplied: boolean }> }} record
 * @returns {string}
 */
export function recordVerdict(checks, record) {
  const applicable = checks.filter(c => c.status !== 'skip');
  const failed     = applicable.filter(c => c.status === 'fail');
  if (failed.length > 0) {
    return (
      `${failed.length} of ${applicable.length} checks failed. This record can't be verified. ` +
      `Failed: ${failed.map(c => checkLabel(c.name)).join(', ')}.`
    );
  }

  const timestamped = applicable.some(c => ['timestamp', 'qualifiedTimestamp', 'timeVerification'].includes(c.name));
  const supplied    = record.files.filter(f => f.supplied).length;
  const unchanged   = `have not changed since WRL signed their hashes on ${String(record.signedAt).slice(0, 10)}.`;
  const sentences   = [];
  if (supplied === record.files.length) {
    sentences.push(`All ${applicable.length} checks passed.`, `These files ${unchanged}`);
  } else {
    sentences.push(timestamped ? 'The signature and the timestamp are valid.' : 'The signature is valid.');
    sentences.push(supplied === 0
      ? 'The files were not checked.'
      : `${supplied} of ${record.files.length} files ${unchanged} The rest were not checked.`);
  }
  if (!timestamped) sentences.push(`The record has no independent timestamp, ${DATE_BY_WRL}`);
  sentences.push('WRL did not receive the files and did not check where they come from.');
  return sentences.join(' ');
}

// ---------------------------------------------------------------------------
// Case reports
// ---------------------------------------------------------------------------

/**
 * "12 captured, 2 not captured, 1 withheld", from the signed record, and how
 * many items are files of the case owner, which WRL has not seen.
 *
 * @param {{ captured: number|null, notCaptured: number|null, withheld: number|null, fileRecords?: number|null }} counts
 * @returns {string}
 */
export function reportCountsText(counts) {
  return `${counts.captured ?? '?'} captured, ${counts.notCaptured ?? '?'} not captured, ${counts.withheld ?? '?'} withheld${
    counts.fileRecords ? `, ${counts.fileRecords} supplied by the case owner and not seen by WRL` : ''}`;
}

/**
 * What the checks say about a case report and about the bundles it lists.
 *
 * @param {Array<{ name: string, status: string }>} checks
 * @param {{ captures: Array<{ bundleHash: string|null, status?: string }> }} report
 * @returns {string}
 */
export function reportVerdict(checks, report) {
  const broken = checks.filter(c => c.status === 'fail');
  if (broken.length > 0) {
    return `This case report can't be verified. Failed: ${broken.map(c => checkLabel(c.name)).join(', ')}.`;
  }
  const undated = hasNoTimestamp(checks) ? ` It has no independent timestamp, ${DATE_BY_WRL}` : '';
  return `This case report has not been modified since WRL signed it.${undated} ${bundlesText(report.captures)}`;
}

function bundlesText(captures) {
  const bundles = captures.filter(c => c.bundleHash);
  const total   = bundles.length;
  if (total === 0) return 'It lists no bundles.';
  if (!bundles[0].status) {
    return 'The bundles of its captures were not checked: put them into a folder and add --captures <folder>.';
  }
  const failed  = bundles.filter(c => c.status === 'fail').length;
  const missing = bundles.filter(c => c.status === 'missing').length;
  if (failed + missing === 0) return total === 1 ? 'The bundle matches the report.' : `All ${total} bundles match the report.`;
  if (total === 1) return `Its bundle ${failed ? 'failed' : 'is missing'}.`;
  const parts = [failed && `${failed} failed`, missing && `${missing} ${missing === 1 ? 'is' : 'are'} missing`].filter(Boolean);
  return `Of its ${total} bundles, ${parts.join(' and ')}.`;
}

// ---------------------------------------------------------------------------
// Human-readable formatter
// ---------------------------------------------------------------------------

/**
 * Formats a verification result as human-readable text and writes to stdout.
 *
 * @param {{
 *   verified: boolean,
 *   checks: Array<{ name: string, status: string, detail?: string }>,
 *   capture?: {
 *     bundleHash?: string,
 *     signature?: string,
 *     publicKey?: string,
 *     signedAt?: string,
 *     quality?: object|null,
 *     finalUrl?: string|null,
 *     browserLocation?: { colo: string, country: string }|null,
 *     timestamp?: { genTime: string, tsa: string, authority: string|null, checked: boolean },
 *     qualifiedTimestamp?: { genTime: string, tsa: string, authority: string|null, checked: boolean, qualified: boolean }
 *   },
 *   record?: object,  in place of capture for a file record
 *   report?: object,  in place of capture for a case report
 *   keyResolution?: {
 *     keyId: string,
 *     source: string,
 *     origin?: string,
 *     endpoint?: string,
 *   },
 *   source: string,
 * }} result
 * @param {{ noColor?: boolean }} [opts]
 */
export function formatHuman(result, opts = {}) {
  const color = shouldColor(opts);
  const { record, report } = result;
  const subject = record ?? report ?? result.capture;

  // Merge timestamp checks before ordering
  const merged = mergeTimestampChecks(result.checks);

  // Sort checks into fixed display order, preserving any extras at the end
  const orderedChecks = [];
  for (const name of CHECK_ORDER) {
    const c = merged.find(ch => ch.name === name);
    if (c) orderedChecks.push(c);
  }
  for (const c of merged) {
    if (!CHECK_ORDER.includes(c.name)) orderedChecks.push(c);
  }

  // Line 1: verdict header
  const undated = hasNoTimestamp(merged);
  const passed = record ? recordHeader(record) : undated ? 'Unchanged since it was signed' : 'Verified';
  const headerLabel = result.verified
    ? bold(green(undated ? `${passed}, date stated by WRL only` : passed, color), color)
    : bold(red('FAILED', color), color);
  process.stdout.write(`${headerLabel}  ${result.source}\n\n`);

  const statement = record && signedStatement(result);
  if (statement) {
    for (const line of wrapLines(statement)) process.stdout.write(`  ${line}\n`);
    process.stdout.write('\n');
  }

  // Check table
  const COL_WIDTH = 22; // label column width (padded to align status)
  for (const check of orderedChecks) {
    const label = checkLabel(check.name);
    const padded = label.padEnd(COL_WIDTH);

    let statusStr;
    if (check.status === 'pass') {
      statusStr = green('pass', color);
    } else if (check.status === 'fail') {
      statusStr = red('FAIL', color);
    } else {
      statusStr = dim('skip', color);
    }

    const detail = (check.status !== 'pass' && check.detail)
      ? `  ${dim(check.detail, color)}`
      : '';

    process.stdout.write(`  ${padded}${statusStr}${detail}\n`);
  }

  // Metadata block
  process.stdout.write('\n');

  if (record) {
    for (const [label, text] of recordLines(record)) process.stdout.write(`  ${label.padEnd(10)}${text}\n`);
    for (const file of record.files) {
      process.stdout.write(`  File      ${file.path} (${file.bytes} bytes${file.supplied ? '' : ', not supplied'})\n`);
    }
  }

  if (report) {
    process.stdout.write(`  Case      ${report.name ?? 'unknown'}\n`);
    process.stdout.write(`  Captures  ${reportCountsText(report.counts)}\n`);
  }

  const unlisted = unlistedFilesNote(result);
  if (unlisted) {
    process.stdout.write(`  Note      ${unlisted}\n`);
  }

  const pageUrl = result.capture?.url;
  if (pageUrl) {
    process.stdout.write(`  Page      ${pageUrl}\n`);
  }
  if (result.capture?.finalUrl) {
    process.stdout.write(`  Final     ${result.capture.finalUrl}\n`);
  }

  const from = browserLocationText(result.capture?.browserLocation);
  if (from) {
    process.stdout.write(`  From      ${from}\n`);
  }

  for (const note of captureQualityNotes(result.capture?.quality)) {
    process.stdout.write(`  Note      ${note}\n`);
  }

  for (const warning of result.warnings ?? []) {
    process.stdout.write(`  Note      ${warning.detail}\n`);
  }

  const signedAt = subject?.signedAt;
  if (signedAt) {
    process.stdout.write(`  Signed    ${signedAt}\n`);
  }

  const ts = subject?.timestamp;
  if (ts?.tsa) {
    process.stdout.write(`  TSA       ${authorityName(ts)} at ${ts.genTime}\n`);
  }

  const qts = subject?.qualifiedTimestamp;
  if (qts?.tsa) {
    process.stdout.write(`  QTSA      ${authorityName(qts)} at ${qts.genTime} (${qts.qualified ? 'eIDAS' : 'not checked as qualified'})\n`);
  }

  const kr = result.keyResolution;
  if (kr?.keyId) {
    let keySource;
    if (kr.source === 'origin' && kr.origin) {
      const host = (() => {
        try { return new URL(kr.origin).host; }
        catch { return kr.origin; }
      })();
      keySource = `(from ${host})`;
    } else if (kr.source === 'embedded') {
      keySource = dim('(EMBEDDED -- self-asserted only)', color);
    } else {
      keySource = '(user-provided)';
    }
    process.stdout.write(`  Key       ${kr.keyId} ${keySource}\n`);
  }

  const bundleHash = subject?.bundleHash;
  if (bundleHash) {
    // Truncate to first 16 hex chars after the "sha256:" prefix
    const prefix = bundleHash.startsWith('sha256:') ? 'sha256:' : '';
    const hex = bundleHash.startsWith('sha256:') ? bundleHash.slice(7) : bundleHash;
    const truncated = `${prefix}${hex.slice(0, 16)}...`;
    process.stdout.write(`  Hash      ${truncated}\n`);
  }

  // The bundles of a case report, after --captures
  if (report?.captures[0]?.status) {
    process.stdout.write('\n');
    const paint = { pass: green('pass', color), fail: red('FAIL', color), missing: red('missing', color), skip: dim('skip', color) };
    for (const { itemNo, url, captureId, status, detail } of report.captures) {
      const pad = ' '.repeat(9 - status.length);
      const more = detail ?? (status === 'missing' ? captureId : null);
      process.stdout.write(`  ${String(itemNo ?? '?').padStart(3)}  ${paint[status]}${pad}${url ?? 'unknown'}${more ? `  ${dim(more, color)}` : ''}\n`);
    }
  }

  // Verdict line
  process.stdout.write('\n');
  const verdict = record ? recordVerdict(orderedChecks, record)
    : report ? reportVerdict(orderedChecks, report)
      : buildVerdict(orderedChecks);
  process.stdout.write(`Verdict: ${verdict}\n`);
}

/**
 * Builds the verdict sentence from the checks array.
 *
 * @param {Array<{ name: string, status: string, detail?: string }>} checks
 * @returns {string}
 */
function buildVerdict(checks) {
  const applicable = checks.filter(c => c.status !== 'skip');
  const failed     = applicable.filter(c => c.status === 'fail');

  if (failed.length === 0 && hasNoTimestamp(checks)) return undatedVerdict();
  if (failed.length === 0) {
    return (
      `All ${applicable.length} cryptographic checks passed. ` +
      `This capture has not been modified since it was signed by the capture service.`
    );
  }

  const failedLabels = failed.map(c => checkLabel(c.name)).join(', ');
  return (
    `${failed.length} of ${applicable.length} applicable check${applicable.length === 1 ? '' : 's'} failed. ` +
    `This capture cannot be verified as authentic. ` +
    `Failed: ${failedLabels}.`
  );
}

// ---------------------------------------------------------------------------
// JSON formatter
// ---------------------------------------------------------------------------

/**
 * Formats a verification result as a JSON object and writes to stdout.
 * All human messages go to stderr in JSON mode.
 *
 * @param {{
 *   verified: boolean|null,
 *   checks: Array<{ name: string, status: string, detail?: string }>,
 *   capture?: object,
 *   record?: object,  in place of capture for a file record
 *   report?: object,  in place of capture for a case report
 *   keyResolution?: object,
 *   source: string,
 *   error?: string,
 * }} result
 */
export function formatJson(result) {
  const checks = (result.checks ?? []).map(c => ({
    name:   c.name,
    label:  checkLabel(c.name),
    status: c.status,
    detail: c.detail ?? null,
  }));

  // Remap the subject: rename publicKey -> embeddedPublicKey per spec
  const kind = result.record ? 'record' : result.report ? 'report' : 'capture';
  let subject = null;
  if (result[kind]) {
    const { publicKey, ...rest } = result[kind];
    subject = { ...rest };
    if (publicKey !== undefined) {
      subject.embeddedPublicKey = publicKey;
    }
  }

  const out = {
    verified:      result.verified ?? null,
    timeConfirmed: result.timeConfirmed ?? null,
    warnings:      result.warnings ?? [],
    checks,
    [kind]:        subject,
    keyResolution: result.keyResolution ?? null,
    source:        result.source,
    verifiedAt:    new Date().toISOString(),
  };

  if (result.error) {
    out.error = result.error;
  }

  process.stdout.write(JSON.stringify(out, null, 2) + '\n');
}

/**
 * Formats an error as JSON to stdout (for --json mode errors).
 *
 * @param {string} message
 * @param {string} source
 */
export function formatJsonError(message, source) {
  const out = {
    verified:      null,
    checks:        [],
    capture:       null,
    keyResolution: null,
    source:        source ?? '',
    verifiedAt:    new Date().toISOString(),
    error:         message,
  };
  process.stdout.write(JSON.stringify(out, null, 2) + '\n');
}
