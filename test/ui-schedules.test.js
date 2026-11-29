/**
 * Schedules view helpers (phase 0132): building the PATCH body from the edit
 * form, and the captures-list filter for one schedule. The view code is a
 * string served to the browser, so the pure helpers are pulled out of it the
 * same way test/ui-submit.test.js does.
 */

import { describe, it, expect } from 'vitest';
import { SCHEDULES_JS } from '../src/ui/ui-schedules.js';
import { SUBMIT_VIEW_JS } from '../src/ui/ui-submit.js';
import { DETAIL_VIEW_JS } from '../src/ui/ui-detail.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const SCHED = {
  id: 'sch_' + 'a'.repeat(32),
  name: 'Homepage',
  url: 'https://example.com/',
  cron: '0 * * * *',
  paused: false,
};

describe('scheduleUpdateBody -- only changed fields go into the PATCH body', () => {
  const scheduleUpdateBody = evalFromSource(SCHEDULES_JS, 'scheduleUpdateBody');

  it('returns an empty object when nothing changed', () => {
    expect(scheduleUpdateBody(SCHED, { name: 'Homepage', url: 'https://example.com/', cron: '0 * * * *' })).toEqual({});
  });

  it('includes only the fields that differ', () => {
    expect(scheduleUpdateBody(SCHED, { name: 'Home', url: 'https://example.com/', cron: '0 0 * * *' }))
      .toEqual({ name: 'Home', cron: '0 0 * * *' });
  });

  it('trims whitespace before comparing', () => {
    expect(scheduleUpdateBody(SCHED, { name: '  Homepage ', url: ' https://example.com/ ', cron: ' 0 * * * * ' })).toEqual({});
  });

  it('does not send an empty name, so an unnamed schedule stays valid', () => {
    expect(scheduleUpdateBody({ ...SCHED, name: null }, { name: '', url: SCHED.url, cron: SCHED.cron })).toEqual({});
  });

  it('sends a changed URL as typed (the server normalizes and checks it)', () => {
    expect(scheduleUpdateBody(SCHED, { name: 'Homepage', url: 'https://example.com/pricing', cron: '0 * * * *' }))
      .toEqual({ url: 'https://example.com/pricing' });
  });
});

describe('scheduleUpdateBody -- watch lists, one URL per line (#59)', () => {
  const scheduleUpdateBody = evalFromSource(SCHEDULES_JS, 'scheduleUpdateBody');
  const LIST = { ...SCHED, urls: ['https://example.com/', 'https://example.com/pricing'] };

  it('leaves an unchanged list out', () => {
    expect(scheduleUpdateBody(LIST, { name: 'Homepage', url: 'https://example.com/\nhttps://example.com/pricing\n', cron: '0 * * * *' })).toEqual({});
  });

  it('sends a changed list as urls, blank lines and spaces dropped', () => {
    expect(scheduleUpdateBody(LIST, { name: 'Homepage', url: ' https://example.com/\r\n\nhttps://example.com/terms ', cron: '0 * * * *' }))
      .toEqual({ urls: ['https://example.com/', 'https://example.com/terms'] });
  });

  it('sends url when a list is cut down to one line', () => {
    expect(scheduleUpdateBody(LIST, { name: 'Homepage', url: 'https://example.com/', cron: '0 * * * *' }))
      .toEqual({ url: 'https://example.com/' });
  });

  it('sends urls when a second line is added to a single-URL schedule', () => {
    expect(scheduleUpdateBody({ ...SCHED, urls: ['https://example.com/'] }, { name: 'Homepage', url: 'https://example.com/\nhttps://example.com/b', cron: '0 * * * *' }))
      .toEqual({ urls: ['https://example.com/', 'https://example.com/b'] });
  });
});

describe('scheduleUrlFields -- the create body for one URL or a list (#59)', () => {
  const scheduleUrlFields = evalFromSource(SCHEDULES_JS, 'scheduleUrlFields');

  it('one line is url', () => {
    expect(scheduleUrlFields(['https://example.com/'])).toEqual({ url: 'https://example.com/' });
  });

  it('several lines are urls', () => {
    expect(scheduleUrlFields(['https://example.com/', 'https://example.com/b'])).toEqual({ urls: ['https://example.com/', 'https://example.com/b'] });
  });
});

