// tva
/**
 * An address for people to read (phase 0322): letters and digits of other
 * scripts as they are, '/wiki/Ледокол' for '/wiki/%D0%9B%D0%B5...'. For showing
 * only. Links, files and signed data keep the exact address.
 *
 * - Everything else stays percent-encoded: characters that mean something in an
 *   address, spaces, signs that look like a slash, and characters that cannot
 *   be seen or turn the text around.
 * - A host is not touched, so one in other letters stays 'xn--...' and cannot
 *   pass for another.
 *
 * The dashboard takes the source of this function (ui-submit.js), so it uses
 * nothing from outside.
 *
 * @param {string} url
 * @returns {string}
 */
export function readableUrl(url) {
  return String(url).replace(/(?:%[89a-f][0-9a-f])+/gi, function (run) {
    let text;
    try {
      text = decodeURIComponent(run);
    } catch (error) {
      if (error instanceof URIError) return run; // bytes that are not UTF-8
      throw error;
    }
    return text.replace(/[^\p{L}\p{M}\p{N}]|\p{Default_Ignorable_Code_Point}/gu, encodeURIComponent);
  });
}
