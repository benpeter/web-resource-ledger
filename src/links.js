// tva
/*
 * links.js -- the links of a captured page, for crawls (spec section 3.3).
 *
 * Reads the rendered HTML a capture stored in R2, so links a script added are
 * in it, the site gets no second request, and anyone can check them in the
 * signed bundle. Links inside shadow DOM and behind click handlers are not in
 * that HTML.
 *
 * Tests: test/links.test.js
 */

import { decodeEntities } from './html-entities.js';

export const MAX_LINKS_PER_PAGE = 5000;
// The longest URL WRL captures (url-validation.js)
const MAX_URL_CHARS = 2048;
// Longer attribute values are not decoded: mostly data: URIs. &#x00000026; for
// one character still leaves room for a URL of MAX_URL_CHARS.
const MAX_ATTRIBUTE_CHARS = 16 * 1024;

/**
 * The http and https addresses a page links to, each once, without their
 * fragments, in the order of the page. At most MAX_LINKS_PER_PAGE.
 *
 * @param {Response} response  the page's HTML
 * @param {string} baseUrl  the address the page ended at
 * @returns {Promise<string[]>}
 */
export async function extractLinks(response, baseUrl) {
  let base = null;
  // As written in the page: the base element can come after the first links
  const written = new Set();
  const collect = (attribute) => ({
    element(el) {
      if (written.size >= MAX_LINKS_PER_PAGE) return;
      const value = readAddress(el.getAttribute(attribute));
      if (value) written.add(value);
    },
  });
  const rewriter = new HTMLRewriter()
    .on('base[href]', {
      element(el) {
        base ??= readAddress(el.getAttribute('href'));
      },
    })
    .on('a[href]', collect('href'))
    .on('area[href]', collect('href'))
    .on('frame[src]', collect('src'))
    .on('iframe[src]', collect('src'));
  // The rewriter reads as its output is read, and the output is not needed
  await rewriter.transform(response).body?.pipeTo(new WritableStream());

  const start = base && isWebUrl(base, baseUrl) ? new URL(base, baseUrl).href : baseUrl;
  const links = new Set();
  for (const value of written) {
    if (!isWebUrl(value, start)) continue;
    const url = new URL(value, start);
    if (url.username || url.password) continue;
    if (url.href.length <= MAX_URL_CHARS) links.add(url.href);
  }
  return [...links];
}

/** An address as an attribute has it, decoded and without its fragment, or '' when there is none to follow. */
function readAddress(attribute) {
  if (!attribute || attribute.length > MAX_ATTRIBUTE_CHARS) return '';
  const value = decodeEntities(attribute).trim();
  const hash = value.indexOf('#');
  const address = hash === -1 ? value : value.slice(0, hash);
  return address.length > MAX_URL_CHARS ? '' : address;
}

function isWebUrl(value, base) {
  if (!URL.canParse(value, base)) return false;
  const { protocol } = new URL(value, base);
  return protocol === 'http:' || protocol === 'https:';
}