describe('capturesScheduleFilter -- reading the schedule filter from the captures URL', () => {
  const capturesScheduleFilter = evalFromSource(SUBMIT_VIEW_JS, 'capturesScheduleFilter');

  it('returns the schedule id from ?schedule=', () => {
    expect(capturesScheduleFilter('?schedule=' + SCHED.id)).toBe(SCHED.id);
  });

  it('returns null without a schedule parameter', () => {
    expect(capturesScheduleFilter('')).toBeNull();
    expect(capturesScheduleFilter('?status=failed')).toBeNull();
  });

  it('ignores a value that is not a schedule id', () => {
    expect(capturesScheduleFilter('?schedule=../../admin')).toBeNull();
    expect(capturesScheduleFilter('?schedule=sch_123')).toBeNull();
  });
});

describe('scheduleStatusLabel -- what the status badge says', () => {
  const scheduleStatusLabel = evalFromSource(SCHEDULES_JS, 'scheduleStatusLabel');

  it('says Paused for a paused schedule', () => {
    expect(scheduleStatusLabel({ ...SCHED, paused: true, lastRunAt: 'x', lastCaptureStatus: 'failed' })).toBe('Paused');
  });

  it('says Pending before the first run', () => {
    expect(scheduleStatusLabel({ ...SCHED, lastRunAt: null })).toBe('Pending');
  });

  it('says Error when the last capture failed (reads lastCaptureStatus, the field the API sends)', () => {
    expect(scheduleStatusLabel({ ...SCHED, lastRunAt: '2026-10-23T10:00:00.000Z', lastCaptureStatus: 'failed' })).toBe('Error');
  });

  it('says Skipped when the last run was skipped because the monthly quota was used up', () => {
    expect(scheduleStatusLabel({ ...SCHED, lastRunAt: '2026-10-23T10:00:00.000Z', lastCaptureStatus: 'skipped' })).toBe('Skipped');
  });

  it('says Blocked when the threat check flagged the URL on the last run', () => {
    expect(scheduleStatusLabel({ ...SCHED, lastRunAt: '2026-10-23T10:00:00.000Z', lastCaptureStatus: 'blocked' })).toBe('Blocked');
  });

  it('says Active when the last capture completed or is still running', () => {
    expect(scheduleStatusLabel({ ...SCHED, lastRunAt: '2026-10-23T10:00:00.000Z', lastCaptureStatus: 'complete' })).toBe('Active');
    expect(scheduleStatusLabel({ ...SCHED, lastRunAt: '2026-10-23T10:00:00.000Z', lastCaptureStatus: 'pending' })).toBe('Active');
  });
});

describe('scheduleNextRunText -- the Next run column', () => {
  const scheduleNextRunText = evalFromSource(SCHEDULES_JS, 'scheduleNextRunText');

  it('shows no next run for a paused schedule (resuming picks a new one from now)', () => {
    expect(scheduleNextRunText({ ...SCHED, paused: true, nextRunAt: '2026-10-25T00:00:00.000Z' })).toBe('\u2014');
  });

  it('shows a dash when there is no next run time', () => {
    expect(scheduleNextRunText({ ...SCHED, nextRunAt: null })).toBe('\u2014');
  });

  it('shows the next run time for an active schedule', () => {
    const text = scheduleNextRunText({ ...SCHED, paused: false, nextRunAt: '2026-10-25T00:00:00.000Z' });
    expect(text).not.toBe('\u2014');
    expect(text).toMatch(/2026/);
  });
});

