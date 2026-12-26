// tva
/**
 * operator-report.js -- the weekly report to the operator (phase 0284).
 *
 * Runs on the Monday cron (src/crons.js WEEKLY_CRON) and mails what the last
 * seven days looked like: new signups (and how many of them captured
 * anything), active users, captures, and problems. It reads D1 only.
 *
 * Opt-in: nothing happens unless OPERATOR_REPORT_EMAIL is set (production
 * sets it in wrangler.toml; staging leaves it unset). Tenants in
 * ANALYTICS_EXCLUDE_TENANTS (the founder's tenant, the legacy 'default' key)
 * are left out of every number.
 *
 * "Active user" = a tenant with at least one capture created in the week,
 * on demand or scheduled. Logins are not counted: sessions are purged when
 * they expire, so D1 can't tell who signed in last week.
 *
 * When building the report fails, a short mail says so: a Monday without a
 * mail then always means something is wrong with the cron or with Resend.
 * Email addresses of users are in the mail, never in the logs.
 *
 * Tests: test/operator-report.test.js
 */

import { log } from './log.js';
import { analyticsExcludedTenants } from './analytics.js';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const FROM_ADDRESS = 'WRL Reports <notifications@webresourceledger.com>';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Signups listed one by one; the counts still cover all of them. */
const SIGNUP_LIST_LIMIT = 30;
/** Failure reasons and site hosts named in the problems section. */
const PROBLEM_LIST_LIMIT = 5;

/** More captures than this since signing up counts as a user who tried it properly. */
export const SIGNUP_ENGAGED_CAPTURES = 5;

/**
 * Numbers for one period [start, end): signups, active tenants, captures.
 *
 * @param {object} env
 * @param {string} start  ISO timestamp, inclusive
 * @param {string} end    ISO timestamp, exclusive
 * @param {string} excluded  JSON array of tenant ids left out
 */
async function periodStats(env, start, end, excluded) {
  const [signups, active, byStatus] = await env.DB.batch([
    env.DB.prepare(
      `SELECT count(*) AS n FROM tenants
       WHERE created_at >= ? AND created_at < ?
         AND id NOT IN (SELECT value FROM json_each(?))`,
    ).bind(start, end, excluded),
    env.DB.prepare(
      `SELECT count(DISTINCT tenant_id) AS n FROM captures
       WHERE created_at >= ? AND created_at < ?
         AND tenant_id NOT IN (SELECT value FROM json_each(?))`,
    ).bind(start, end, excluded),
    env.DB.prepare(
      `SELECT status, schedule_id IS NOT NULL AS scheduled, count(*) AS n FROM captures
       WHERE created_at >= ? AND created_at < ?
         AND tenant_id NOT IN (SELECT value FROM json_each(?))
       GROUP BY status, scheduled`,
    ).bind(start, end, excluded),
  ]);
  const captures = { total: 0, complete: 0, failed: 0, pending: 0, onDemand: 0, scheduled: 0 };
  for (const row of byStatus.results) {
    captures.total += row.n;
    captures[row.status] += row.n;
    captures[row.scheduled ? 'scheduled' : 'onDemand'] += row.n;
  }
  return { signups: signups.results[0].n, active: active.results[0].n, captures };
}

/**
 * Collect everything the report says.
 *
 * @param {object} env
 * @param {Date} now  end of the week (the cron's scheduled time)
 */
