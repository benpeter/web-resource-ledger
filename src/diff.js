// tva
import { diffMain, diffCleanupSemantic, diffLinesToChars, diffCharsToLines, DIFF_DELETE, DIFF_INSERT } from 'diff-match-patch-es';

// SECURITY: content fields contain raw captured HTML. Render with textContent only.

const SIZE_LIMIT = 2 * 1024 * 1024; // 2 MB
const CONTEXT_LINES = 3;
const CONTEXT_GAP = 6;
const MAX_HUNKS = 200;

// Above this combined size diffHtml compares whole lines (sites PR 45). The
// character diff's diffTimeout can't stop it on Workers, where the clock does
// not advance while a request computes: two 1.5 MB captures of
// www.theguardian.com ran for over a minute, and in milliseconds by line.
export const HTML_LINE_MODE_BYTES = 200 * 1024;
const MAX_LINE_CHARS = 2000;


/**
 * Convert a flat char-level diff array into line-based hunks with context.
 *
 * @param {Array<[number, string]>} diffs
 * @returns {{ hunks: Array, stats: { additions: number, deletions: number }, truncated: boolean }}
 */
function buildHunks(diffs) {
  // Expand diffs into per-line records
  const lines = [];
  let baseLine = 1;
  let targetLine = 1;

  for (const [type, text] of diffs) {
    const parts = text.split('\n');
    for (let i = 0; i < parts.length; i++) {
      // Every split except the last represents a complete line; the last
      // may be a partial line that will be continued by the next diff chunk.
      // We emit a record for each newline-terminated segment.
      const isLast = i === parts.length - 1;
      const full = isLast ? parts[i] : parts[i] + '\n';
      // A minified page has lines of a megabyte: show the start (sites PR 45).
      const content = full.length > MAX_LINE_CHARS ? full.slice(0, MAX_LINE_CHARS) + '\u2026' : full;
      if (!isLast || content !== '') {
        if (type === DIFF_DELETE) {
          lines.push({ type: 'deletion', content, baseLine: baseLine++, targetLine: null });
        } else if (type === DIFF_INSERT) {
          lines.push({ type: 'addition', content, baseLine: null, targetLine: targetLine++ });
        } else {
          lines.push({ type: 'context', content, baseLine: baseLine++, targetLine: targetLine++ });
        }
      }
    }
  }

  // Identify indices of changed lines
  const changedIndices = new Set();
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].type !== 'context') changedIndices.add(i);
  }

  if (changedIndices.size === 0) {
    return { hunks: [], stats: { additions: 0, deletions: 0 }, truncated: false };
  }

  // Build inclusion windows: changed index ± CONTEXT_LINES
  const included = new Set();
  for (const idx of changedIndices) {
    for (let d = -CONTEXT_LINES; d <= CONTEXT_LINES; d++) {
      const j = idx + d;
      if (j >= 0 && j < lines.length) included.add(j);
    }
  }

  // Group included indices into hunks; a gap > CONTEXT_GAP starts a new hunk
  const sorted = [...included].sort((a, b) => a - b);
  const groups = [];
  let current = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] - sorted[i - 1] > CONTEXT_GAP) {
      groups.push(current);
      current = [sorted[i]];
    } else {
      current.push(sorted[i]);
    }
  }
  groups.push(current);

  // Count changed lines
  let additions = 0;
  let deletions = 0;
  for (const line of lines) {
    if (line.type === 'addition') additions++;
    else if (line.type === 'deletion') deletions++;
  }

  let truncated = false;
  let hunkList = groups;
  if (hunkList.length > MAX_HUNKS) {
    hunkList = hunkList.slice(0, MAX_HUNKS);
    truncated = true;
  }

  const hunks = hunkList.map((group) => {
    const first = lines[group[0]];
    return {
      baseLine: first.baseLine ?? first.targetLine,
      targetLine: first.targetLine ?? first.baseLine,
      lines: group.map((idx) => ({
        type: lines[idx].type,
        content: lines[idx].content,
      })),
    };
  });

  return { hunks, stats: { additions, deletions }, truncated };
}

/**
 * Diff two HTML strings at character level using diff-match-patch.
 *
 * @param {string} baseHtml
 * @param {string} targetHtml
 * @returns {{ changed: boolean, compared?: false, truncated: boolean, stats: { additions: number, deletions: number }, hunks: Array }}
 */
