// tva
/*
 * page-version.js -- which captures of a page can be compared (phase 0350).
 *
 * Text is compared only between captures in a window of the same size, because
 * many pages have other words on a phone. A capture on which the site refused
 * WRL, or showed only a login form, says nothing about the page: it is no version
 * of it and nothing is compared with it. An answer such as 404 or 500 does count.
 *
 * SQL for the captures table; `alias` is its name in the query.
 *
 * Tests: test/same-window.test.js
 */

import { DEFAULT_VIEWPORT } from './viewport.js';
import { REFUSED_STATUS } from './site-refusal.js';
import { PARTIAL_REASONS } from './capture-warnings.js';

/** The window WRL uses unless a capture asks for another, as windowSql has it. */
export const USUAL_WINDOW = `${DEFAULT_VIEWPORT.width}x${DEFAULT_VIEWPORT.height}`;

const column = (alias, name) => (alias ? `${alias}.${name}` : name);

/** The window of a capture as '390x844'. Captures without one on record ran in the usual window. */
export const windowSql = (alias) => {
  const side = (name) => `json_extract(${column(alias, 'capture_settings')}, '$.viewport.${name}')`;
  return `COALESCE(${side('width')} || 'x' || ${side('height')}, '${USUAL_WINDOW}')`;
};

/** 1 for a complete capture that shows the page, else 0. */
export const showsPageSql = (alias) => {
  const render = column(alias, 'render');
  return `(${column(alias, 'status')} = 'complete'
    AND COALESCE(CAST(json_extract(${render}, '$.httpStatus') AS INTEGER), 200) NOT IN (${[...REFUSED_STATUS].join(', ')})
    AND COALESCE(json_extract(${render}, '$.loginWall'), '') != 'form')`;
};

/**
 * 1 for a capture with the whole text of the page, else 0. The text of a partial one may be
 * cut off, unless it is partial only because the screenshot has a blank part (phase 0329).
 */
export const wholeTextSql = (alias) => {
  const render = column(alias, 'render');
  const onlyBlank = PARTIAL_REASONS.map((reason) => `AND COALESCE(json_extract(${render}, '$.${reason}'), 0) = 0`).join(' ');
  return `(${column(alias, 'render_quality')} IS NOT 'partial' OR (json_extract(${render}, '$.screenshotBlank') IS NOT NULL ${onlyBlank}))`;
};

/** '390x844' as { width, height }. */
export function windowSize(text) {
  const [width, height] = text.split('x').map(Number);
  return { width, height };
}

/** '390 x 844', or '' for the usual window. */
export function unusualWindow({ width, height } = DEFAULT_VIEWPORT) {
  return width === DEFAULT_VIEWPORT.width && height === DEFAULT_VIEWPORT.height ? '' : `${width} x ${height}`;
}