export async function collectOperatorReport(env, now = new Date()) {
  const end = now.toISOString();
  const start = new Date(now.getTime() - WEEK_MS).toISOString();
  const previousStart = new Date(now.getTime() - 2 * WEEK_MS).toISOString();
  const excludedTenants = analyticsExcludedTenants(env);
  const excluded = JSON.stringify(excludedTenants);

  const [week, previous] = await Promise.all([
    periodStats(env, start, end, excluded),
    periodStats(env, previousStart, start, excluded),
  ]);

  const [signups, failures, billing, quarantined, sites, schedules] = await env.DB.batch([
    env.DB.prepare(
      `SELECT t.id, t.created_at, g.github_login,
              (SELECT e.email FROM email_users e WHERE e.tenant_id = t.id LIMIT 1) AS email,
              (SELECT count(*) FROM captures c WHERE c.tenant_id = t.id AND c.created_at < ?) AS captures
       FROM tenants t LEFT JOIN github_users g ON g.tenant_id = t.id
       WHERE t.created_at >= ? AND t.created_at < ?
         AND t.id NOT IN (SELECT value FROM json_each(?))
       ORDER BY t.created_at`,
    ).bind(end, start, end, excluded),
    env.DB.prepare(
      `SELECT coalesce(substr(error, 1, 120), 'no error text') AS error,
              count(*) AS n, count(DISTINCT tenant_id) AS tenants
       FROM captures
       WHERE status = 'failed' AND created_at >= ? AND created_at < ?
         AND tenant_id NOT IN (SELECT value FROM json_each(?))
       GROUP BY 1 ORDER BY n DESC LIMIT ?`,
    ).bind(start, end, excluded, PROBLEM_LIST_LIMIT),
    env.DB.prepare(
      `SELECT id, billing_status, grace_period_end FROM tenants
       WHERE billing_status != 'active' AND id NOT IN (SELECT value FROM json_each(?))
       ORDER BY id LIMIT ?`,
    ).bind(excluded, PROBLEM_LIST_LIMIT),
    env.DB.prepare(
      `SELECT count(*) AS n FROM captures
       WHERE quarantined_at >= ? AND quarantined_at < ?
         AND tenant_id NOT IN (SELECT value FROM json_each(?))`,
    ).bind(start, end, excluded),
    env.DB.prepare(
      `SELECT host, sitemap_failures, ownership_failures FROM sites
       WHERE (sitemap_failures > 0 OR ownership_failures > 0)
         AND tenant_id NOT IN (SELECT value FROM json_each(?))
       ORDER BY host LIMIT ?`,
    ).bind(excluded, PROBLEM_LIST_LIMIT),
    env.DB.prepare(
      `SELECT count(*) AS n FROM schedules
       WHERE paused = 0 AND last_capture_status = 'failed'
         AND tenant_id NOT IN (SELECT value FROM json_each(?))`,
    ).bind(excluded),
  ]);

  return {
    start,
    end,
    excludedTenants,
    week,
    previous,
    signups: signups.results,
    problems: {
      failures: failures.results,
      billing: billing.results,
      quarantined: quarantined.results[0].n,
      sites: sites.results,
      failingSchedules: schedules.results[0].n,
    },
  };
}

/** @param {string} iso */
function day(iso) {
  return iso.slice(0, 10);
}

