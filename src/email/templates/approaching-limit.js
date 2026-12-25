/*
 * approaching-limit.js -- Email template for approaching-quota-limit warnings.
 *
 * Sent when a tenant has used enough of their free captures that a warning
 * threshold is crossed. Sent at most once per billing period (deduped by
 * notification_sent table).
 *
 * Data: { resource, used, limit, period, addPaymentUrl, unsubscribeUrl }
 * resource 'storage' (backlog #34) warns about storage instead of captures, 'cost'
 * (phase 0365) about the monthly limit an account has set for its bill.
 */

import { escapeHtml } from '../../verify-page.js';
import { emailLayout } from '../email-layout.js';
import { tokens } from '../email-tokens.js';

const { colors, fontSans } = tokens;

/**
 * Render the approaching-limit email.
 *
 * @param {object} data
 * @param {string} [data.resource]      'captures' (default), 'storage' or 'cost'
 * @param {number|string} data.used     Captures used so far, or formatted storage or amount used
 * @param {number|string} data.limit    Free capture limit, or formatted storage or amount
 * @param {string} data.period          Billing period string, e.g. "March 2026"
 * @param {string} data.addPaymentUrl   URL of the Billing page
 * @param {string} data.unsubscribeUrl  Unsubscribe URL for this notification type
 * @returns {{ html: string, text: string, subject: string }}
 */
export function approachingLimitEmail({ resource = 'captures', used, limit, period, addPaymentUrl, unsubscribeUrl }) {
  const isStorage = resource === 'storage';
  const safeUsed = escapeHtml(String(used ?? ''));
  const safeLimit = escapeHtml(String(limit ?? ''));
  const safePeriod = escapeHtml(period || '');
  const safeAddPaymentUrl = escapeHtml(addPaymentUrl || '');

  let title = isStorage ? 'Approaching free storage limit' : 'Approaching free capture limit';
  let subject = isStorage ? `${title} (${used} of ${limit})` : `${title} (${used}/${limit})`;
  let preheaderText = isStorage
    ? `Your captures for ${period} have used ${used} of ${limit} of free storage. Add a payment method to continue uninterrupted.`
    : `You have used ${used} of ${limit} free captures for ${period}. Add a payment method to continue uninterrupted.`;
  let intro = `You are approaching your free ${isStorage ? 'storage' : 'capture'} limit for <strong>${safePeriod}</strong>.`;
  let usedLabel = isStorage ? 'storage used this period' : 'captures used this period';
  let nextStep = 'Add a payment method to continue capturing beyond the free limit. Billing is usage-based &mdash; you only pay for what you use.';
  let button = 'Add Payment Method';
  let lines = [
    isStorage ? `Storage used: ${used} of ${limit}` : `Captures used: ${used} of ${limit}`,
    '',
    'Add a payment method to continue capturing beyond the free limit.',
    '',
    `Add payment method: ${addPaymentUrl || ''}`,
  ];
  if (resource === 'cost') {
    title = 'Approaching your monthly limit';
    subject = `${title} (${used} of ${limit})`;
    preheaderText = `Your captures this month cost ${used}. You asked WRL to stop at ${limit}.`;
    intro = escapeHtml(preheaderText);
    usedLabel = `cost of ${safePeriod}`;
    nextStep = 'When the limit is reached, WRL captures nothing more until the next month. You can change the limit on the Billing page.';
    button = 'Open the Billing Page';
    lines = [preheaderText, '', nextStep, '', `Billing page: ${addPaymentUrl || ''}`];
  }

  const bodyHtml = `
    <!-- Alert banner: warning style -->
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
      <tr>
        <td style="background-color:${colors.warningBg};border-left:4px solid ${colors.warning};padding:20px 32px;">
          <h1 style="margin:0;font-family:${fontSans};font-size:18px;font-weight:700;color:${colors.warningText};line-height:1.2;">${title}</h1>
        </td>
      </tr>
    </table>

    <!-- Body content -->
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
      <tr>
        <td style="padding:24px 32px;font-family:${fontSans};font-size:14px;color:${colors.text};line-height:1.5;">

          <p style="margin:0 0 20px 0;">${intro}</p>

          <!-- Usage indicator -->
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-bottom:24px;background-color:${colors.surfaceMuted};border-radius:4px;">
            <tr>
              <td style="padding:16px 20px;text-align:center;">
                <p style="margin:0;font-family:${fontSans};font-size:32px;font-weight:700;color:${colors.warningText};">${safeUsed} / ${safeLimit}</p>
                <p style="margin:4px 0 0 0;font-family:${fontSans};font-size:13px;color:${colors.textMuted};">${usedLabel}</p>
              </td>
            </tr>
          </table>

          <p style="margin:0 0 24px 0;">${nextStep}</p>

          <!-- CTA button -->
          <table role="presentation" cellspacing="0" cellpadding="0" border="0">
            <tr>
              <td style="border-radius:4px;background-color:${colors.primary};">
                <a href="${safeAddPaymentUrl}" style="display:inline-block;padding:12px 24px;font-family:${fontSans};font-size:14px;font-weight:600;color:${colors.primaryText};text-decoration:none;border-radius:4px;">${button}</a>
              </td>
            </tr>
          </table>

        </td>
      </tr>
    </table>`;

  const html = emailLayout({ bodyHtml, unsubscribeUrl, preheaderText });

  const text = [
    title.toUpperCase(),
    '='.repeat(title.length),
    '',
    `Period: ${period || '(unknown)'}`,
    ...lines,
    '',
    '---',
    `Unsubscribe from approaching-limit warnings: ${unsubscribeUrl || ''}`,
  ].join('\n');

  return { html, text, subject };
}
