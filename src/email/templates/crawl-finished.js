// tva
/*
 * crawl-finished.js -- Email template for the "Finished crawls" notification
 * (phase 0293): a crawl is done, WRL stopped it, or it waits for new captures.
 *
 * Data: { crawl, crawlUrl, unsubscribeUrl, wait }
 *   crawl: as GET /v1/crawls/{id} shows it
 *   wait: only for a crawl that waits, { limit, storage, monthly, paying, resetsAt, cost, billingUrl }.
 *     limit: what is used up, as text. storage: it is storage, not captures.
 *     monthly: it is the monthly limit the account has set for its bill.
 *     paying: the account has a payment method, so its limit is one of its own.
 *
 * Tests: test/crawl-emails.test.js
 */

import { escapeHtml } from '../../verify-page.js';
import { siteOf } from '../../host.js';
import { emailLayout } from '../email-layout.js';
import { tokens } from '../email-tokens.js';

const { colors, fontSans } = tokens;

/** What the pages are that a crawl left out, for one page and for more. */
const LEFT_OUT = {
  file_type: ['is an image or another file', 'are images or other files'],
  robots: ['is not allowed by robots.txt', 'are not allowed by robots.txt'],
  duplicate: ['is a redirect to a page in the list', 'are redirects to a page in the list'],
  action_link: ['is a sign-in, comment or shopping cart link', 'are sign-in, comment or shopping cart links'],
  query_limit: ['is one more variant of an address that has 50', 'are more variants of an address that has 50'],
  trap: ['has an address that looks endless', 'have addresses that look endless'],
  not_public: ['is not on the public web', 'are not on the public web'],
  unsafe: ['is listed as unsafe by Google Web Risk', 'are listed as unsafe by Google Web Risk'],
  host_limit: ['is on a host beyond the first 1,000', 'are on hosts beyond the first 1,000'],
  page_limit: ['is over the page limit', 'are over the page limit'],
  site_refused: ['is on a site that refused WRL', 'are on a site that refused WRL'],
  quota: ['was left when the crawl ended', 'were left when the crawl ended'],
  account: ['was left when the crawl ended', 'were left when the crawl ended'],
  time_limit: ['was left when the crawl ended', 'were left when the crawl ended'],
};

const number = (n) => n.toLocaleString('en-US');
const pages = (n) => `${number(n)} ${n === 1 ? 'page' : 'pages'}`;
const date = (iso, more = {}) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC', ...more });

/** Subject, sentences and links of a crawl that has ended. */
function ended(crawl, crawlUrl) {
  const site = siteOf(crawl.startUrls);
  const { captured, failed, leftOut } = crawl.counts;
  const reasons = Object.entries(crawl.leftOutReasons).sort((a, b) => b[1] - a[1]);
  const left = crawl.leftOutReasons[crawl.endReason] ?? 0;

  let subject = `Crawl of ${site} finished: ${pages(captured)} captured`;
  const more = [];
  if (crawl.endReason === 'page_limit') {
    subject = `Crawl of ${site} reached its limit of ${pages(crawl.maxPages)}`;
    more.push(`The crawl stopped at your limit of ${pages(crawl.maxPages)}. WRL found ${number(left)} more ${left === 1 ? 'page' : 'pages'}. You can capture ${left === 1 ? 'it' : 'them'} from the crawl's page.`);
  } else if (crawl.endReason === 'site_refused') {
    const { httpStatus } = crawl.hosts.findLast((host) => host.refused)?.refused ?? {};
    subject = `Crawl of ${site} stopped: the site refused WRL`;
    more.push(`The site refused 5 pages in a row, so WRL stopped. ${httpStatus ? `The last answer was HTTP ${httpStatus}.` : 'The last request got no answer.'}`);
  } else if (crawl.status === 'stopped') {
    subject = `Crawl of ${site} ended with ${pages(left)} left`;
    const missing = `${pages(left)} ${left === 1 ? 'was' : 'were'} not captured.`;
    more.push({
      quota: `The crawl waited 7 days for new captures. ${missing}`,
      time_limit: `A crawl can run for 7 days. ${missing}`,
      account: 'The crawl stopped because this account can\'t capture at the moment.',
    }[crawl.endReason]);
  }
  const closed = crawl.hosts.filter((host) => host.robots.startAllowed === false).map((host) => host.host);
  if (closed.length > 0) {
    more.push(`robots.txt of ${closed.length > 3 ? `${closed.length} sites` : closed.join(', ')} does not allow WRL to follow links there. Only the pages you named were captured.`);
  }

  return {
    title: crawl.status === 'stopped' ? 'Crawl stopped' : 'Crawl finished',
    subject,
    facts: [['Finished', `${date(crawl.finishedAt, { hour: '2-digit', minute: '2-digit' })} UTC`]],
    paragraphs: [
      [
        `WRL captured ${pages(captured)}.`,
        ...(failed > 0 ? [`${number(failed)} failed.`] : []),
        ...(leftOut > 0 ? [`${number(leftOut)} ${leftOut === 1 ? 'was' : 'were'} left out: ${reasons.map(([reason, n]) => `${number(n)} ${LEFT_OUT[reason][n === 1 ? 0 : 1]}`).join(', ')}.`] : []),
      ].join(' '),
      ...more,
    ],
    links: [
      ['All pages, with the reason for each page that is missing', crawlUrl],
      ...(crawl.verifyUrl ? [['Signed list of the captures, for anyone to check', crawl.verifyUrl]] : []),
    ],
    button: 'Open the Crawl',
  };
}

