// tva
/*
 * changed-places.js -- how the text of a page differs between two captures, for
 * the reports about a change (phase 0360): the number of words, the places that
 * differ, and up to SHOWN of them with a few words around: those a visitor sees before
 * those the page hides (phase 0379), and of each those with a price first.
 *
 * Tests: test/changed-places.test.js, test/change-notifications.test.js
 */

import { compareWords } from './diff.js';
import { hiddenWords } from './hidden-text.js';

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
export const UNCOUNTED = { addedWords: null, removedWords: null, before: null, after: null, places: [], placeCount: null, hiddenOnly: null };

// "12:01", "1,204.50" and "26.12.2026" are one number each. No spaces are added or
// removed, so a word keeps its place in the text.
const withoutNumbers = (text) => text.replace(/\p{Nd}+(?:[.,:]\p{Nd}+)*/gu, '0');

/**
 * How two page texts (pageText in change-detection.js) differ, or null when they
 * don't. `before` and `after` show the first place on the page, `places` up to SHOWN.
 * The words are null when they can't be counted, for a text over the limit.
 *
 * `marked`: both texts with marks around what the page hides (src/hidden-text.js). A
 * changed word is hidden when it is hidden on its own side. The same words shown or
 * hidden now are no change. Without it `hiddenOnly` is null, and all words count.
 *
 * @param {string} baseText
 * @param {string} targetText
 * @param {{ ignoreNumbers?: boolean, ignoreHidden?: boolean, marked?: { base: string, target: string }|null }} [rules]
 * @returns {{ addedWords: number|null, removedWords: number|null, before: string|null, after: string|null,
 *   places: Array<{ before: string, after: string, hidden?: true }>, placeCount: number|null, hiddenOnly: boolean|null } | null}
 */
export function textChange(baseText, targetText, { ignoreNumbers = false, ignoreHidden = false, marked = null } = {}) {
  const [a, b] = ignoreNumbers ? [withoutNumbers(baseText), withoutNumbers(targetText)] : [baseText, targetText];
  if (a === b) return null;
  const diffs = compareWords(a, b);
  if (!diffs) return UNCOUNTED;
  // The places come from the compared texts, the words from the texts as they are on
  // the page: with ignoreNumbers the compared texts have no real numbers
  const words = { base: baseText.split(' '), target: targetText.split(' ') };
  const hidden = marked && { base: hiddenWords(marked.base), target: hiddenWords(marked.target) };
  const { addedWords, removedWords, places } = placesOf(diffs, hidden, ignoreHidden);
  if (places.length === 0) return null;
  const priced = places.map((place) => ({ ...place, base: { ...place.base, price: priceIn(words.base, place.base) }, target: { ...place.target, price: priceIn(words.target, place.target) } }));
  const hasPrice = ({ base, target }) => base.price !== null || target.price !== null;
  const shown = priced.sort((one, other) => one.hidden - other.hidden || hasPrice(other) - hasPrice(one)).slice(0, SHOWN);
  return {
    addedWords,
    removedWords,
    ...excerpts(words, places[0]),
    places: shown.map((place) => ({ ...excerpts(words, place), ...(place.hidden ? { hidden: true } : {}) })),
    placeCount: places.length,
    hiddenOnly: hidden && places.every((place) => place.hidden),
  };
}

const countWords = (text) => text.split(' ').filter(Boolean).length;
const SIDES = { delete: 'base', insert: 'target' };

/**
 * The places that differ, in the order of the page, as { start, end } in the words of both
 * texts. `hidden` says of each word whether the page hides it, null when that is not known.
 */
function placesOf(diffs, hidden, ignoreHidden) {
  const places = [];
  const at = { base: 0, target: 0 };
  const changed = { base: 0, target: 0 };
  // The same words can be there twice, one copy hidden. When a copy goes, the comparison can
  // name the wrong one: then the word next to it is hidden on one side only.
  const turned = (base, target) => hidden !== null && hidden.base[base] !== hidden.target[target];
  let open = null;
  let seen = false;
  for (const [i, { op, text }] of diffs.entries()) {
    const words = countWords(text);
    if (op === 'equal') {
      at.base += words;
      at.target += words;
      if (words > NEAR_WORDS) open = null;
      continue;
    }
    const side = SIDES[op];
    if (i === 0 || diffs[i - 1].op === 'equal') {
      const end = { ...at };
      for (let k = i; k < diffs.length && diffs[k].op !== 'equal'; k++) end[SIDES[diffs[k].op]] += countWords(diffs[k].text);
      seen = turned(at.base - 1, at.target - 1) || turned(end.base, end.target);
    }
    let ignored = 0;
    for (let k = 0; k < words; k++) {
      const isHidden = hidden !== null && !seen && hidden[side][at[side]];
      if (isHidden && ignoreHidden) {
        at[side]++;
        // They keep two changes apart like words that stayed the same
        if (++ignored > NEAR_WORDS) open = null;
        continue;
      }
      if (!open) {
        open = { base: { start: at.base, end: at.base }, target: { start: at.target, end: at.target }, hidden: true };
        places.push(open);
      }
      at[side]++;
      changed[side]++;
      open.base.end = at.base;
      open.target.end = at.target;
      open.hidden &&= isHidden;
    }
  }
  return { addedWords: changed.target, removedWords: changed.base, places };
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
