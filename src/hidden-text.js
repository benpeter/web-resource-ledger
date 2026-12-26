// tva
/*
 * hidden-text.js -- which text of a page a visitor doesn't see without pressing
 * something (phase 0379): the answers of an FAQ, the yearly prices behind a switch, a
 * menu for phones. A report about a change says when only such text changed, and a
 * setting can leave it out (src/change-watches.js).
 *
 * While the page is open, findHidden() writes down at which elements hidden text begins
 * and at which it ends inside of one, by their number in the HTML. The note is a small
 * file next to the capture, in no signed file and in no answer of the API. When two
 * captures are compared, markHidden() finds the elements again in the stored HTML. A note
 * that doesn't fit the HTML is not used.
 *
 * Tests: test/hidden-text.test.js, test/integration/hidden-text.test.js
 */

/** What a report says when nothing else changed. The dashboard has its own copy in ui-sites.js. */
export const ONLY_HIDDEN = 'Only text that the page hides has changed. A visitor sees it after a click, or not at all.';

/** Stands before and after an element at which hidden text begins or ends. No page has this character as text. */
const FLIP = '\uFDD0';
const FLIPS = new RegExp(`(?:^| )${FLIP}(?= |$)`, 'g');

/**
 * Runs in the page, so it can use nothing but its argument. Hidden is what
 * checkVisibility() says, a closed <details> and a box that is folded to no height. Text
 * further down, in a box that scrolls or with opacity 0 is not hidden: sections that
 * fade in have that until a visitor scrolls to them.
 *
 * @param {number} maxMs
 * @returns {{ elements: number, flips: number[], ms: number } | { reason: string, ms: number }}
 *   reason: why there is no note
 */
export function findHidden(maxMs) {
  // Hidden with all that is in it, or hidden, but an element in it can show
  const [SHOWN, HIDDEN, CLOSED, NOT_IN_HTML] = [0, 1, 2, 3];
  const start = performance.now();
  const ms = () => Math.round(performance.now() - start);
  const states = new Map();
  const flips = [];
  let elements = 0;
  let hasWords = false;

  const stateOf = (el, above) => {
    const name = el.localName;
    if (name === 'title' && el.parentElement === document.head) return SHOWN;
    if (name === 'option' && el.selected) return states.get(el.closest('select')) ?? above;
    if (above === CLOSED) return CLOSED;
    if (el.checkVisibility({ visibilityProperty: true })) {
      if (name === 'details' && !el.open) return HIDDEN;
      return el.clientHeight === 0 && el.scrollHeight > 0 && getComputedStyle(el).overflowY !== 'visible' ? CLOSED : SHOWN;
    }
    const { display, visibility } = getComputedStyle(el);
    if (display === 'none') return CLOSED;
    if (visibility !== 'visible') return HIDDEN;
    return display === 'contents' ? above : CLOSED;
  };

  for (const el of document.querySelectorAll('*')) {
    const parent = el.parentElement;
    const above = states.get(parent) ?? SHOWN;
    // The HTML has what is in a noscript as text
    if (above === NOT_IN_HTML || parent?.localName === 'noscript') {
      states.set(el, NOT_IN_HTML);
      continue;
    }
    if (elements % 500 === 0 && ms() > maxMs) return { reason: 'time', ms: ms() };
    const state = stateOf(el, above);
    states.set(el, state);
    const isText = !['script', 'style', 'noscript', 'template'].includes(el.localName);
    if (isText && el.firstChild && (state === SHOWN) !== (above === SHOWN)) flips.push(elements);
    hasWords ||= state === SHOWN && isText && parent !== document.head && [...el.childNodes].some((node) => node.nodeType === 3 && /\S/.test(node.data));
    elements++;
  }
  // As a site does that sets its theme late (notion.com): the next capture may show it all
  return hasWords ? { elements, flips, ms: ms() } : { reason: 'nothing shown', ms: ms() };
}

/**
 * Has an HTMLRewriter put FLIPs into a page as the note says.
 *
 * @param {HTMLRewriter} rewriter
 * @param {{ elements: number, flips: number[] }} note
 * @returns {() => boolean} after the page went through: whether the note fits it
 */
export function markHidden(rewriter, { elements, flips }) {
  const at = new Set(flips);
  let count = 0;
  // The browser has these in a document of their own
  let inTemplate = false;
  rewriter.on('template *', { element() { inTemplate = true; } });
  rewriter.on('*', {
    element(el) {
      if (!inTemplate && at.has(count++)) {
        el.before(` ${FLIP} `);
        el.after(` ${FLIP} `);
      }
      inTemplate = false;
    },
  });
  return () => count === elements;
}

/** The text of a page without its FLIPs. */
export const withoutMarks = (text) => text.replace(FLIPS, '').trim();

/**
 * For each word of a text with FLIPs, whether it is hidden.
 *
 * @param {string} marked
 * @returns {boolean[]} in the order of withoutMarks(marked).split(' ')
 */
export function hiddenWords(marked) {
  const hidden = [];
  let isHidden = false;
  for (const word of marked.split(' ')) {
    if (word === FLIP) isHidden = !isHidden;
    else hidden.push(isHidden);
  }
  return hidden;
}
