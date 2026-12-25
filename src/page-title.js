// tva
/*
 * page-title.js -- the title of a captured page (phase 0322), kept with the
 * capture so that a list can say what a page is without reading its HTML.
 */

import { decodeEntities } from './html-entities.js';

/** The stored title of a capture in SQL, NULL for one that a security check holds back. table: its name or alias in the query */
export const titleSql = (table = 'captures') => `IIF(${table}.quarantined = 1, NULL, json_extract(${table}.render, '$.title'))`;

const MAX_LENGTH = 300;
// Control characters, and those that change the direction of the text around them
const UNWANTED = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/**
 * The text of the title element in the head, on one line and up to 300
 * characters. A drawing in the body can have a title of its own, which is not
 * that of the page.
 *
 * @param {string | undefined} html  As the browser wrote it, so '<' in a title is '&lt;'
 * @returns {string | null}
 */
export function pageTitle(html) {
  if (!html) return null;
  const body = html.search(/<body[\s>]/i);
  const match = (body === -1 ? html : html.slice(0, body)).match(/<title(?:\s[^>]*)?>([^<]*)<\/title>/i);
  if (!match) return null;
  const title = [...decodeEntities(match[1]).replace(/\s+/g, ' ').replace(UNWANTED, '').trim()];
  return (title.length > MAX_LENGTH ? `${title.slice(0, MAX_LENGTH - 1).join('')}…` : title.join('')) || null;
}
