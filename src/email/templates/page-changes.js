// tva
/*
 * page-changes.js -- Email template for page changes (phase 0311): one page, several
 * pages, or the summary of a day or a week.
 *
 * The email is a list of blocks. The text part and the HTML part are both made from
 * it, so they say the same.
 *
 * Data (src/change-emails.js):
 *   summary   { from, to, week } for the summary of a day or a week, else null
 *     week    What WRL looked at in the week, from src/checked-pages.js: { checked, firstTime,
 *             changed, silent }, silent as [{ scope, target, name }]. Null for a day
 *   notCompared   For a summary: { total, pages: [{ url, reason }] }
 *   sections  [{ scope, name, run, from, to, pages, added, gone, runUrl }], for a summary one per
 *             schedule and site
 *     run     { startedAt, captured } when all changes are from one run, else null
 *     pages   [{ url, times, kind, httpStatus, previousStatus, addedWords, removedWords, places,
 *                placeCount, hiddenOnly, isFile, window, sameTextAs, changesEachTime, capturedAt,
 *                comparedAt, compareUrl, verifyUrl, settingsUrl }]. window: '390 x 844', '' for the
 *             usual one. places: [{ before, after, hidden }], the first ones of placeCount.
 *             hiddenOnly: only text that the page hides has changed
 *     added, gone   New and gone pages of a crawl: { total, pages: [{ url, httpStatus }] }, or null.
 *             httpStatus of a gone page: null when no link leads to it any more
 *     runUrl  The crawl with these pages
 *   changedCount, moreUrl   All pages that changed, and where to see those that are not listed
 *   pageCount   The same with the new and gone pages
 *   settingsUrl, unsubscribeUrl
 */

import { escapeHtml } from '../../verify-page.js';
import { ONLY_HIDDEN } from '../../hidden-text.js';
import { emailLayout } from '../email-layout.js';
import { tokens } from '../email-tokens.js';

const { colors, fontSans } = tokens;
const LABEL_CHARS = 80;
const SETTINGS_LISTED = 20;
const SCOPES = { schedule: 'Schedule', site: 'Site' };

const count = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;

/** '26 Dec 2026, 09:00 UTC' */
function dateTime(iso) {
  const [, day, month, year, time] = new Date(iso).toUTCString().split(' ');
  return `${Number(day)} ${month} ${year}, ${time.slice(0, 5)} UTC`;
}

/** The address without https://, for the subject */
function label(url) {
  const short = url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  return short.length > LABEL_CHARS ? `${short.slice(0, LABEL_CHARS)}…` : short;
}

const address = ({ url, times }) => (times > 1 ? `${url} (changed ${times} times)` : url);

/** What changed on a page, one sentence per line. */
function statements(page) {
  if (page.kind === 'error') {
    return [`The page now answers HTTP ${page.httpStatus}.${page.previousStatus ? ` Before, it answered HTTP ${page.previousStatus}.` : ''}`];
  }
  const lines = [];
  if (page.kind === 'back') lines.push(`The page is back.${page.httpStatus ? ` It answers HTTP ${page.httpStatus} again.` : ''}`);
  if (page.sameTextAs) lines.push(`The page has the text of ${dateTime(page.sameTextAs)} again.`);
  else if (page.addedWords === null) lines.push(page.isFile ? 'The file changed.' : 'The page is too long to show the difference here.');
  if (page.hiddenOnly) lines.push(ONLY_HIDDEN);
  return lines;
}

const difference = ({ addedWords, removedWords }) => (addedWords || removedWords
  ? `${count(addedWords, 'word')} added, ${count(removedWords, 'word')} removed` : null);

/** The lines for each place that differs, and for those that are not shown. */
const placeLines = ({ places, placeCount, hiddenOnly }) => [
  ...places.map(({ before, after, hidden }) => [...(hidden && !hiddenOnly ? ['Hidden on the page:'] : []), `Before: ${before || '(no text)'}`, `Now:    ${after || '(no text)'}`]),
  ...(placeCount > places.length ? [[`And ${count(placeCount - places.length, 'more place')}`]] : []),
];
const excerpts = (page) => placeLines(page).flat();