export function diffHtml(baseHtml, targetHtml) {
  if (baseHtml === targetHtml) {
    return { changed: false, truncated: false, stats: { additions: 0, deletions: 0 }, hunks: [] };
  }

  if (baseHtml.length > SIZE_LIMIT || targetHtml.length > SIZE_LIMIT) {
    return {
      changed: true,
      compared: false,
      truncated: true,
      stats: { additions: 0, deletions: 0 },
      hunks: [],
    };
  }

  let diffs;
  if (baseHtml.length + targetHtml.length > HTML_LINE_MODE_BYTES) {
    const { chars1, chars2, lineArray } = diffLinesToChars(baseHtml, targetHtml);
    diffs = diffMain(chars1, chars2, { diffTimeout: 0 }, false);
    diffCharsToLines(diffs, lineArray);
  } else {
    diffs = diffMain(baseHtml, targetHtml, { diffTimeout: 5 });
    diffCleanupSemantic(diffs);
  }

  const { hunks, stats, truncated } = buildHunks(diffs);

  return {
    changed: stats.additions > 0 || stats.deletions > 0,
    truncated,
    stats,
    hunks,
  };
}

/**
 * Diff two header snapshots. Headers of the browser's page load (source:
 * 'browser') are not compared with those of a request apart from it, which
 * captures before phase 0342 have: a site answers the two differently without
 * having changed. Nor are headers compared that one of the captures lacks.
 *
 * @param {{ source?: string, status?: number, statusText?: string, headers?: Record<string, string> }} baseHeaders
 * @param {{ source?: string, status?: number, statusText?: string, headers?: Record<string, string> }} targetHeaders
 * @returns {{ changed: boolean, compared?: false, added: Array, removed: Array, modified: Array, unchanged: number, statusChanged: boolean }}
 */
export function diffHeaders(baseHeaders, targetHeaders) {
  const empty = { changed: false, added: [], removed: [], modified: [], unchanged: 0, statusChanged: false };

  if (
    !baseHeaders || typeof baseHeaders !== 'object' || !baseHeaders.headers ||
    !targetHeaders || typeof targetHeaders !== 'object' || !targetHeaders.headers
  ) {
    return { ...empty, compared: false };
  }

  if (baseHeaders.source !== targetHeaders.source) return { ...empty, compared: false };

  const baseH = baseHeaders.headers;
  const targetH = targetHeaders.headers;

  const statusChanged = baseHeaders.status !== targetHeaders.status;

  const added = [];
  const removed = [];
  const modified = [];
  let unchanged = 0;

  const allKeys = new Set([...Object.keys(baseH), ...Object.keys(targetH)]);

  for (const name of allKeys) {
    const inBase = Object.prototype.hasOwnProperty.call(baseH, name);
    const inTarget = Object.prototype.hasOwnProperty.call(targetH, name);

    if (inBase && !inTarget) {
      removed.push({ name, baseValue: baseH[name] });
    } else if (!inBase && inTarget) {
      added.push({ name, targetValue: targetH[name] });
    } else if (baseH[name] !== targetH[name]) {
      modified.push({ name, baseValue: baseH[name], targetValue: targetH[name] });
    } else {
      unchanged++;
    }
  }

  const changed = statusChanged || added.length > 0 || removed.length > 0 || modified.length > 0;

  return { changed, added, removed, modified, unchanged, statusChanged };
}

/**
 * Compare two artifact hashes (SHA-256 hex or R2 ETag).
 *
 * @param {string|null|undefined} baseHash
 * @param {string|null|undefined} targetHash
 * @returns {{ changed: boolean, method: 'hash' }}
 */
export function diffScreenshot(baseHash, targetHash) {
  const baseMissing = baseHash == null;
  const targetMissing = targetHash == null;

  if (baseMissing && targetMissing) {
    return { changed: false, method: 'hash' };
  }
  if (baseMissing || targetMissing) {
    return { changed: true, method: 'hash' };
  }
  return { changed: baseHash !== targetHash, method: 'hash' };
}

/**
 * Aggregate individual diff results into a lightweight change summary.
 *
 * @param {{ changed: boolean, stats?: { additions: number, deletions: number } }} htmlDiff
 * @param {{ changed: boolean, added?: Array, removed?: Array, modified?: Array }} headerDiff
 * @param {{ changed: boolean }} screenshotDiff
 * @returns {{ changed: boolean, html: object, screenshot: object, headers: object }}
 */
export function computeChangeSummary(htmlDiff, headerDiff, screenshotDiff) {
  const htmlChanged = !!htmlDiff?.changed;
  const headerChanged = !!headerDiff?.changed;
  const screenshotChanged = !!screenshotDiff?.changed;

  const headerChanges =
    (headerDiff?.added?.length ?? 0) +
    (headerDiff?.removed?.length ?? 0) +
    (headerDiff?.modified?.length ?? 0) +
    (headerDiff?.statusChanged ? 1 : 0);

  return {
    changed: htmlChanged || headerChanged || screenshotChanged,
    html: {
      changed: htmlChanged,
      additions: htmlDiff?.stats?.additions ?? 0,
      deletions: htmlDiff?.stats?.deletions ?? 0,
      ...(htmlDiff?.compared === false ? { compared: false } : {}),
    },
    screenshot: {
      changed: screenshotChanged,
      ...(screenshotDiff?.compared === false ? { compared: false } : {}),
    },
    headers: {
      changed: headerChanged,
      changes: headerChanges,
      ...(headerDiff?.compared === false ? { compared: false } : {}),
    },
  };
}

