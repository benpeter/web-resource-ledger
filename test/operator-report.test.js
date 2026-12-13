// tva
// The weekly operator report (phase 0284): numbers from D1, left-out tenants,
// the mail through Resend, and the Monday cron that sends it.

import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import worker from '../src/index.js';
import { WEEKLY_CRON } from '../src/crons.js';
import {
  collectOperatorReport,
  renderOperatorReport,
  sendOperatorReport,
} from '../src/operator-report.js';
import { cleanDb, seedCapture, seedGithubUser, seedSchedule } from './fixtures.js';

const NOW = new Date('2026-12-14T09:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const ago = (days) => new Date(NOW.getTime() - days * DAY).toISOString();

let capN = 0;
/** n captures of one tenant, `days` days before NOW. */
async function seedCaptures(tenantId, n, { days = 1, status = 'complete', error = null, scheduleId = null } = {}) {
  for (let i = 0; i < n; i++) {
    capN += 1;
    await seedCapture(env.DB, `cap_${capN.toString(16).padStart(32, '0')}`, {
      tenantId, status, error, scheduleId, createdAt: ago(days),
      completedAt: status === 'complete' ? ago(days) : null,
      failedAt: status === 'failed' ? ago(days) : null,
    });
  }
}

async function seedSignup(githubId, login, createdDaysAgo) {
  const { tenantId } = await seedGithubUser(env.DB, { githubId, githubLogin: login, tenantId: `gh-${githubId}` });
  await env.DB.prepare('UPDATE tenants SET created_at = ? WHERE id = ?').bind(ago(createdDaysAgo), tenantId).run();
  return tenantId;
}

const reportEnv = (extra = {}) => ({
  ...env,
  OPERATOR_REPORT_EMAIL: 'ops@example.com',
  RESEND_API_KEY: 're_test',
  ANALYTICS_EXCLUDE_TENANTS: 'gh-1,default',
  ...extra,
});

beforeEach(async () => {
  await cleanDb(env.DB);
  capN = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('collectOperatorReport', () => {
  it('counts signups, how many captured, active users and captures of the week', async () => {
    await seedSignup(11, 'nocapture', 2);
    const one = await seedSignup(12, 'onecapture', 3);
    const many = await seedSignup(13, 'manycaptures', 4);
    await seedSignup(14, 'lastweek', 9); // signed up the week before
    await seedCaptures(one, 1);
    await seedCaptures(many, 5);
    await seedCaptures(many, 1, { status: 'failed', error: 'Target site did not respond' });
    await seedCaptures(many, 2, { days: 9 }); // last week, not this week

    const report = await collectOperatorReport(reportEnv(), NOW);

    expect(report.week.signups).toBe(3);
    expect(report.previous.signups).toBe(1);
    expect(report.signups.map((s) => [s.github_login, s.captures])).toEqual([
      ['manycaptures', 8], // all captures up to the end of the week, 2 of them older
      ['onecapture', 1],
      ['nocapture', 0],
    ]);
    expect(report.week.active).toBe(2);
    expect(report.previous.active).toBe(1);
    expect(report.week.captures).toMatchObject({ total: 7, complete: 6, failed: 1, pending: 0, onDemand: 7, scheduled: 0 });
    expect(report.previous.captures.total).toBe(2);
  });

  it('counts scheduled captures apart from on-demand ones', async () => {
    const tenant = await seedSignup(21, 'scheduler', 30);
    const sch = 'sch_' + 'a'.repeat(32);
    await seedSchedule(env.DB, sch, { tenantId: tenant });
    await seedCaptures(tenant, 3, { scheduleId: sch });
    await seedCaptures(tenant, 1);

    const { week } = await collectOperatorReport(reportEnv(), NOW);

    expect(week.captures).toMatchObject({ total: 4, onDemand: 1, scheduled: 3 });
    expect(week.active).toBe(1);
  });

  it('leaves the excluded tenants out of every number', async () => {
    await seedSignup(1, 'founder', 2);
    await seedCaptures('gh-1', 4);
    await seedCaptures('gh-1', 2, { status: 'failed', error: 'founder test' });
    await seedCaptures('default', 3);

    const report = await collectOperatorReport(reportEnv(), NOW);

    expect(report.week.signups).toBe(0);
    expect(report.week.active).toBe(0);
    expect(report.week.captures.total).toBe(0);
    expect(report.problems.failures).toEqual([]);
    expect(report.excludedTenants).toEqual(['gh-1', 'default']);
  });

  it('lists the problems of the week', async () => {
    const a = await seedSignup(31, 'problema', 20);
    const b = await seedSignup(32, 'problemb', 20);
    await seedCaptures(a, 2, { status: 'failed', error: 'The browser showed an error page instead of the site' });
    await seedCaptures(b, 1, { status: 'failed', error: 'The browser showed an error page instead of the site' });
    await seedCaptures(b, 1, { status: 'failed', error: 'Captured page is not target content (blank-page)' });
    await seedCaptures(b, 1, { status: 'failed', error: 'too old', days: 10 });
    await env.DB.prepare("UPDATE tenants SET billing_status = 'past_due' WHERE id = ?").bind(b).run();
    await seedCaptures(a, 1, { days: 3 });
    await env.DB.prepare(
      `UPDATE captures SET quarantined = 1, quarantined_at = ?
       WHERE id = (SELECT id FROM captures WHERE tenant_id = ? AND status = 'complete')`,
    ).bind(ago(2), a).run();
    await env.DB.prepare(
      `INSERT INTO sites (tenant_id, host, sitemap_url, created_at, updated_at, sitemap_failures)
       VALUES (?, 'broken.example', 'https://broken.example/sitemap.xml', ?, ?, 3)`,
    ).bind(a, ago(5), ago(5)).run();
    const sch = 'sch_' + 'b'.repeat(32);
    await seedSchedule(env.DB, sch, { tenantId: a, lastCaptureStatus: 'failed' });

    const report = await collectOperatorReport(reportEnv(), NOW);
    const lines = renderOperatorReport(report).text;

    expect(report.problems.failures.map((f) => [f.n, f.tenants])).toEqual([[3, 2], [1, 1]]);
    expect(lines).toContain('3 failed captures, 2 tenants: The browser showed an error page instead of the site');
    expect(lines).toContain('1 failed capture, 1 tenant: Captured page is not target content (blank-page)');
    expect(lines).not.toContain('too old');
    expect(lines).toContain('Billing of gh-32 is past_due');
    expect(lines).toContain('1 capture was quarantined (threat check)');
    expect(lines).toContain('Site broken.example: sitemap unreadable 3x in a row');
    expect(lines).toContain('1 schedule whose last capture failed');
  });
});

describe('renderOperatorReport', () => {
  it('names the numbers in the subject and the engaged signups in the body', async () => {
    const one = await seedSignup(41, 'onecapture', 1);
    const many = await seedSignup(42, 'sixcaptures', 1);
    await seedSignup(43, 'nocapture', 1);
    await seedCaptures(one, 5);
    await seedCaptures(many, 6);

    const { subject, text } = renderOperatorReport(await collectOperatorReport(reportEnv(), NOW));

    expect(subject).toBe('WRL week of 2026-12-07: 3 signups, 2 active users, 11 captures, no problems');
    expect(text).toContain('New signups: 3 (0)');
    expect(text).toContain('  with a capture: 2');
    expect(text).toContain('  with more than 5 captures: 1');
    expect(text).toContain('  - sixcaptures (GitHub), 2026-12-13, 6 captures');
    expect(text).toContain('  - nocapture (GitHub), 2026-12-13, 0 captures');
    expect(text).toContain('Active users: 2 (0)');
    expect(text).toContain('Captures: 11 (0)');
    expect(text).toContain('Problems: none found');
    expect(text).toContain('Left out of every number: gh-1, default');
  });

  it('reads a week without any data', async () => {
    const { subject, text } = renderOperatorReport(await collectOperatorReport(reportEnv(), NOW));

    expect(subject).toBe('WRL week of 2026-12-07: 0 signups, 0 active users, 0 captures, no problems');
    expect(text).toContain('New signups: 0 (0)');
    expect(text).not.toContain('with a capture');
  });
});

describe('sendOperatorReport', () => {
  it('posts the report to Resend for OPERATOR_REPORT_EMAIL', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{"id":"re_1"}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await seedCaptures(await seedSignup(51, 'someone', 1), 2);

    await sendOperatorReport(reportEnv(), NOW);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers.Authorization).toBe('Bearer re_test');
    const body = JSON.parse(init.body);
    expect(body.to).toEqual(['ops@example.com']);
    expect(body.from).toContain('notifications@webresourceledger.com');
    expect(body.subject).toBe('WRL week of 2026-12-07: 1 signup, 1 active user, 2 captures, no problems');
    expect(body.text).toContain('someone (GitHub)');
  });

  it('sends nothing without OPERATOR_REPORT_EMAIL', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await sendOperatorReport(reportEnv({ OPERATOR_REPORT_EMAIL: undefined }), NOW);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends nothing without a Resend key', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await sendOperatorReport(reportEnv({ RESEND_API_KEY: undefined }), NOW);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('mails a short failure notice when the report cannot be built', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const brokenDb = { batch: () => Promise.reject(new Error('D1 is down')), prepare: () => ({ bind: () => ({}) }) };

    await sendOperatorReport(reportEnv({ DB: brokenDb }), NOW);

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.subject).toBe('WRL weekly report failed');
    expect(body.text).toContain('D1 is down');
  });

  it('does not throw when Resend refuses the mail', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 403 })));

    await expect(sendOperatorReport(reportEnv(), NOW)).resolves.toBeUndefined();
  });
});

describe('weekly cron', () => {
  it('sends the report when OPERATOR_REPORT_EMAIL is set', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{"id":"re_2"}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const ctx = createExecutionContext();

    await worker.scheduled({ cron: WEEKLY_CRON, scheduledTime: NOW.getTime(), noRetry() {} }, reportEnv(), ctx);
    await waitOnExecutionContext(ctx);

    const resend = fetchMock.mock.calls.filter(([url]) => url === 'https://api.resend.com/emails');
    expect(resend).toHaveLength(1);
    expect(JSON.parse(resend[0][1].body).subject).toContain('WRL week of 2026-12-07');
  });

  it('sends no report where OPERATOR_REPORT_EMAIL is not set', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const ctx = createExecutionContext();

    await worker.scheduled({ cron: WEEKLY_CRON, scheduledTime: NOW.getTime(), noRetry() {} }, reportEnv({ OPERATOR_REPORT_EMAIL: undefined }), ctx);
    await waitOnExecutionContext(ctx);

    expect(fetchMock.mock.calls.filter(([url]) => url === 'https://api.resend.com/emails')).toHaveLength(0);
  });
});