describe('captures list texts when filtered to one schedule', () => {
  const capturesFilterText = evalFromSource(SUBMIT_VIEW_JS, 'capturesFilterText');
  const capturesEmptyText = evalFromSource(SUBMIT_VIEW_JS, 'capturesEmptyText');

  it('names the schedule by its name, in quotes', () => {
    expect(capturesFilterText({ name: 'Pricing page', url: 'https://example.com/pricing' }))
      .toBe('Showing captures from the schedule \u201cPricing page\u201d.');
  });

  it('falls back to the URL when the schedule has no name', () => {
    expect(capturesFilterText({ name: null, url: 'https://example.com/pricing' }))
      .toBe('Showing captures from the schedule for https://example.com/pricing.');
  });

  it('says one schedule before its details load', () => {
    expect(capturesFilterText(null)).toBe('Showing captures from one schedule.');
  });

  it('explains an empty filtered list instead of inviting a first capture', () => {
    expect(capturesEmptyText(true)).toBe('This schedule has not made any captures yet. Its first one runs at the next scheduled time.');
    expect(capturesEmptyText(false)).toMatch(/^Capture a page to get a screenshot/);
  });
});

describe('schedule nudge -- a link that opens the schedule form with the URL filled in', () => {
  const scheduleNudgeHref = evalFromSource(SCHEDULES_JS, 'scheduleNudgeHref');
  const schedulePrefillUrl = evalFromSource(SCHEDULES_JS, 'schedulePrefillUrl');
  const URL_WITH_QUERY = 'https://example.com/a?b=1&c=2';

  it('links to the schedules view with the URL encoded', () => {
    expect(scheduleNudgeHref(URL_WITH_QUERY)).toBe('#/schedules?url=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1%26c%3D2');
  });

  it('gives no link for a URL that is not http or https', () => {
    expect(scheduleNudgeHref('javascript:alert(1)')).toBeNull();
    expect(scheduleNudgeHref('')).toBeNull();
  });

  it('reads the URL back from the schedules query', () => {
    expect(schedulePrefillUrl(scheduleNudgeHref(URL_WITH_QUERY).slice('#/schedules'.length))).toBe(URL_WITH_QUERY);
  });

  it('fills in nothing without a url parameter', () => {
    expect(schedulePrefillUrl('')).toBe('');
    expect(schedulePrefillUrl('?other=1')).toBe('');
  });

  it('fills in nothing for a URL that is not http or https', () => {
    expect(schedulePrefillUrl('?url=' + encodeURIComponent('javascript:alert(1)'))).toBe('');
  });

  it('fills in nothing for broken percent-encoding', () => {
    expect(schedulePrefillUrl('?url=%E0%A4%A')).toBe('');
  });
});

describe('who sees the schedule nudge', () => {
  const detail_showScheduleNudge = evalFromSource(DETAIL_VIEW_JS, 'detail_showScheduleNudge');
  const submit_showScheduleNudge = evalFromSource(SUBMIT_VIEW_JS, 'submit_showScheduleNudge');

  it('a capture page shows it to a signed-in user for a capture made by hand', () => {
    expect(detail_showScheduleNudge('session', { url: SCHED.url, scheduleId: null })).toBe(true);
  });

  it('a capture page does not show it for a capture a schedule made', () => {
    expect(detail_showScheduleNudge('session', { url: SCHED.url, scheduleId: SCHED.id })).toBe(false);
  });

  it('a capture page does not show it with an API key, which cannot open the schedules view', () => {
    expect(detail_showScheduleNudge('apikey', { url: SCHED.url, scheduleId: null })).toBe(false);
  });

  it('the captures list shows it when the account has no schedules', () => {
    expect(submit_showScheduleNudge('session', 0)).toBe(true);
  });

  it('the captures list does not show it when the account has a schedule', () => {
    expect(submit_showScheduleNudge('session', 1)).toBe(false);
  });

  it('the captures list does not show it before the schedule count is known', () => {
    expect(submit_showScheduleNudge('session', null)).toBe(false);
  });

  it('the captures list does not show it with an API key', () => {
    expect(submit_showScheduleNudge('apikey', 0)).toBe(false);
  });
});

describe('SCHEDULES_JS -- change badge follows the text level (sites PR 2)', () => {
  it('reads changeSummary.text before the overall flag', () => {
    expect(SCHEDULES_JS).toContain('cs.text ? cs.text.changed : cs.changed');
  });
});