/** Subject, sentences and links of a crawl that waits. */
function waiting(crawl, crawlUrl, { limit, storage = false, monthly = false, paying, resetsAt, cost, billingUrl }) {
  const { captured, capturing, failed, queued } = crawl.counts;
  const started = captured + capturing + failed;
  const left = Math.min(queued, crawl.maxPages - started);
  // Below its limit a crawl can still find pages
  const known = started + left < crawl.maxPages && crawl.scope !== 'list' ? 'at least ' : '';
  const goesOn = Date.parse(resetsAt) < Date.parse(crawl.waitingUntil);
  // What the account can do so that the crawl goes on by itself
  const remedy = monthly ? ['a higher limit', 'Raise the limit'] : paying ? null : ['a payment method', 'Add a payment method'];
  const usedUp = monthly ? `The monthly limit of ${limit} is reached` : storage
    ? `The ${limit} of ${paying ? 'storage a month of this account' : 'free storage of this month'} are used up`
    : `The ${limit} ${paying ? 'captures a month of this account' : 'free captures of this month'} are used up`;
  const month = new Date(resetsAt).toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' });
  const next = goesOn
    ? `goes on when ${paying || storage ? 'a new month starts' : `the free captures of ${month} start`} on ${date(resetsAt)}.`
    : `waits until ${date(crawl.waitingUntil)} and then ends.`;

  return {
    title: 'Crawl is waiting',
    subject: `Crawl of ${siteOf(crawl.startUrls)} is waiting: ${number(captured)} of ${known}${pages(started + left)} captured`,
    facts: [],
    paragraphs: [
      `WRL captured ${pages(captured)}${capturing > 0 ? ` and is capturing ${number(capturing)} more` : ''}. ${usedUp}, and ${known}${pages(left)} ${left === 1 ? 'is' : 'are'} left.`,
      ...(remedy ? [`With ${remedy[0]} the crawl goes on by itself.`] : []),
      `${remedy ? 'Without one, it' : 'The crawl'} ${next} The pages captured so far stay in your account.`,
    ],
    ...(remedy ? { cost: [`The ${pages(left)} ${left === 1 ? 'costs' : 'cost'} about EUR ${cost.toFixed(2)}`, billingUrl, remedy[1]] } : {}),
    links: [['See the crawl', crawlUrl]],
    button: 'Open the Crawl',
  };
}

/**
 * Render the email about a crawl.
 * @param {object} data  See the file comment
 * @returns {{ html: string, text: string, subject: string }}
 */
export function crawlFinishedEmail({ crawl, crawlUrl, unsubscribeUrl, wait = null }) {
  const { title, subject, facts, paragraphs, cost, links, button } = wait ? waiting(crawl, crawlUrl, wait) : ended(crawl, crawlUrl);
  const about = [['Crawl', crawl.name ?? siteOf(crawl.startUrls)], ...facts];
  const good = crawl.status === 'complete';
  const [banner, line, bannerText] = good
    ? [colors.successBg, colors.success, colors.successText]
    : [colors.warningBg, colors.warning, colors.warningText];
  const p = (html) => `<p style="margin:0 0 16px 0;">${html}</p>`;
  const link = (label, url) => `<a href="${escapeHtml(url)}" style="color:${colors.info};">${escapeHtml(label)}</a>`;

  const bodyHtml = `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
      <tr>
        <td style="background-color:${banner};border-left:4px solid ${line};padding:20px 32px;">
          <h1 style="margin:0;font-family:${fontSans};font-size:18px;font-weight:700;color:${bannerText};line-height:1.2;">${title}</h1>
          ${about.map(([, value]) => `<p style="margin:4px 0 0 0;font-family:${fontSans};font-size:14px;color:${bannerText};">${escapeHtml(value)}</p>`).join('')}
        </td>
      </tr>
    </table>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
      <tr>
        <td style="padding:24px 32px;font-family:${fontSans};font-size:14px;color:${colors.text};line-height:1.5;">
          ${paragraphs.map((text) => p(escapeHtml(text))).join('')}${cost ? p(`${escapeHtml(cost[0])}. ${link(cost[2], cost[1])}`) : ''}
          <table role="presentation" cellspacing="0" cellpadding="0" border="0">
            <tr>
              <td style="border-radius:4px;background-color:${colors.primary};">
                <a href="${escapeHtml(crawlUrl)}" style="display:inline-block;padding:12px 24px;font-family:${fontSans};font-size:14px;font-weight:600;color:${colors.primaryText};text-decoration:none;border-radius:4px;">${button}</a>
              </td>
            </tr>
          </table>${links.slice(1).map(([label, url]) => `
          <p style="margin:16px 0 0 0;">${link(label, url)}</p>`).join('')}
        </td>
      </tr>
    </table>`;

  const html = emailLayout({ bodyHtml, unsubscribeUrl, preheaderText: paragraphs[0] });

  const lines = [...paragraphs];
  // In the text the price stands next to what it is for, with the address
  if (cost) lines[1] = `${lines[1]} ${cost[0]}: ${cost[1]}`;
  const text = [
    title.toUpperCase(),
    '='.repeat(title.length),
    '',
    ...about.map(([label, value]) => `${label}: ${value}`),
    '',
    ...lines.flatMap((l) => [l, '']),
    ...links.map(([label, url]) => `${label}: ${url}`),
    '',
    '---',
    `Unsubscribe from crawl emails: ${unsubscribeUrl || ''}`,
  ].join('\n');

  return { html, text, subject };
}
