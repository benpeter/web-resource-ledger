// tva
/*
 * site-first-run.js -- Email template for the "First run of a site"
 * notification (sites PR 19).
 *
 * Sent once when the first run of a site is done: none of its captures is
 * pending any more, or 24 hours have passed.
 *
 * Data: { host, started, captured, failed, unfinished, siteUrl, unsubscribeUrl }
 */

import { escapeHtml } from '../../verify-page.js';
import { emailLayout } from '../email-layout.js';
import { tokens } from '../email-tokens.js';

const { colors, fontSans } = tokens;

function paragraphs({ host, started, captured, failed, unfinished }) {
  const out = [
    `WRL finished the first run of ${host}: ${captured} of ${started} ${started === 1 ? 'page is' : 'pages are'} captured, ${failed} failed.`,
  ];
  if (unfinished > 0) out.push(`${unfinished} had not finished after 24 hours.`);
  if (failed > 0 || unfinished > 0) {
    out.push('The pages without a capture are listed under Needs attention on the site\'s page. A later check captures them again, or capture them from there.');
  }
  out.push('What comes next depends on the settings of the site: the daily check captures new pages and those the sitemap dates later than their last capture, and a call of the publish hook the pages it names.');
  return out;
}

/**
 * Render the site-first-run email.
 * @param {object} data  See the file comment
 * @returns {{ html: string, text: string, subject: string }}
 */
export function siteFirstRunEmail(data) {
  const { host, started, captured, siteUrl, unsubscribeUrl } = data;
  const subject = `Your record of ${host}: ${captured} of ${started} ${started === 1 ? 'page' : 'pages'} captured`;
  const lines = paragraphs(data);
  const safeSiteUrl = escapeHtml(siteUrl || '');

  const bodyHtml = `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
      <tr>
        <td style="background-color:${colors.successBg};border-left:4px solid ${colors.success};padding:20px 32px;">
          <h1 style="margin:0;font-family:${fontSans};font-size:18px;font-weight:700;color:${colors.successText};line-height:1.2;">First run done</h1>
          <p style="margin:4px 0 0 0;font-family:${fontSans};font-size:14px;color:${colors.successText};">${escapeHtml(host || '')}</p>
        </td>
      </tr>
    </table>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
      <tr>
        <td style="padding:24px 32px;font-family:${fontSans};font-size:14px;color:${colors.text};line-height:1.5;">
          ${lines.map((l) => `<p style="margin:0 0 16px 0;">${escapeHtml(l)}</p>`).join('')}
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
    'FIRST RUN DONE',
    '==============',
    '',
    `Site: ${host || ''}`,
    '',
    ...lines.flatMap((l) => [l, '']),
    `Site: ${siteUrl || ''}`,
    '',
    '---',
    `Unsubscribe from first-run emails: ${unsubscribeUrl || ''}`,
  ].join('\n');

  return { html, text, subject };
}