// ---------------------------------------------------------------------------
// Text diff (sites PR 12): the page text of two captures, word by word
// ---------------------------------------------------------------------------

const TEXT_SIZE_LIMIT = 500 * 1024;
const TEXT_CONTEXT = 120;
const TEXT_MAX_OUTPUT = 100 * 1024;

const countWords = (t) => (t.match(/\S+/g) || []).length;

/**
 * Word-level diff: each word and each run of whitespace becomes one symbol,
 * so a changed number shows as the whole old and new word. Falls back to a
 * character diff when the texts have more distinct words than symbols allow.
 */
function diffWords(a, b, diffTimeout) {
  const tokens = new Map();
  const list = [];
  const encode = (text) => {
    let out = '';
    for (const tok of text.match(/\s+|\S+/g) || []) {
      let code = tokens.get(tok);
      if (code === undefined) {
        code = list.length;
        if (code >= 0xd800) return null;
        tokens.set(tok, code);
        list.push(tok);
      }
      out += String.fromCharCode(code);
    }
    return out;
  };
  const ea = encode(a);
  const eb = ea === null ? null : encode(b);
  if (ea === null || eb === null) {
    const diffs = diffMain(a, b, { diffTimeout });
    diffCleanupSemantic(diffs);
    return diffs;
  }
  const diffs = diffMain(ea, eb, { diffTimeout, checkLines: false });
  return diffs.map(([type, enc]) => [type, Array.from(enc, (ch) => list[ch.charCodeAt(0)]).join('')]);
}

/**
 * Diff two page texts (pageText in change-detection.js). Unchanged stretches
 * longer than the context keep 120 characters at the ends that border a
 * change; the rest becomes a { op: 'skip', chars } segment.
 *
 * @param {string} baseText
 * @param {string} targetText
 * @param {{ seconds?: number }} [options]  After this time the rest counts as replaced
 * @returns {{ changed: boolean, stats: { addedWords: number, removedWords: number }, segments: Array, truncated: boolean }}
 */
export function diffText(baseText, targetText, { seconds = 5 } = {}) {
  if (baseText === targetText) {
    const segments = baseText.length > 2 * TEXT_CONTEXT
      ? [{ op: 'equal', text: baseText.slice(0, TEXT_CONTEXT) }, { op: 'skip', chars: baseText.length - TEXT_CONTEXT }]
      : [{ op: 'equal', text: baseText }];
    return { changed: false, stats: { addedWords: 0, removedWords: 0 }, segments, truncated: false };
  }
  if (baseText.length > TEXT_SIZE_LIMIT || targetText.length > TEXT_SIZE_LIMIT) {
    return { changed: true, stats: { addedWords: 0, removedWords: 0 }, segments: [], truncated: true };
  }
  const diffs = diffWords(baseText, targetText, seconds);

  const segments = [];
  const stats = { addedWords: 0, removedWords: 0 };
  let size = 0;
  let truncated = false;
  const push = (seg) => {
    if (truncated) return;
    const len = seg.text ? seg.text.length : 0;
    if (size + len > TEXT_MAX_OUTPUT) { truncated = true; return; }
    size += len;
    segments.push(seg);
  };
  diffs.forEach(([type, text], i) => {
    if (type === DIFF_INSERT) { stats.addedWords += countWords(text); push({ op: 'insert', text }); return; }
    if (type === DIFF_DELETE) { stats.removedWords += countWords(text); push({ op: 'delete', text }); return; }
    const first = i === 0;
    const last = i === diffs.length - 1;
    if (first && text.length > TEXT_CONTEXT) {
      push({ op: 'skip', chars: text.length - TEXT_CONTEXT });
      push({ op: 'equal', text: text.slice(-TEXT_CONTEXT) });
    } else if (last && text.length > TEXT_CONTEXT) {
      push({ op: 'equal', text: text.slice(0, TEXT_CONTEXT) });
      push({ op: 'skip', chars: text.length - TEXT_CONTEXT });
    } else if (!first && !last && text.length > 2 * TEXT_CONTEXT) {
      push({ op: 'equal', text: text.slice(0, TEXT_CONTEXT) });
      push({ op: 'skip', chars: text.length - 2 * TEXT_CONTEXT });
      push({ op: 'equal', text: text.slice(-TEXT_CONTEXT) });
    } else {
      push({ op: 'equal', text });
    }
  });
  return { changed: true, stats, segments, truncated };
}
