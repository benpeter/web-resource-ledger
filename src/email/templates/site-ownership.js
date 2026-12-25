// tva
/*
 * site-ownership.js -- Email template for the "Site ownership" notification
 * (sites PR 16).
 *
 * Two emails: a 30-day ownership check that counted a miss (check 1 or 2 of
 * 3), and the third miss that ended the verification. Texts from the public
 * history copy (section 7), without the clauses about a public history, which
 * doesn't exist yet.
 *
 * Data: { host, kind: 'failed'|'ended', check, checkedAt, nextCheckAt,
 *         results: [{ method, reason, detail, afterDays }], fileUrl, dnsName,
 *         siteUrl, unsubscribeUrl }
 *   afterDays: on the result that counted because the site gave no answer
 *   for that many days
 */

import { escapeHtml } from '../../verify-page.js';
import { emailLayout } from '../email-layout.js';
import { tokens } from '../email-tokens.js';

const { colors, fontSans } = tokens;

function day(iso) {
  return iso ? new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }) : '';
}

/** What WRL saw at one place, in the third person. */
export function reasonSentence(r, { host, fileUrl, dnsName }) {
  const days = r.afterDays ? ` for ${r.afterDays} days` : '';
  const status = (/HTTP (\d{3})/.exec(r.detail ?? '') ?? [])[1];
  switch (`${r.method}:${r.reason}`) {
    case 'file:not_found':
    case 'file:http_status': return status ? `${fileUrl} answered with HTTP ${status}.` : r.detail;
    case 'file:no_token': return `${fileUrl} is there, but the token is not in it.`;
    case 'file:html_page': return `${fileUrl} answered with a web page, not with the file.`;
    case 'file:too_large': return `${fileUrl} is larger than 64 KB.`;
    case 'file:redirect_other_host': return r.detail;
    case 'file:unreachable': return `WRL could not reach ${host}${days}. The last try said: ${r.detail}`;
    case 'file:blocked': return `${host} refused WRL's requests${days}${status ? ` (HTTP ${status})` : ''}.`;
    case 'dns:no_record': return `There is no TXT record at ${dnsName}.`;
    case 'dns:no_token': return `The TXT record at ${dnsName} has another value.`;
    case 'dns:dns_error': return `The DNS lookup for ${dnsName} failed${days}.`;
    default: return r.detail ?? r.reason;
  }
}

function content(data) {
  const { host, kind, check, checkedAt, nextCheckAt, results } = data;
  if (kind === 'ended') {
    return {
      subject: `Ownership verification of ${host} has ended`,
      heading: 'Ownership verification ended',
      paragraphs: [
        `The ownership token was missing on three checks in a row, the last on ${day(checkedAt)}, so WRL no longer treats your account as the owner of ${host}.`,
        'Your captures are untouched. To verify again, put the file or the DNS record in place and check in the site\'s settings.',
      ],
      lines: [],
    };
  }
  return {
    subject: `WRL did not find the ownership token on ${host} (check ${check} of 3)`,
    heading: 'Ownership check failed',
    paragraphs: [
      `On ${day(checkedAt)} WRL looked for your ownership token on ${host} and did not find it.`,
      check >= 2
        ? `WRL looks once more on ${day(nextCheckAt)}. If the token is still missing then, verification ends.`
        : `WRL looks again on ${day(nextCheckAt)}. When the token is missing on three checks in a row, verification ends.`,
      'Put the file or the DNS record back, then choose "Check now" in the site\'s settings. A check that finds the token sets the count back to zero.',
    ],
    lines: (results ?? []).map((r) => `${r.method === 'dns' ? 'DNS record' : 'File'}: ${reasonSentence(r, data)}`),
  };
}

/**
 * Render the site-ownership email.
 * @param {object} data  See the file comment
 * @returns {{ html: string, text: string, subject: string }}
 */
export function siteOwnershipEmail(data) {
  const { host, siteUrl, unsubscribeUrl } = data;
  const { subject, heading, paragraphs, lines } = content(data);
  const [first, ...rest] = paragraphs;
  const safeSiteUrl = escapeHtml(siteUrl || '');
  const p = (t) => `<p style="margin:0 0 16px 0;">${escapeHtml(t)}</p>`;

  const bodyHtml = `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
      <tr>
        <td style="background-color:${colors.warningBg};border-left:4px solid ${colors.warning};padding:20px 32px;">
          <h1 style="margin:0;font-family:${fontSans};font-size:18px;font-weight:700;color:${colors.warningText};line-height:1.2;">${escapeHtml(heading)}</h1>
          <p style="margin:4px 0 0 0;font-family:${fontSans};font-size:14px;color:${colors.warningText};">${escapeHtml(host || '')}</p>
        </td>
      </tr>
    </table>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
      <tr>
        <td style="padding:24px 32px;font-family:${fontSans};font-size:14px;color:${colors.text};line-height:1.5;">
          ${p(first)}
          ${lines.map(p).join('')}
          ${rest.map(p).join('')}
          <table role="presentation" cellspacing="0" cellpadding="0" border="0">
            <tr>
              <td style="border-radius:4px;background-color:${colors.primary};">
                <a href="${safeSiteUrl}" style="display:inline-block;padding:12px 24px;font-family:${fontSans};font-size:14px;font-weight:600;color:${colors.primaryText};text-decoration:none;border-radius:4px;">Open the Site Settings</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`;

  const html = emailLayout({ bodyHtml, unsubscribeUrl, preheaderText: first });

  const title = heading.toUpperCase();
  const text = [
    title,
    '='.repeat(title.length),
    '',
    `Site: ${host || ''}`,
    '',
    first,
    '',
    ...lines.flatMap((l) => [l, '']),
    ...rest.flatMap((l) => [l, '']),
    `Site settings: ${siteUrl || ''}`,
    '',
    '---',
    `Unsubscribe from site ownership emails: ${unsubscribeUrl || ''}`,
  ].join('\n');

  return { html, text, subject };
}
