// tva
// The choice "Email me when a page changes" in the dashboard (phase 0311):
// what it sends, which setting covers a page, and the sentences about it. The
// view code is a string for the browser, so the helpers are pulled out of it.

import { describe, it, expect } from 'vitest';
import { CHANGES_JS } from '../src/ui/ui-changes.js';
import { SCHEDULES_JS } from '../src/ui/ui-schedules.js';
import { SUBMIT_VIEW_JS } from '../src/ui/ui-submit.js';
import { NOTIFICATIONS_JS } from '../src/ui/ui-notifications.js';

const names = ['changes_howOften', 'changes_body', 'changes_differs', 'changes_isEmpty', 'changes_cover', 'changes_sentence', 'changes_editHref', 'changes_restless', 'changes_blockedText', 'scheduleUpdateBody', 'notificationDescription'];
// eslint-disable-next-line no-new-func
const ui = new Function(`${CHANGES_JS}\n${SCHEDULES_JS}\n${SUBMIT_VIEW_JS}\n${NOTIFICATIONS_JS}\nreturn { ${names.join(', ')} };`)();

const URL_ = 'https://example.com/news?page=2';
const SCHEDULE = 'sch_' + 'a'.repeat(32);
const watch = (fields) => ({ scope: 'page', target: URL_, scheduleName: null, email: 'off', minWords: 1, ignoreNumbers: false, ignoreSelectors: [], muted: false, ...fields });
const bySchedule = watch({ scope: 'schedule', target: SCHEDULE, scheduleName: 'Competitor pricing', email: 'daily' });
const bySite = watch({ scope: 'site', target: 'example.com', email: 'immediate' });
const values = (fields) => ({ email: 'daily', minWords: '1', ignoreNumbers: false, selectors: '', ...fields });

describe('what the form sends', () => {
  it('sends the choice and the rules', () => {
    expect(ui.changes_body(values({ minWords: ' 5 ', ignoreNumbers: true, selectors: ' .clock \n\n#news > p\n' })))
      .toEqual({ body: { email: 'daily', minWords: 5, ignoreNumbers: true, ignoreSelectors: ['.clock', '#news > p'] } });
  });

  it('sends only the choice for Off, whose rules are hidden', () => {
    expect(ui.changes_body(values({ email: 'off', minWords: 'x' }))).toEqual({ body: { email: 'off' } });
  });

  it.each(['', '0', '2.5', '10001', 'five'])('refuses %j words', (minWords) => {
    expect(ui.changes_body(values({ minWords }))).toEqual({ error: 'The smallest change is a whole number of words, from 1 to 10,000.' });
  });

  it('knows whether that changes a setting', () => {
    expect(ui.changes_differs(null, { email: 'off' })).toBe(false);
    expect(ui.changes_differs(null, { email: 'daily' })).toBe(true);
    const same = { email: 'daily', minWords: 1, ignoreNumbers: false, ignoreSelectors: ['.a'] };
    expect(ui.changes_differs(watch({ email: 'daily', ignoreSelectors: ['.a'] }), same)).toBe(false);
    expect(ui.changes_differs(watch({ email: 'daily', ignoreSelectors: ['.a', '.b'] }), same)).toBe(true);
  });

  it('puts it into the edit of a schedule only when it differs', () => {
    const schedule = { id: SCHEDULE, name: 'Homepage', url: 'https://example.com/', cron: '0 0 * * *', changeNotifications: null };
    const edit = (changeNotifications) => ui.scheduleUpdateBody(schedule, { name: 'Homepage', url: 'https://example.com/', cron: '0 0 * * *', changeNotifications });
    expect(edit({ email: 'off' })).toEqual({});
    expect(edit({ email: 'daily', minWords: 1, ignoreNumbers: false, ignoreSelectors: [] }))
      .toEqual({ changeNotifications: { email: 'daily', minWords: 1, ignoreNumbers: false, ignoreSelectors: [] } });
  });

  it('removes a setting that would say nothing', () => {
    expect(ui.changes_isEmpty(watch())).toBe(true);
    for (const fields of [{ email: 'daily' }, { minWords: 2 }, { ignoreNumbers: true }, { ignoreSelectors: ['.a'] }, { muted: true }]) {
      expect(ui.changes_isEmpty(watch(fields))).toBe(false);
    }
  });
});

