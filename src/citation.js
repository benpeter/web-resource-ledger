// tva
/**
 * A capture as a citation (phase 0370): the title of the page, its address, when
 * WRL captured it, where to check that, and the hash of the signed file.
 *
 * The verification page and the dashboard show the same words. The dashboard
 * takes the source of this function (ui-detail.js), so it uses nothing from
 * outside and has no named functions inside.
 *
 * - The time is in UTC, because a citation is read elsewhere.
 * - The title is the page's own text. In BibTeX some characters are commands, and a
 *   brace too many would end the entry.
 *
 * Tests: test/citation.test.js, test/citation-sync.test.js
 *
 * @param {{ id: string, title?: string | null, url: string, completedAt: string, fileHash: string, link: string }} capture
 *   fileHash: "sha256:<hex>" of the signed file; link: its verification page
 * @returns {{ text: string, bibtex: string, ris: string }}
 */
export function citation({ id, title, url, completedAt, fileHash, link }) {
  const day = new Date(completedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const when = `${day}, ${completedAt.slice(11, 19)} UTC by Web Resource Ledger`;
  const hash = `(SHA-256 of the signed file: ${fileHash.replace('sha256:', '')})`;
  // Half a character, which a script can put into a title, fits into no file
  const name = title ? title.toWellFormed() : url;
  const commands = { '\\': 'textbackslash', '{': 'textbraceleft', '}': 'textbraceright', '^': 'textasciicircum', '~': 'textasciitilde' };
  return {
    text: `${title ? `"${name}". ` : ''}${url} (captured ${when}). ${link} ${hash}`,
    bibtex: [
      `@misc{${id},`,
      `  title = {{${name.replace(/[\\{}^~&%$#_]/g, (c) => (commands[c] ? `\\${commands[c]}{}` : `\\${c}`))}}},`,
      `  url = {${url.replace(/[\\{}]/g, (c) => encodeURIComponent(c))}},`,
      `  urldate = {${completedAt.slice(0, 10)}},`,
      `  note = {Captured ${when}. \\url{${link}} ${hash}}`,
      '}',
      '',
    ].join('\n'),
    ris: [
      'TY  - ELEC',
      `ID  - ${id}`,
      `TI  - ${name}`,
      `UR  - ${url}`,
      `Y2  - ${completedAt.slice(0, 10).replaceAll('-', '/')}/`,
      `N1  - Captured ${when}. ${link} ${hash}`,
      'ER  - ',
      '',
    ].join('\r\n'),
  };
}