/** @param {number} n @param {string} one @param {string} many */
function count(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * The problems as text lines; empty when there are none.
 *
 * @param {object} report  from collectOperatorReport
 * @returns {string[]}
 */
export function problemLines(report) {
  const { failures, billing, quarantined, sites, failingSchedules } = report.problems;
  const lines = [];
  for (const f of failures) {
    lines.push(`${count(f.n, 'failed capture', 'failed captures')}, ${count(f.tenants, 'tenant', 'tenants')}: ${f.error}`);
  }
  for (const b of billing) {
    const grace = b.grace_period_end ? `, grace period ends ${day(b.grace_period_end)}` : '';
    lines.push(`Billing of ${b.id} is ${b.billing_status}${grace}`);
  }
  if (quarantined > 0) {
    lines.push(`${count(quarantined, 'capture was', 'captures were')} quarantined (threat check)`);
  }
  for (const s of sites) {
    const reasons = [];
    if (s.sitemap_failures > 0) reasons.push(`sitemap unreadable ${s.sitemap_failures}x in a row`);
    if (s.ownership_failures > 0) reasons.push(`ownership check failed ${s.ownership_failures}x in a row`);
    lines.push(`Site ${s.host}: ${reasons.join(', ')}`);
  }
  if (failingSchedules > 0) {
    lines.push(`${count(failingSchedules, 'schedule', 'schedules')} whose last capture failed`);
  }
  return lines;
}

/**
 * Subject and plain-text body of the report.
 *
 * @param {object} report  from collectOperatorReport
 * @returns {{ subject: string, text: string }}
 */
export function renderOperatorReport(report) {
  const { week, previous } = report;
  const problems = problemLines(report);
  const engaged = report.signups.filter((s) => s.captures > SIGNUP_ENGAGED_CAPTURES).length;
  const withCapture = report.signups.filter((s) => s.captures > 0).length;

  const subject = `WRL week of ${day(report.start)}: ${count(week.signups, 'signup', 'signups')}, `
    + `${count(week.active, 'active user', 'active users')}, ${count(week.captures.total, 'capture', 'captures')}, `
    + (problems.length ? count(problems.length, 'problem', 'problems') : 'no problems');

  const lines = [
    `WRL weekly report, ${report.start.slice(0, 16)}Z to ${report.end.slice(0, 16)}Z (in brackets: the week before)`,
    '',
    `New signups: ${week.signups} (${previous.signups})`,
  ];
  if (week.signups > 0) {
    lines.push(
      `  with a capture: ${withCapture}`,
      `  with more than ${SIGNUP_ENGAGED_CAPTURES} captures: ${engaged}`,
    );
    for (const s of report.signups.slice(0, SIGNUP_LIST_LIMIT)) {
      const who = s.github_login ? `${s.github_login} (GitHub)` : (s.email ?? s.id);
      lines.push(`  - ${who}, ${day(s.created_at)}, ${count(s.captures, 'capture', 'captures')}`);
    }
    if (report.signups.length > SIGNUP_LIST_LIMIT) {
      lines.push(`  ... and ${report.signups.length - SIGNUP_LIST_LIMIT} more`);
    }
  }
  lines.push(
    '',
    `Active users: ${week.active} (${previous.active})`,
    '  tenants with at least one capture this week',
    '',
    `Captures: ${week.captures.total} (${previous.captures.total})`,
    `  ${week.captures.complete} complete, ${week.captures.failed} failed, ${week.captures.pending} pending`,
    `  ${week.captures.onDemand} on demand, ${week.captures.scheduled} scheduled`,
    '',
    problems.length ? `Problems (${problems.length})` : 'Problems: none found',
    ...problems.map((p) => `  - ${p}`),
  );
  if (report.excludedTenants.length > 0) {
    lines.push('', `Left out of every number: ${report.excludedTenants.join(', ')}`);
  }
  return { subject, text: lines.join('\n') };
}

/**
 * @param {object} env
 * @param {string} to
 * @param {{ subject: string, text: string }} mail
 * @returns {Promise<void>}  rejects when Resend does not accept the mail
 */
export async function sendMail(env, to, { subject, text }) {
  const resp = await fetch(RESEND_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.RESEND_API_KEY}` },
    body: JSON.stringify({ from: FROM_ADDRESS, to: [to], subject, text }),
  });
  if (!resp.ok) throw new Error(`Resend answered ${resp.status}`);
}

/**
 * Build and send the weekly report. Does nothing without OPERATOR_REPORT_EMAIL.
 *
 * @param {object} env
 * @param {Date} [now]  end of the week (the cron's scheduled time)
 */
export async function sendOperatorReport(env, now = new Date()) {
  const to = env.OPERATOR_REPORT_EMAIL;
  if (!to) return;
  if (!env.RESEND_API_KEY) {
    await log(env, 4, 'email', { event: 'email.operator_report_error', reason: 'no_api_key' });
    return;
  }

  let mail;
  try {
    mail = renderOperatorReport(await collectOperatorReport(env, now));
  } catch (err) {
    const message = String(err?.message ?? err).slice(0, 200);
    await log(env, 4, 'email', { event: 'email.operator_report_error', reason: 'build_failed', error: message });
    mail = {
      subject: 'WRL weekly report failed',
      text: `The weekly report could not be built: ${message}\n\nLook for email.operator_report_error in Coralogix.`,
    };
  }

  try {
    await sendMail(env, to, mail);
  } catch (err) {
    await log(env, 4, 'email', {
      event: 'email.operator_report_error',
      reason: 'send_failed',
      error: String(err?.message ?? err).slice(0, 200),
    });
    return;
  }
  await log(env, 3, 'email', { event: 'email.operator_report_sent' });
}
