// tva
/*
 * changed-places.js -- how the text of a page differs between two captures, for
 * the reports about a change (phase 0360): the number of words, the places that
 * differ, and up to SHOWN of them with a few words around, those with a price first.
 *
 * Tests: test/changed-places.test.js, test/change-notifications.test.js
 */

import { compareWords } from './diff.js';

const SHOWN = 3;
const EXCERPT_CHARS = 160;
// Words shown before and after the place that differs
const CONTEXT_WORDS = 6;
const CONTEXT_CHARS = 40;
// Changes with at most this many equal words between them are one place
const NEAR_WORDS = 3;

const CURRENCY = '(?:\\p{Sc}|(?<![\\p{L}\\p{N}])(?:USD|EUR|GBP|CHF|JPY|CNY|INR|AUD|CAD|NZD|SEK|NOK|DKK|PLN|CZK|HUF|RON|BRL|MXN|ZAR|SGD|HKD|KRW|TRY|ILS|AED|kr|zł|Kč|Ft|Rs)(?![\\p{L}\\p{N}]))';
const PRICE = new RegExp(`${CURRENCY}\\.?\\s?\\d[\\d.,]*|\\d[\\d.,]*(?:[-–])?\\s?${CURRENCY}`, 'gu');
// Words next to a change that can belong to its price, as in "49 €"
const PRICE_WORDS = 2;

/** For a file, a text over 500 KB and an error answer. */
export const UNCOUNTED = { addedWords: null, removedWords: null, before: null, after: null, places: [], placeCount: null };

// "12:01", "1,204.50" and "26.12.2026" are one number each. No spaces are added or
// removed, so a word keeps its place in the text.
const withoutNumbers = (text) => text.replace(/\p{Nd}+(?:[.,:]\p{Nd}+)*/gu, '0');

/**
 * How two page texts (pageText in change-detection.js) differ, or null when they
 * don't. `before` and `after` show the first place on the page, `places` up to SHOWN.
 * The words are null when they can't be counted, for a text over the limit.
 *
 * @param {string} baseText
 * @param {string} targetText
 * @param {{ ignoreNumbers?: boolean }} [rules]
 * @returns {{ addedWords: number|null, removedWords: number|null, before: string|null, after: string|null,
 *   places: Array<{ before: string, after: string }>, placeCount: number|null } | null}
 */
export function textChange(baseText, targetText, { ignoreNumbers = false } = {}) {
  const [a, b] = ignoreNumbers ? [withoutNumbers(baseText), withoutNumbers(targetText)] : [baseText, targetText];
  if (a === b) return null;
  const diffs = compareWords(a, b);
  if (!diffs) return UNCOUNTED;
  // The places come from the compared texts, the words from the texts as they are on
  // the page: with ignoreNumbers the compared texts have no real numbers
  const words = { base: baseText.split(' '), target: targetText.split(' ') };
  const { addedWords, removedWords, places } = placesOf(diffs);
  const priced = places.map((place) => ({ ...place, base: { ...place.base, price: priceIn(words.base, place.base) }, target: { ...place.target, price: priceIn(words.target, place.target) } }));
  const hasPrice = ({ base, target }) => base.price !== null || target.price !== null;
  const shown = [...priced.filter(hasPrice), ...priced.filter((place) => !hasPrice(place))].slice(0, SHOWN);
  return {
    addedWords,
    removedWords,
    ...excerpts(words, places[0]),
    places: shown.map((place) => excerpts(words, place)),
    placeCount: places.length,
  };
}

const countWords = (text) => text.split(' ').filter(Boolean).length;

/** The places that differ, in the order of the page, as { start, end } in the words of both texts. */
function placesOf(diffs) {
  const places = [];
  let [i, j, addedWords, removedWords] = [0, 0, 0, 0];
  let open = null;
  for (const { op, text } of diffs) {
    const words = countWords(text);
    if (op === 'equal') {
      i += words;
      j += words;
      if (words > NEAR_WORDS) open = null;
      continue;
    }
    if (words === 0) continue;
    if (!open) {
      open = { base: { start: i, end: i }, target: { start: j, end: j } };
      places.push(open);
    }
    if (op === 'delete') { i += words; removedWords += words; } else { j += words; addedWords += words; }
    open.base.end = i;
    open.target.end = j;
  }
  return { addedWords, removedWords, places };
}

/** Which of the words is the first price that is part of a change; null without one. */
function priceIn(words, { start, end }) {
  if (start === end) return null;
  const from = Math.max(0, start - PRICE_WORDS);
  const before = words.slice(from, start).join(' ').length;
  const changed = words.slice(start, end).join(' ').length + (start > from ? 1 : 0);
  const text = words.slice(from, end + PRICE_WORDS).join(' ');
  for (const { 0: price, index } of text.matchAll(PRICE)) {
    if (index < before + changed && index + price.length > before + (start > from ? 1 : 0)) return from + countWords(text.slice(0, index + 1)) - 1;
  }
  return null;
}

/** A place as it was and as it is now. */
function excerpts(words, { base, target }) {
  const [old, now] = [words.base[base.start], words.target[target.start]];
  let same = 0;
  while (same < old?.length && old[same] === now?.[same]) same++;
  return { before: excerpt(words.base, base, same), after: excerpt(words.target, target, same) };
}

/**
 * At most EXCERPT_CHARS characters of a text around a place. A long place with a price
 * is shown from its price on.
 *
 * @param {string[]} words
 * @param {{ start: number, end: number, price?: number|null }} place
 * @param {number} same  Characters at the start of the first word that did not change
 */
function excerpt(words, { start, end, price = null }, same) {
  if (price !== null && words.slice(start, price + 1).join(' ').length > EXCERPT_CHARS - 2 * CONTEXT_CHARS) return excerpt(words, { start: price, end }, 0);
  const from = Math.max(0, start - CONTEXT_WORDS);
  const to = end + CONTEXT_WORDS;
  // A text in Chinese or Japanese has few spaces, so a word can be a whole paragraph
  const change = words.slice(from, start).reduce((chars, word) => chars + word.length + 1, same);
  const skipped = change > 2 * CONTEXT_CHARS ? change - CONTEXT_CHARS : 0;
  const place = words.slice(from, to).join(' ').slice(skipped, skipped + 3 * EXCERPT_CHARS).toWellFormed();
  const text = (skipped > 0 ? '…' : from > 0 ? '… ' : '') + withoutAddresses(place);
  const room = EXCERPT_CHARS - ' …'.length;
  if (text.length <= room) return to < words.length ? `${text} …` : text;
  const lastSpace = text.lastIndexOf(' ', room);
  return `${text.slice(0, lastSpace > room - CONTEXT_CHARS ? lastSpace : room).toWellFormed()} …`;
}

const ADDRESS = /(?:\p{L}[\p{L}\p{N}+.-]*:\/\/|www\.)\S+|(?:[\p{L}\p{N}._%+-]+@)?(?:[\p{L}\p{N}-]+\.)+(?:\p{Ll}{2,}|\p{Lu}{2,})(?![\p{L}\p{N}])(?::\d+)?(?:[/?#]\S*)?/gu;

/** The text comes from someone else's page, and mail programs turn addresses into links. */
const withoutAddresses = (text) => text.replace(ADDRESS, '[link]');
