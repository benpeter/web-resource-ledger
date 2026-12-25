/**
 * Schedules view helpers (phase 0132): building the PATCH body from the edit
 * form, and the captures-list filter for one schedule. The view code is a
 * string served to the browser, so the pure helpers are pulled out of it the
 * same way test/ui-submit.test.js does.
 */

import { describe, it, expect } from 'vitest';
import { SCHEDULES_JS } from '../src/ui/ui-schedules.js';
import { CRAWLS_JS } from '../src/ui/ui-crawls.js';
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
  const scheduleUpdateBody = evalFromSource(SCHEDULES_JS + SUBMIT_VIEW_JS, 'scheduleUpdateBody');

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
  const scheduleUpdateBody = evalFromSource(SCHEDULES_JS + SUBMIT_VIEW_JS, 'scheduleUpdateBody');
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

describe('scheduleUpdateBody -- a schedule that crawls a website (phase 0312)', () => {
  const scheduleUpdateBody = evalFromSource(SCHEDULES_JS + SUBMIT_VIEW_JS, 'scheduleUpdateBody');
  const CRAWL = { scope: 'host', pathPrefix: null, maxDepth: null, maxPages: 500, sitemap: true, robots: 'respect' };
  const same = { name: SCHED.name, url: SCHED.url, cron: SCHED.cron };

  it('leaves the same settings out, however they are written', () => {
    expect(scheduleUpdateBody({ ...SCHED, crawl: CRAWL }, { ...same, crawl: { scope: 'host', maxPages: 500, sitemap: true } })).toEqual({});
    expect(scheduleUpdateBody({ ...SCHED, crawl: null }, { ...same, crawl: null })).toEqual({});
    expect(scheduleUpdateBody(SCHED, { ...same, crawl: null })).toEqual({});
  });

  it('sends all settings of the crawl when one changed', () => {
    const crawl = { scope: 'subdomains', maxPages: 500, pathPrefix: '/blog/', maxDepth: 2, sitemap: false, robots: 'ignore' };
    expect(scheduleUpdateBody({ ...SCHED, crawl: CRAWL }, { ...same, crawl })).toEqual({ crawl });
    expect(scheduleUpdateBody({ ...SCHED, crawl: null }, { ...same, crawl: { scope: 'host', maxPages: 100, sitemap: true } }))
      .toEqual({ crawl: { scope: 'host', maxPages: 100, sitemap: true } });
  });

  it('sends null to capture the list instead', () => {
    expect(scheduleUpdateBody({ ...SCHED, crawl: CRAWL }, { ...same, crawl: null })).toEqual({ crawl: null });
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
    expect(scheduleNudgeHref(URL_WITH_QUERY)).toBe('#/schedules?url=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1%26c%3D2&cron=0%200%20*%20*%201&notify=weekly');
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

describe('the link of the nudge fills in the form (phases 0311 and 0362)', () => {
  // eslint-disable-next-line no-new-func
  const ui = new Function(`${SCHEDULES_JS}\nreturn { scheduleNudgeHref, schedulePrefillEmail, schedulePrefillCron, SCHEDULE_NUDGE_COST };`)();
  const { schedulePrefillEmail, schedulePrefillCron } = ui;

  it('selects Weekly on Monday and the weekly email', () => {
    const query = ui.scheduleNudgeHref('https://example.com/').slice('#/schedules'.length);
    expect(schedulePrefillEmail(query)).toBe('weekly');
    expect(schedulePrefillCron(query)).toBe('0 0 * * 1');
  });

  it('knows the other choices of emails', () => {
    expect(schedulePrefillEmail('?url=https%3A%2F%2Fexample.com%2F&notify=daily')).toBe('daily');
    expect(schedulePrefillEmail('?notify=immediate')).toBe('immediate');
  });

  it('leaves the emails off without a choice or with another one', () => {
    expect(schedulePrefillEmail('')).toBe('off');
    expect(schedulePrefillEmail('?url=https%3A%2F%2Fexample.com%2F%3Fnotify%3Ddaily')).toBe('off');
    expect(schedulePrefillEmail('?notify=hourly')).toBe('off');
  });

  it('takes a time from the list, else Daily at midnight', () => {
    expect(schedulePrefillCron('')).toBe('0 0 * * *');
    expect(schedulePrefillCron('?cron=1%201%20*%20*%20*')).toBe('0 0 * * *');
    expect(schedulePrefillCron('?cron=0%20*%20*%20*%20*')).toBe('0 * * * *');
    expect(schedulePrefillCron('?cron=%E0%A4%A')).toBe('0 0 * * *');
  });

  it('says what the link does and what it costs, on the capture page and in the captures list', () => {
    expect(ui.SCHEDULE_NUDGE_COST).toBe('4 or 5 captures a month. 200 a month are free.');
    expect(DETAIL_VIEW_JS).toContain("'Capture this page every Monday and email me what changed'");
    expect(SUBMIT_VIEW_JS).toContain("'Capture ' + truncate(capture.url, 60) + ' every Monday and email me what changed'");
    for (const source of [DETAIL_VIEW_JS, SUBMIT_VIEW_JS]) expect(source).toContain('SCHEDULE_NUDGE_COST');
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

// ---------------------------------------------------------------------------
// The cost before saving (phase 0288)
// ---------------------------------------------------------------------------

// An answer of POST /v1/schedules/estimate, for one page once a day
function estimateOf(fields = {}) {
  const { captures = 30, amount = 0, qualifiedTimestamps = 0 } = fields;
  return {
    days: 30, runs: 30, capturesPerRun: 1, captures, atMost: false, minutesPerRun: 1,
    cost: { currency: 'EUR', amount, qualifiedTimestamps },
    allSchedules: { captures, amount },
    free: { perMonth: 200, leftThisMonth: 200 },
    hasPaymentMethod: false, freeCapturesLastUntil: null, notes: [],
    nextRuns: ['2026-12-27T00:00:00.000Z', '2026-12-28T00:00:00.000Z', '2026-12-29T00:00:00.000Z'],
    ...fields.with,
  };
}
const HUNDRED_DAILY = { captures: 3000, amount: 140, with: { capturesPerRun: 100 } };

describe('schedules_costLines -- what a schedule costs, in words', () => {
  const costLines = evalFromSource(SCHEDULES_JS, 'schedules_costLines');

  it('fits into the free captures', () => {
    expect(costLines(estimateOf(), '0 0 * * *')).toEqual([
      'About 30 captures a month (1 page, once a day). They fit into the 200 free captures a month.',
    ]);
  });

  it('with a payment method', () => {
    const estimate = estimateOf({ ...HUNDRED_DAILY, with: { capturesPerRun: 100, hasPaymentMethod: true } });
    expect(costLines(estimate, '0 0 * * *')).toEqual([
      'About 3,000 captures a month (100 pages, once a day). 200 a month are free, the others cost about \u20ac140.00.',
    ]);
  });

  it('without a payment method, too many', () => {
    expect(costLines(estimateOf(HUNDRED_DAILY), '0 0 * * *')).toEqual([
      'About 3,000 captures a month (100 pages, once a day). Only 200 a month are free, so this schedule stops capturing after about 2 days each month. With a payment method a month costs about \u20ac140.00.',
    ]);
  });

  it('names hours and minutes when the free captures last less than a day', () => {
    expect(costLines(estimateOf({ captures: 43200, amount: 1652 }), '* * * * *')[0])
      .toBe('About 43,200 captures a month (1 page, every minute). Only 200 a month are free, so this schedule stops capturing after about 3 hours each month. With a payment method a month costs about \u20ac1,652.00.');
    expect(costLines(estimateOf({ captures: 432000, amount: 8130, with: { capturesPerRun: 10 } }), '* * * * *')[0])
      .toContain('stops capturing after about 20 minutes each month');
  });

  it('with other schedules', () => {
    const all = { captures: 3720, amount: 176 };
    expect(costLines(estimateOf({ ...HUNDRED_DAILY, with: { capturesPerRun: 100, hasPaymentMethod: true, allSchedules: all } }), '0 0 * * *')[1])
      .toBe('With your other schedules: about 3,720 captures and \u20ac176.00 a month.');
    expect(costLines(estimateOf({ ...HUNDRED_DAILY, with: { capturesPerRun: 100, allSchedules: all } }), '0 0 * * *')[1])
      .toBe('With your other schedules: about 3,720 captures a month.');
  });

  it('counts the other schedules when it says whether the free captures are enough', () => {
    const lines = costLines(estimateOf({ with: { allSchedules: { captures: 750, amount: 27.5 } } }), '0 0 * * *');
    expect(lines[0]).toContain('Only 200 a month are free');
  });

  it('a list that is longer than the interval allows', () => {
    const note = 'A run of 100 pages takes about 10 minutes, so it can start about every 10 minutes, not every 5.';
    expect(costLines(estimateOf({ with: { notes: [note] } }), '*/5 * * * *')).toContain(note);
  });

  it('qualified timestamps', () => {
    const estimate = { captures: 3000, amount: 435, qualifiedTimestamps: 295 };
    const paid = costLines(estimateOf({ ...estimate, with: { capturesPerRun: 100, hasPaymentMethod: true } }), '0 0 * * *');
    expect(paid[0]).toContain('the others cost about \u20ac140.00.');
    expect(paid[1]).toBe('Qualified timestamps: 50 a month are free, the others cost about \u20ac295.00.');
    expect(costLines(estimateOf(estimate), '0 0 * * *')[1]).toBe('Qualified timestamps: 50 a month are free. With a payment method the others cost about \u20ac295.00.');
  });

  describe('for a crawl, whose number of pages nobody knows (phase 0312)', () => {
    const weekly = { captures: 2000, amount: 90, with: { runs: 4, capturesPerRun: 500, atMost: true, allSchedules: { captures: 2000, amount: 90, atMost: true } } };
    const lines = (over = {}, all = {}) => costLines({ ...estimateOf(weekly), ...over, allSchedules: { captures: 2000, amount: 90, atMost: true, ...all } }, '0 0 * * 1');

    it('with a payment method', () => {
      expect(lines({ hasPaymentMethod: true })).toEqual([
        'At most 2,000 captures a month (up to 500 pages, 4 runs). 200 a month are free, the others cost at most \u20ac90.00.',
      ]);
    });

    it('fits into the free captures', () => {
      expect(lines({ captures: 160, capturesPerRun: 40, cost: { amount: 0, qualifiedTimestamps: 0 } }, { captures: 160, amount: 0 })).toEqual([
        'At most 160 captures a month (up to 40 pages, 4 runs). They fit into the 200 free captures a month.',
      ]);
    });

    it('without a payment method, too many', () => {
      expect(lines()).toEqual([
        'At most 2,000 captures a month (up to 500 pages, 4 runs). Only 200 a month are free. When they are used up, the schedule stops capturing until the next month. With a payment method a month costs at most \u20ac90.00.',
      ]);
    });

    it('with qualified timestamps and other schedules', () => {
      expect(lines({ hasPaymentMethod: true, cost: { amount: 285, qualifiedTimestamps: 195 } }, { captures: 2720, amount: 120 }).slice(1)).toEqual([
        'Qualified timestamps: 50 a month are free, the others cost at most \u20ac195.00.',
        'With your other schedules: at most 2,720 captures and \u20ac120.00 a month.',
      ]);
    });

    it('a list next to a crawl', () => {
      const all = { captures: 3000, amount: 140, atMost: true };
      expect(costLines(estimateOf({ with: { hasPaymentMethod: true, allSchedules: all } }), '0 0 * * *')[1])
        .toBe('With your other schedules: at most 3,000 captures and \u20ac140.00 a month.');
    });
  });

  it('says when all schedules together cost more than the monthly limit', () => {
    const lines = (monthlyLimit, all = { captures: 3000, amount: 140 }) =>
      costLines(estimateOf({ ...HUNDRED_DAILY, with: { capturesPerRun: 100, hasPaymentMethod: true, allSchedules: all, monthlyLimit } }), '0 0 * * *');
    expect(lines(20).at(-1)).toBe('That is more than your monthly limit of \u20ac20.00. Raise the limit on the Billing page, or capture less.');
    expect(lines(140)).toHaveLength(1);
    expect(lines(null)).toHaveLength(1);
  });

  it('says the number of runs for a cron expression that is not in the list', () => {
    expect(costLines(estimateOf({ captures: 22, with: { runs: 22 } }), '0 8 * * 1-5')[0]).toContain('(1 page, 22 runs)');
  });
});

describe('schedules_buttonText -- the amount in the button is the confirmation', () => {
  const buttonText = evalFromSource(SCHEDULES_JS, 'schedules_buttonText');

  it('has the amount with a payment method and a cost', () => {
    expect(buttonText('Create schedule', estimateOf({ ...HUNDRED_DAILY, with: { hasPaymentMethod: true } })))
      .toBe('Create schedule, about \u20ac140.00 a month');
  });

  it('says at most for a crawl', () => {
    expect(buttonText('Create schedule', estimateOf({ captures: 2000, amount: 90, with: { hasPaymentMethod: true, atMost: true } })))
      .toBe('Create schedule, at most \u20ac90.00 a month');
  });

  it('has no amount when it is free, without a payment method, or before the estimate is there', () => {
    expect(buttonText('Create schedule', estimateOf({ with: { hasPaymentMethod: true } }))).toBe('Create schedule');
    expect(buttonText('Create schedule', estimateOf(HUNDRED_DAILY))).toBe('Create schedule');
    expect(buttonText('Create schedule', null)).toBe('Create schedule');
  });
});

describe('schedules_costBox -- nothing is saved before its cost was shown', () => {
  // answers: an estimate, or { status, detail } for an error, one per request
  function box(answers, values) {
    const requests = [];
    const apiFetch = async (path, init) => {
      requests.push({ path, body: JSON.parse(init.body) });
      const answer = answers.shift();
      if (answer.status) return { ok: false, status: answer.status, json: async () => ({ detail: answer.detail }) };
      return { ok: true, status: 200, json: async () => answer };
    };
    const el = () => ({ textContent: '', hidden: false });
    const parts = { lines: el(), nextRuns: el(), button: el(), verb: 'Create schedule', values: () => values.now };
    // eslint-disable-next-line no-new-func
    const make = new Function('apiFetch', SCHEDULES_JS + CRAWLS_JS + '\nreturn schedules_costBox;')(apiFetch);
    return { ...parts, requests, costBox: make(parts) };
  }
  const DAILY = { cron: '0 0 * * *', urlCount: 100 };
  const PAID = estimateOf({ ...HUNDRED_DAILY, with: { capturesPerRun: 100, hasPaymentMethod: true } });

  it('shows the cost and the next runs', async () => {
    const t = box([PAID], { now: DAILY });
    await t.costBox.load();
    expect(t.requests).toEqual([{ path: '/v1/schedules/estimate', body: DAILY }]);
    expect(t.lines.textContent).toContain('the others cost about \u20ac140.00');
    expect(t.nextRuns.textContent).toBe('Next runs: 27 Dec 00:00, 28 Dec 00:00, 29 Dec 00:00');
    expect(t.button.textContent).toBe('Create schedule, about \u20ac140.00 a month');
    expect(await t.costBox.ready()).toBe(true);
    expect(t.requests).toHaveLength(1);
  });

  it('a press before the amount was shown shows it, and the second press saves', async () => {
    const values = { now: { cron: '0 0 * * *', urlCount: 1 } };
    const t = box([estimateOf({ with: { hasPaymentMethod: true } }), PAID], values);
    await t.costBox.load();
    values.now = DAILY;
    expect(await t.costBox.ready()).toBe(false);
    expect(t.button.textContent).toBe('Create schedule, about \u20ac140.00 a month');
    expect(await t.costBox.ready()).toBe(true);
  });

  it('writes the cost and the next runs only when they say something else', async () => {
    const values = { now: { cron: '0 0 * * *', urlCount: 1 } };
    const free = estimateOf({ with: { hasPaymentMethod: true } });
    const t = box([free, free, PAID], values);
    const written = [];
    for (const part of ['lines', 'nextRuns']) {
      let text = '';
      Object.defineProperty(t[part], 'textContent', { get: () => text, set: (to) => { text = to; written.push(part); } });
    }
    await t.costBox.load();
    expect(written).toEqual(['lines', 'nextRuns']);
    // Each letter of the name is a change of the form
    for (let i = 0; i < 3; i++) t.costBox.changed();
    expect(written).toHaveLength(2);
    values.now = { cron: '0 0 * * *', urlCount: 1, qualifiedTimestamp: false };
    await t.costBox.load();
    expect(written).toHaveLength(2);
    values.now = DAILY;
    await t.costBox.load();
    expect(written.slice(2)).toEqual(['lines']);
  });

  it('an answer for values that were changed back is not shown', async () => {
    const values = { now: { cron: '0 0 * * *', urlCount: 1 } };
    const t = box([estimateOf({ with: { hasPaymentMethod: true } }), PAID], values);
    await t.costBox.load();
    const before = t.lines.textContent;
    values.now = DAILY;
    const late = t.costBox.load();
    values.now = { cron: '0 0 * * *', urlCount: 1 };
    t.costBox.changed();
    await late;
    expect(t.lines.textContent).toBe(before);
    expect(t.button.textContent).toBe('Create schedule');
  });

  it('one press is enough when there is nothing to pay', async () => {
    expect(await box([estimateOf()], { now: DAILY }).costBox.ready()).toBe(true);
  });

  it('says so when the cost is not known, and asks for a second press', async () => {
    const t = box([{ status: 500 }], { now: DAILY });
    expect(await t.costBox.ready()).toBe(false);
    expect(t.lines.textContent).toBe('The cost could not be calculated. Press the button again to save without it.');
    expect(await t.costBox.ready()).toBe(true);
  });

  it('shows what is wrong with a cron expression under the field', async () => {
    const t = box([{ status: 400, detail: 'Cron expression must have exactly 5 fields; got 1' }], { now: { cron: 'x', urlCount: 1 } });
    await t.costBox.load();
    expect(t.nextRuns.textContent).toBe('Cron expression must have exactly 5 fields; got 1');
    expect(t.lines.textContent).toBe('');
  });

  it('names the fields of a crawl as the form does', async () => {
    const t = box([{ status: 400, detail: "Field 'crawl.maxPages' must be a whole number from 1 to 10000" }], { now: { ...DAILY, crawl: { maxPages: 0 } } });
    await t.costBox.load();
    expect(t.nextRuns.textContent).toBe('Page limit must be a whole number from 1 to 10000');
  });

  it('shows nothing while there is nothing to estimate', async () => {
    const values = { now: DAILY };
    const t = box([PAID], values);
    await t.costBox.load();
    values.now = null;
    await t.costBox.load();
    expect(t.lines.textContent).toBe('');
    expect(t.button.textContent).toBe('Create schedule');
    expect(await t.costBox.ready()).toBe(true);
  });
});

describe('schedules_lastRunText -- the second line of a row', () => {
  const lastRunText = evalFromSource(SCHEDULES_JS, 'schedules_lastRunText');
  const run = (counts, fields = {}) => ({
    ...SCHED,
    lastRunAt: '2026-12-26T00:00:02.000Z',
    lastCaptureStatus: 'complete',
    lastRun: {
      crawlId: 'crl_x', status: 'complete', endReason: 'all_pages_done', startedAt: '2026-12-26T00:00:02.000Z', finishedAt: '2026-12-26T00:10:00.000Z',
      counts: { found: 100, queued: 0, capturing: 0, captured: 0, failed: 0, leftOut: 0, ...counts }, changed: 0, skippedStarts: 0, ...fields,
    },
  });

  it('nothing before the first run', () => {
    expect(lastRunText({ ...SCHED, lastRunAt: null, lastRun: null })).toBe('');
  });

  it('a run that is done', () => {
    expect(lastRunText(run({ captured: 100 }, { changed: 3 }))).toBe('Last run 26 Dec, 00:00: 100 captured. 3 changed.');
    expect(lastRunText(run({ captured: 98, failed: 2 }))).toBe('Last run 26 Dec, 00:00: 98 captured, 2 failed.');
  });

  it('pages left out, with the reason', () => {
    const left = { captured: 40, leftOut: 60 };
    expect(lastRunText(run(left, { status: 'stopped', endReason: 'quota' })))
      .toBe('Last run 26 Dec, 00:00: 40 captured, 60 left out because no captures were left this month.');
    expect(lastRunText(run(left, { status: 'cancelled', endReason: 'cancelled' })))
      .toBe('Last run 26 Dec, 00:00: 40 captured, 60 left out because the schedule was paused.');
    expect(lastRunText(run(left, { status: 'stopped', endReason: 'time_limit' })))
      .toBe('Last run 26 Dec, 00:00: 40 captured, 60 left out because the run took 7 days.');
    expect(lastRunText(run({ captured: 99, leftOut: 1 })))
      .toBe('Last run 26 Dec, 00:00: 99 captured, 1 left out because it was flagged as unsafe.');
  });

  it('a run that is going', () => {
    const going = { status: 'running', endReason: null, finishedAt: null };
    expect(lastRunText(run({ queued: 60, capturing: 9, captured: 30, failed: 1 }, going))).toBe('Running: 40 of 100 pages.');
    expect(lastRunText(run({ queued: 60, capturing: 9, captured: 30, failed: 1 }, { ...going, skippedStarts: 3 })))
      .toBe('The run before is still going: 40 of 100 pages started. 3 starts were skipped.');
    expect(lastRunText(run({ queued: 60, capturing: 40 }, { ...going, skippedStarts: 1 }))).toContain('1 start was skipped.');
  });

  describe('of a schedule that crawls (phase 0312)', () => {
    const crawled = (counts, fields) => lastRunText({ ...run({ found: 151, captured: 104, leftOut: 47, ...counts }, fields), crawl: { scope: 'host', maxPages: 300 } });
    const compared = { previousCrawlId: 'crl_y', previousStartedAt: '2026-12-25T00:00:00.000Z', newPages: 2, changedPages: 3, gonePages: 1 };

    it('with the comparison, and without the pages that every crawl leaves out', () => {
      expect(crawled({ failed: 2 }, { changed: 3, compared })).toBe('Last run 26 Dec, 00:00: 104 captured, 2 failed. 3 changed, 2 new, 1 gone.');
      expect(crawled({}, { compared: { ...compared, changedPages: 0, gonePages: 0 } })).toBe('Last run 26 Dec, 00:00: 104 captured. 2 new.');
      expect(crawled({}, { compared: { ...compared, newPages: 0, changedPages: 0, gonePages: 0 } })).toBe('Last run 26 Dec, 00:00: 104 captured. Nothing changed.');
      expect(crawled({}, { compared: null })).toBe('Last run 26 Dec, 00:00: 104 captured.');
    });

    it.each([
      ['page_limit', 'It reached its page limit.'],
      ['quota', 'It stopped because no captures were left this month.'],
      ['cancelled', 'It was cancelled.'],
      ['time_limit', 'It stopped after 7 days.'],
      ['account', 'It stopped because the account could not capture.'],
      ['site_refused', 'It stopped because the site refused WRL.'],
    ])('says why it ended early: %s', (endReason, text) => {
      expect(crawled({}, { endReason })).toBe(`Last run 26 Dec, 00:00: 104 captured. ${text}`);
    });

    it('while it runs, the number of its pages is not known', () => {
      const going = { status: 'running', endReason: null, finishedAt: null };
      expect(crawled({ queued: 60 }, going)).toBe('Running: 104 captured so far.');
      expect(crawled({ queued: 60 }, { ...going, skippedStarts: 3 })).toBe('The run before is still going: 104 captured so far. 3 starts were skipped.');
    });
  });

  it('a skipped run', () => {
    const skipped = { ...run({ captured: 100 }), lastRunAt: '2026-12-27T00:00:00.000Z', lastCaptureStatus: 'skipped' };
    expect(lastRunText(skipped)).toBe('Skipped 27 Dec, 00:00: no captures left this month.');
  });
});

describe('the schedule form', () => {
  it('starts with a daily schedule, which fits into the free captures', () => {
    const frequencies = evalFromSource(SCHEDULES_JS, 'SCHEDULE_FREQUENCIES');
    expect(frequencies.map((f) => f.label)).toEqual([
      'Every minute', 'Every 5 minutes', 'Every 15 minutes', 'Every 30 minutes', 'Every hour', 'Every 6 hours', 'Every 12 hours',
      'Daily at midnight', 'Weekly on Monday',
    ]);
    expect(evalFromSource(SCHEDULES_JS, 'SCHEDULE_DEFAULT_CRON')).toBe('0 0 * * *');
  });

  it('describes a custom cron expression with the shortest interval of 1 minute', () => {
    expect(SCHEDULES_JS).toContain('5 fields: minute, hour, day of month, month, day of week. Example: 0 8 * * 1-5 runs at 08:00 UTC from Monday to Friday. The shortest interval is 1 minute.');
    expect(SCHEDULES_JS).not.toMatch(/hourly|up to 100/i);
  });

  it('names the size of a list that is too long', () => {
    const tooLong = evalFromSource(SCHEDULES_JS, 'schedules_tooLongText');
    expect(tooLong(10000)).toBe('');
    expect(tooLong(10412)).toBe('A schedule can capture up to 10,000 pages. This list has 10,412.');
    expect(tooLong(100, true)).toBe('');
    expect(tooLong(101, true)).toBe('A crawl can start at up to 100 addresses. This list has 101.');
  });

  it('shows the number of schedules only when there is a limit', () => {
    const limitText = evalFromSource(SCHEDULES_JS, 'schedules_limitText');
    expect(limitText(3, null)).toBe('');
    expect(limitText(3, 5)).toBe('3 of 5 schedules');
  });

  it('next runs are in UTC, as on the Sites pages', () => {
    expect(evalFromSource(SCHEDULES_JS, 'formatScheduleDatetime')('2026-12-27T00:30:00.000Z')).toMatch(/00:30.*UTC/);
  });
});
