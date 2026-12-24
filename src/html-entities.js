// tva
/*
 * html-entities.js -- decodes the character references WRL needs to read.
 *
 * Shared by the page text of change detection, the links of a captured page
 * and sitemaps. The text hash rule in site/content/sites.md names exactly
 * these references, so a change here is a change of that rule.
 */

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/**
 * &amp; &lt; &gt; &quot; &apos; &nbsp; and numeric references decoded; any
 * other reference stays as it is.
 *
 * @param {string} text
 * @returns {string}
 */
export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (match, ref) => {
    if (ref[0] === '#') {
      const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[ref.toLowerCase()] ?? match;
  });
}
