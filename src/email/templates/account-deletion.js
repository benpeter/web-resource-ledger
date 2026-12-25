// tva
/*
 * account-deletion.js -- The two emails about the end of an account (phase 0356):
 * its owner asked for the deletion, and 30 days later it is done.
 *
 * TRANSACTIONAL: no unsubscribe link.
 *
 * Tests: test/leave-wrl.test.js
 */

import { escapeHtml } from '../../verify-page.js';
import { emailLayout } from '../email-layout.js';
import { tokens } from '../email-tokens.js';

const { colors, fontSans } = tokens;

const CHECK_URL = 'https://docs.webresourceledger.com/verification/';
const SUPPORT = 'hello@webresourceledger.com';

const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const time = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });

/**
 * The deletion was requested.
 *
 * @param {{ name: string, deletionRequestedAt: string, deletesAt: string, settingsUrl: string }} data
 *   name: the GitHub username or the address of the email sign-in
 * @returns {{ html: string, text: string, subject: string }}
 */
export function accountDeletionEmail({ name, deletionRequestedAt, deletesAt, settingsUrl }) {
  return render({
    title: 'Your account will be deleted',
    subject: `Your WRL account will be deleted on ${day(deletesAt)}`,
    paragraphs: [
      `On ${day(deletionRequestedAt)} at ${time(deletionRequestedAt)} UTC, someone who is signed in to the WRL account ${name} asked to delete it.`,
      `WRL deletes the account on ${day(deletesAt)}, with all captures, cases, file records and API keys. Until then it makes no new captures, and you can sign in and download everything.`,
      'To keep the account, sign in before that day and choose "Keep account". Do the same if it was not you who asked.',
    ],
    button: ['Open Settings', settingsUrl],
  });
}

/**
 * The account is deleted.
 *
 * @returns {{ html: string, text: string, subject: string }}
 */
export function accountDeletedEmail() {
  return render({
    title: 'Your account is deleted',
    subject: 'Your WRL account is deleted',
    paragraphs: [
      'WRL deleted your account, as you asked 30 days ago, with all captures, cases, file records and API keys.',
      'You can still check the signed files you downloaded.',
      `Questions? Write to ${SUPPORT}.`,
    ],
    button: ['How to Check a File', CHECK_URL],
  });
}

function render({ title, subject, paragraphs, button: [label, url] }) {
  const bodyHtml = `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
      <tr>
        <td style="background-color:${colors.warningBg};border-left:4px solid ${colors.warning};padding:20px 32px;">
          <p style="margin:0;font-family:${fontSans};font-size:18px;font-weight:700;color:${colors.warningText};line-height:1.2;">${title}</p>
        </td>
      </tr>
    </table>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
      <tr>
        <td style="padding:24px 32px;font-family:${fontSans};font-size:14px;color:${colors.text};line-height:1.5;">
          ${paragraphs.map((text) => `<p style="margin:0 0 16px 0;">${escapeHtml(text)}</p>`).join('')}
          <table role="presentation" cellspacing="0" cellpadding="0" border="0">
            <tr>
              <td style="border-radius:4px;background-color:${colors.primary};">
                <a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 24px;font-family:${fontSans};font-size:14px;font-weight:600;color:${colors.primaryText};text-decoration:none;border-radius:4px;">${label}</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`;
  const text = [title.toUpperCase(), '='.repeat(title.length), '', ...paragraphs.flatMap((line) => [line, '']), `${label}: ${url}`, '', '---', 'Web Resource Ledger, webresourceledger.com'].join('\n');
  return { html: emailLayout({ bodyHtml, preheaderText: paragraphs[1] }), text, subject };
}