describe('which setting covers a page', () => {
  const cover = (watches, scheduleId = null) => ui.changes_cover(watches, URL_, 'example.com', scheduleId);

  it('takes the schedule before the site, and keeps the page apart', () => {
    const own = watch({ muted: true });
    expect(cover([bySite, bySchedule, own], SCHEDULE)).toEqual({ own, by: bySchedule });
    expect(cover([bySite, bySchedule])).toEqual({ own: null, by: bySite });
    expect(cover([bySchedule, watch({ target: 'https://example.com/' })])).toEqual({ own: null, by: null });
  });

  it('a schedule without emails keeps those of the site away', () => {
    expect(cover([bySite, { ...bySchedule, email: 'off' }], SCHEDULE)).toEqual({ own: null, by: null });
  });

  it('says it in one sentence', () => {
    const sentence = (own, by) => ui.changes_sentence({ own, by });
    expect(sentence(null, null)).toBe('');
    expect(sentence(null, bySchedule)).toBe('Changes on this page are sent once a day, by the schedule Competitor pricing.');
    expect(sentence(null, bySite)).toBe('Changes on this page are sent as they happen, by the site example.com.');
    expect(sentence(watch({ email: 'daily' }), bySite)).toBe('Changes on this page are sent once a day.');
    expect(sentence(watch({ email: 'weekly' }), bySite)).toBe('Changes on this page are sent once a week.');
    expect(sentence(watch(), bySite)).toBe('WRL sends no emails about this page.');
    expect(sentence(watch(), null)).toBe('');
    expect(sentence(watch({ email: 'daily', muted: true }), bySite)).toBe('This page is muted. WRL sends no emails and no webhook events about it.');
  });

  it('links each setting to where it can be changed', () => {
    expect(ui.changes_editHref(bySchedule)).toBe('#/schedules?edit=' + SCHEDULE);
    expect(ui.changes_editHref(bySite)).toBe('#/sites/example.com/settings?section=changes');
    expect(ui.changes_editHref(watch())).toBe('#/sites/example.com/history?url=' + encodeURIComponent(URL_));
  });
});

describe('texts', () => {
  it('names how often', () => {
    expect(['off', 'weekly', 'daily', 'immediate'].map(ui.changes_howOften)).toEqual(['off', 'once a week', 'once a day', 'as it happens']);
  });

  it('says when the weekly email comes, and that it comes on a quiet week too (phase 0362)', () => {
    expect(CHANGES_JS).toContain("label: 'Once a week, on Monday, also when nothing changed'");
  });

  it('says on the Notifications page which weekly email is which (phase 0362)', () => {
    expect(ui.notificationDescription('weekly_digest')).toBe('How many captures were made and failed, on Mondays. What changed on a page is in the emails about page changes.');
    expect(ui.notificationDescription('page_changes')).toBe('What changed on the pages you watch: once a week, once a day or as it happens. Only for the schedules, sites and pages where you turned it on.');
  });

  it('says what keeps the emails away', () => {
    expect(ui.changes_blockedText('no_address')).toBe('Verify your email address on the Notifications page first. Until then no emails are sent.');
    expect(ui.changes_blockedText('not_verified')).toBe('Verify your email address on the Notifications page first. Until then no emails are sent.');
    expect(ui.changes_blockedText('unsubscribed')).toBe('Emails about page changes are turned off for your account.');
    expect(ui.changes_blockedText(null)).toBe('');
  });

  it('sees that a page changed in each of its last 5 captures', () => {
    const versions = (...counts) => counts.map((n) => ({ captures: Array(n).fill({}) }));
    expect(ui.changes_restless(versions(1, 1, 1, 1, 1, 3))).toBe(true);
    expect(ui.changes_restless(versions(1, 1, 1, 1, 1))).toBe(false);
    expect(ui.changes_restless(versions(1, 2, 1, 1, 1, 1))).toBe(false);
  });
});
