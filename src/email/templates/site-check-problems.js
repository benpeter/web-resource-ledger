// tva
/*
 * site-check-problems.js -- Email template for the "Site check problems"
 * notification (sites PR 11).
 *
 * Sent when a site check left pages out (the cap per check or the quota), or
 * when the site's sitemap could not be read on three checks in a row. At most
 * once a month per site.
 *
 * Data: { host, problem: 'left_out'|'sitemap', leftOutCount, reasons,
 *         sitemapUrl, error, failures, siteUrl, unsubscribeUrl }
 *   reasons: [{ reason, count }] for left_out
 */

import { escapeHtml } from '../../verify-page.js';
import { emailLayout } from '../email-layout.js';
import { tokens } from '../email-tokens.js';

const { colors, fontSans } = tokens;

/**
 * The sentences of the email, shared by the HTML and the text part.
 * @returns {string[]}
 */
function paragraphs({ host, problem, leftOutCount, sitemapUrl, error, failures }) {
  if (problem === 'sitemap') {
    return [
      `The sitemap of ${host}, ${sitemapUrl}, could not be read on the last ${failures} checks.`,
      error ? `The last check said: ${error}` : '',
      'Until it can be read, checks find no new or edited pages. Pages your publish hook names are still captured. Check the sitemap address in the site settings.',
    ].filter(Boolean);
  }
  return [
    `${leftOutCount} ${leftOutCount === 1 ? 'page was' : 'pages were'} left out of the last check of ${host}.`,
    'The next check takes them if there is room: pages with no capture first, then the most recently edited. To take more at once, raise the captures per check in the site settings.',
  ];
}

/**
 * Render the site-check-problems email.
 *
 * @param {object} data  See the file comment
 * @returns {{ html: string, text: string, subject: string }}
 */
export function siteCheckProblemsEmail(data) {
  const { host, problem, reasons, siteUrl, unsubscribeUrl } = data;
  const subject = problem === 'sitemap'
    ? `The sitemap of ${host} could not be read`
    : `A check of ${host} left pages out`;
  const lines = paragraphs(data);
  const reasonList = problem === 'sitemap' ? [] : (Array.isArray(reasons) ? reasons : []);
  const safeSiteUrl = escapeHtml(siteUrl || '');

  const reasonRows = reasonList.map((r) => `
            <tr>
              <td style="padding:6px 0;font-size:14px;color:${colors.text};">${escapeHtml(r.reason)}</td>
              <td style="padding:6px 0;font-size:14px;color:${colors.text};text-align:right;width:60px;">${Number(r.count) || 0}</td>
            </tr>`).join('');

  const bodyHtml = `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
      <tr>
        <td style="background-color:${colors.warningBg};border-left:4px solid ${colors.warning};padding:20px 32px;">
          <h1 style="margin:0;font-family:${fontSans};font-size:18px;font-weight:700;color:${colors.warningText};line-height:1.2;">Site check problems</h1>
          <p style="margin:4px 0 0 0;font-family:${fontSans};font-size:14px;color:${colors.warningText};">${escapeHtml(host || '')}</p>
        </td>
      </tr>
    </table>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
      <tr>
        <td style="padding:24px 32px;font-family:${fontSans};font-size:14px;color:${colors.text};line-height:1.5;">
          ${lines.map((l) => `<p style="margin:0 0 16px 0;">${escapeHtml(l)}</p>`).join('')}
          ${reasonRows ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-bottom:24px;">${reasonRows}
          </table>` : ''}
          <table role="presentation" cellspacing="0" cellpadding="0" border="0">
            <tr>
              <td style="border-radius:4px;background-color:${colors.primary};">
                <a href="${safeSiteUrl}" style="display:inline-block;padding:12px 24px;font-family:${fontSans};font-size:14px;font-weight:600;color:${colors.primaryText};text-decoration:none;border-radius:4px;">Open the Site</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`;

  const html = emailLayout({ bodyHtml, unsubscribeUrl, preheaderText: lines[0] });

  const text = [
    'SITE CHECK PROBLEMS',
    '===================',
    '',
    `Site: ${host || ''}`,
    '',
    ...lines.flatMap((l) => [l, '']),
    ...(reasonList.length ? ['Left out because:', ...reasonList.map((r) => `  ${r.reason}: ${r.count}`), ''] : []),
    `Site: ${siteUrl || ''}`,
    'This email is sent at most once a month per site.',
    '',
    '---',
    `Unsubscribe from site check problems: ${unsubscribeUrl || ''}`,
  ].join('\n');

  return { html, text, subject };
}