const ignoreLink = (page) => (page.changesEachTime
  ? [{ text: 'Changed in each of the last 5 captures. You can ignore a part of this page or mute it', url: page.settingsUrl }] : []);

/** Email A: one page */
function singlePage({ settingsUrl, sections: [{ scope, name, pages: [page] }] }) {
  const words = difference(page);
  return {
    subject: { error: `${label(page.url)} now answers HTTP ${page.httpStatus}`, back: `${label(page.url)} is back` }[page.kind] ?? `${label(page.url)} changed${page.hiddenOnly ? ', only in hidden text' : ''}`,
    preheader: page.hiddenOnly ? ONLY_HIDDEN : words ?? statements(page)[0],
    blocks: [
      { title: 'Page changed' },
      {
        lines: [
          `Page: ${address(page)}`,
          `New capture: ${dateTime(page.capturedAt)}`,
          ...(page.window ? [`Window: ${page.window}`] : []),
          ...(page.comparedAt ? [`Compared with: the capture of ${dateTime(page.comparedAt)}`] : []),
          ...statements(page),
          ...(words ? [`Difference: ${words}`] : []),
        ],
        links: ignoreLink(page),
      },
      ...placeLines(page).map((lines) => ({ lines })),
      { links: [{ text: 'Compare the two captures', button: 'Compare the captures', url: page.compareUrl }, { text: 'Verify the new capture', url: page.verifyUrl }] },
      {
        lines: [`You turned on change emails for ${{ schedule: `the schedule "${name}"`, site: `the site ${name}` }[scope] ?? 'this page'}.`],
        links: [{ text: 'Change or stop them', url: settingsUrl }],
      },
    ],
  };
}

const pageBlock = (page) => {
  const words = difference(page);
  return {
    head: address(page),
    lines: [...(page.window ? [`Window: ${page.window}`] : []), ...statements(page), ...(words ? [words] : []), ...excerpts(page)],
    links: [...ignoreLink(page), { text: 'Compare', page: label(page.url), url: page.compareUrl }],
  };
};

/** The new and the gone pages of a crawl: their addresses, and where to see the rest. */
function foundBlocks({ added, gone, runUrl }) {
  const list = (head, found, kind, line) => {
    if (!found) return [];
    const more = found.total - found.pages.length;
    return [{ head, lines: found.pages.map(line), links: more > 0 ? [{ text: `And ${count(more, `more ${kind} page`)}`, url: runUrl }] : [] }];
  };
  return [
    ...list('New pages:', added, 'new', ({ url }) => url),
    ...list('Gone:', gone, 'gone', ({ url, httpStatus }) => `${url} (${httpStatus ? `answers HTTP ${httpStatus}` : 'no link leads to it any more'})`),
  ];
}

function morePages({ sections, changedCount, moreUrl }) {
  const more = changedCount - sections.reduce((n, { pages }) => n + pages.length, 0);
  return more > 0 ? [{ links: [{ text: `And ${count(more, 'more page')}`, url: moreUrl }] }] : [];
}

/** '4 changed, 2 new, 1 gone', or '2 new pages' when there is one kind */
function foundTitle(changed, added, gone) {
  const kinds = [[changed, 'changed', `${count(changed, 'page')} changed`], [added?.total ?? 0, 'new', count(added?.total ?? 0, 'new page')], [gone?.total ?? 0, 'gone', `${count(gone?.total ?? 0, 'page')} gone`]]
    .filter(([n]) => n > 0);
  return kinds.length === 1 ? kinds[0][2] : kinds.map(([n, word]) => `${n.toLocaleString('en-US')} ${word}`).join(', ');
}

