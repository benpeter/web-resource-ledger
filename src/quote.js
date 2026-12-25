// tva
/*
 * quote.js -- is this text in a captured page? (phase 0336)
 *
 * The quote is compared with the text of the page (storedText in
 * change-detection.js). White space, invisible characters, quotation marks and
 * apostrophes don't count, because they change when text is copied or typeset.
 * Everything else does, upper and lower case too. A quote starts and ends
 * between words, so "legal" isn't found in "illegal", nor €24 in €240.
 *
 * Tests: test/quote-check.test.js
 */

export const MAX_QUOTE = 1000;
const CONTEXT = 150;

const IGNORED = /[\s\u00ad\u200b-\u200d\u2060"'`\u00b4\u00ab\u00bb\u2018-\u201f\u2039\u203a\u2032\u2033]/;
// Scripts that write a space between words
const WORD = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}]/u;

/** The characters that count, with the place of each in the text. */
function compared(text) {
  const at = new Uint32Array(text.length);
  const chars = [];
  for (let i = 0; i < text.length; i++) {
    if (IGNORED.test(text[i])) continue;
    at[chars.length] = i;
    chars.push(text[i]);
  }
  return { chars: chars.join(''), at };
}

const insideWord = (text, i) => i > 0 && i < text.length && WORD.test(text[i - 1]) && WORD.test(text[i]);

/** Whether a quote has a character that counts. */
export function isEmptyQuote(quote) {
  return compared(quote).chars === '';
}

/**
 * Finds a quote in the text of a page.
 *
 * @param {string} text
 * @param {string} quote
 * @returns {{ before: string, match: string, after: string } | null} the words as
 *   the page has them, with up to 150 characters around them
 */
export function findQuote(text, quote) {
  const page = compared(text);
  const wanted = compared(quote).chars;
  if (!wanted) return null;
  for (let i = page.chars.indexOf(wanted); i !== -1; i = page.chars.indexOf(wanted, i + 1)) {
    const start = page.at[i];
    const end = page.at[i + wanted.length - 1] + 1;
    if (insideWord(text, start) || insideWord(text, end)) continue;
    let before = text.slice(Math.max(0, start - CONTEXT), start);
    let after = text.slice(end, end + CONTEXT);
    if (start > CONTEXT) before = `…${before.slice(Math.max(0, before.indexOf(' ')))}`;
    if (end + CONTEXT < text.length) after = `${after.includes(' ') ? after.slice(0, after.lastIndexOf(' ') + 1) : after}…`;
    return { before, match: text.slice(start, end), after };
  }
  return null;
}

/** The page of a capture that says whether the quote is in it. */
export function quoteUrl(origin, captureId, quote) {
  return `${origin}/v1/verify/${captureId}?quote=${encodeURIComponent(quote)}`;
}

/**
 * The first passage of a note that stands in quotation marks and has at least
 * three words, or null. The mark in 5" wide doesn't open one.
 */
export function quoteInNote(note) {
  for (const [, inside] of String(note ?? '').matchAll(/(?<![\p{L}\p{N}])["“”„«]([^"“”„«»]+)["“”»]/gu)) {
    const quote = inside.trim();
    if (quote.length <= MAX_QUOTE && quote.split(/\s+/).length >= 3) return quote;
  }
  return null;
}