/** Email B: several pages of one schedule or site, and the new and gone pages of a crawl */
function severalPages(data) {
  const { settingsUrl, changedCount, sections: [section] } = data;
  const { scope, name, run, from, to, pages, added, gone, runUrl } = section;
  const title = foundTitle(changedCount, added, gone);
  const [first, last] = [dateTime(from), dateTime(to)];
  return {
    subject: added || gone ? `${name}: ${title}` : `${title}: ${name}`,
    preheader: [...pages, ...(added?.pages ?? []), ...(gone?.pages ?? [])].slice(0, 3).map(({ url }) => label(url)).join(', '),
    blocks: [
      { title },
      {
        lines: [
          `${SCOPES[scope]}: ${name}`,
          run ? `Run: ${dateTime(run.startedAt)}, ${count(run.captured, 'page')} captured` : `Captured: ${first === last ? first : `${first} to ${last}`}`,
        ],
      },
      ...pages.map(pageBlock),
      ...morePages(data),
      ...foundBlocks(section),
      ...(runUrl ? [{ links: [{ text: 'See the run', url: runUrl }] }] : []),
      { lines: [`You turned on change emails for this ${scope}.`], links: [{ text: 'Change or stop them', url: settingsUrl }] },
    ],
  };
}

const listedBlock = (head, lines, more, word) => (lines.length > 0
  ? [{ head, lines: [...lines, ...(more > 0 ? [`And ${count(more, `more ${word}`)}`] : [])] }] : []);

/** What WRL looked at in a week: '15 pages checked, nothing changed' */
function weekLines({ summary: { week: { checked, firstTime, changed: textChanged } }, notCompared, changedCount, sections }) {
  const sum = (kind) => sections.reduce((n, section) => n + (section[kind]?.total ?? 0), 0);
  const kinds = [[changedCount, 'changed'], [sum('added'), 'new'], [sum('gone'), 'gone']].filter(([n]) => n > 0)
    .map(([n, word]) => `${n.toLocaleString('en-US')} ${word}`);
  const quiet = textChanged > 0 ? 'nothing changed that your settings report' : 'nothing changed';
  const lines = [];
  if (checked > 0 || kinds.length > 0) lines.push(`${count(Math.max(checked, changedCount), 'page')} checked, ${kinds.join(', ') || quiet}`);
  if (firstTime > 0) lines.push(`${count(firstTime, 'page')} captured for the first time. WRL compares ${firstTime === 1 ? 'it' : 'them'} from the next capture on.`);
  if (lines.length === 0 && notCompared.total === 0) lines.push('No page was captured.');
  return lines;
}

function weekSubject({ summary: { to, week }, pageCount, notCompared }) {
  const time = `in the week to ${dateTime(to).split(',')[0]}`;
  if (pageCount > 0) return `Page changes ${time}: ${count(pageCount, 'page')}`;
  if (week.checked + week.firstTime > 0) return `No page changes ${time}${notCompared.total > 0 ? `, ${count(notCompared.total, 'page')} not compared` : ''}`;
  return `No ${notCompared.total > 0 ? 'page compared' : 'captures'} ${time}`;
}

/** Email C: the summary of a day or a week */
function periodSummary(data) {
  const { summary: { from, to, week }, settingsUrl, pageCount, sections, notCompared } = data;
  const looked = week ? weekLines(data) : [];
  const silent = (week?.silent ?? []).map(({ scope, target, name }) => `${SCOPES[scope] ?? 'Page'}: ${name ?? target}`);
  const named = sections.flatMap(({ pages, added, gone }) => [...pages, ...(added?.pages ?? []), ...(gone?.pages ?? [])]).slice(0, 3).map(({ url }) => label(url));
  return {
    subject: week ? weekSubject(data) : `Page changes on ${dateTime(to).split(',')[0]}: ${count(pageCount, 'page')}`,
    preheader: named.join(', ') || looked[0] || 'See which pages WRL could not compare, and why',
    blocks: [
      { title: 'Page changes' },
      { lines: [`From ${dateTime(from)} to ${dateTime(to)}`, ...looked] },
      ...sections.flatMap((section) => [
        { heading: SCOPES[section.scope] ? `${SCOPES[section.scope]}: ${section.name}` : 'Single pages' }, ...section.pages.map(pageBlock), ...foundBlocks(section),
      ]),
      ...morePages(data),
      ...listedBlock('Not compared:', notCompared.pages.map(({ url, reason }) => `${url}: ${reason}`), notCompared.total - notCompared.pages.length, 'page'),
      ...listedBlock('Nothing captured:', silent.slice(0, SETTINGS_LISTED), silent.length - SETTINGS_LISTED, 'setting'),
      {
        lines: [week ? 'You get this email every Monday, also when nothing changed.' : 'You get this summary once a day, on days with changes.'],
        links: [{ text: 'Change or stop it', url: settingsUrl }],
      },
    ],
  };
}

function toText({ title, heading, head, lines = [], links = [] }) {
  if (title) return [title.toUpperCase(), '='.repeat(title.length), ''];
  if (heading) return [heading.toUpperCase(), '-'.repeat(heading.length)];
  const out = [...lines, ...links.map(({ text, url }) => `${text}: ${url}`)];
  if (head) return [head, ...out.map((line) => `  ${line}`), ''];
  return out.length > 0 ? [...out, ''] : [];
}

const paragraph = (html) => `<p style="margin:0 0 16px 0;overflow-wrap:anywhere;">${html}</p>`;
const linkStyle = `color:${colors.info};text-decoration:underline;`;

/** headTag: the heading of a page, h3 below the heading of a schedule or site */
function toHtml({ title, heading, head, lines = [], links = [] }, headTag) {
  if (title) return '';
  if (heading) return `<h2 style="margin:24px 0 8px 0;font-size:15px;font-weight:700;">${escapeHtml(heading)}</h2>`;
  const rows = [
    ...lines.map(escapeHtml),
    ...links.filter(({ button }) => !button).map(({ text, page, url }) => `<a href="${escapeHtml(url)}" style="${linkStyle}">${escapeHtml(page ? `${text} ${page}` : text)}</a>`),
  ];
  const buttons = links.filter(({ button }) => button).map(({ button, url }) => `
          <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin-bottom:16px;">
            <tr>
              <td style="border-radius:4px;background-color:${colors.primary};">
                <a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 24px;font-family:${fontSans};font-size:14px;font-weight:600;color:${colors.primaryText};text-decoration:none;border-radius:4px;">${escapeHtml(button)}</a>
              </td>
            </tr>
          </table>`);
  const top = head ? `<${headTag} style="margin:0;padding:12px 0 0 0;border-top:1px solid ${colors.borderSubtle};font-size:14px;font-weight:700;overflow-wrap:anywhere;">${escapeHtml(head)}</${headTag}>` : '';
  return top + buttons.join('') + (rows.length > 0 ? paragraph(rows.join('<br>')) : '');
}

/**
 * Render the email about page changes.
 *
 * @param {object} data  See the file comment
 * @returns {{ html: string, text: string, subject: string }}
 */
export function pageChangesEmail(data) {
  const { subject, preheader, blocks } = data.summary ? periodSummary(data) : data.pageCount === 1 && data.changedCount === 1 ? singlePage(data) : severalPages(data);

  const headTag = blocks.some(({ heading }) => heading) ? 'h3' : 'h2';
  const bodyHtml = `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
      <tr>
        <td style="background-color:${colors.infoBg};border-left:4px solid ${colors.info};padding:20px 32px;">
          <h1 style="margin:0;font-family:${fontSans};font-size:18px;font-weight:700;color:${colors.infoText};line-height:1.2;">${escapeHtml(blocks[0].title)}</h1>
        </td>
      </tr>
    </table>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
      <tr>
        <td style="padding:24px 32px;font-family:${fontSans};font-size:14px;color:${colors.text};line-height:1.5;">
          ${blocks.map((block) => toHtml(block, headTag)).join('')}
        </td>
      </tr>
    </table>`;

  return {
    subject,
    html: emailLayout({ bodyHtml, unsubscribeUrl: data.unsubscribeUrl, preheaderText: preheader }),
    text: [...blocks.flatMap(toText), '---', `Unsubscribe from all page change emails: ${data.unsubscribeUrl}`].join('\n'),
  };
}
