// tva
/**
 * The Qualified Timestamps (eIDAS) choice in the dashboard (phase 0285): the
 * capture form, the bulk list, the schedule forms and the site settings each
 * have a select with three states. Pure helpers are pulled out of the view
 * strings the way test/ui-submit.test.js does.
 */

import { describe, it, expect } from 'vitest';
import { BILLING_JS } from '../src/ui/ui-billing.js';
import { QUALIFIED_JS } from '../src/ui/ui-qualified.js';
import { SETTINGS_JS } from '../src/ui/ui-settings.js';
import { SUBMIT_VIEW_JS } from '../src/ui/ui-submit.js';
import { SCHEDULES_JS } from '../src/ui/ui-schedules.js';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { htmlDashboard } from '../src/ui/ui-shell.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

describe('the select', () => {
  const accountLabel = evalFromSource(QUALIFIED_JS, 'qualified_accountLabel');
  const toValue = evalFromSource(QUALIFIED_JS, 'qualified_toValue');
  const fromValue = evalFromSource(QUALIFIED_JS, 'qualified_fromValue');

  it('names the state of the account setting, once it is known', () => {
    expect(accountLabel(true)).toBe('Use the account setting (on)');
    expect(accountLabel(false)).toBe('Use the account setting (off)');
    expect(accountLabel(null)).toBe('Use the account setting');
  });

  it('turns the stored choice into an option and back', () => {
    for (const stored of [null, true, false]) expect(fromValue(toValue(stored))).toBe(stored);
    expect(toValue(undefined)).toBe('account');
  });

  it('has three options, the stored one selected', () => {
    const doc = { createElement: (tag) => ({ tag, children: [], appendChild(el) { this.children.push(el); } }) };
    // eslint-disable-next-line no-new-func
    const select = new Function('document', QUALIFIED_JS + '\nreturn qualified_select;')(doc);
    const el = select('some-id', false);
    expect(el.id).toBe('some-id');
    expect(el.children.map((o) => o.textContent)).toEqual(['Use the account setting', 'Always', 'Never']);
    expect(el.value).toBe('never');
  });
});

describe('the price', () => {
  it('is the same words in the account setting and at every select', () => {
    expect(evalFromSource(QUALIFIED_JS, 'QUALIFIED_PRICE')).toBe('First 50/month free, then EUR 0.10/capture');
    for (const source of [SETTINGS_JS, SCHEDULES_JS, SITES_JS]) expect(source).toContain('QUALIFIED_PRICE');
    // qualified_row adds it
    expect(SUBMIT_VIEW_JS.match(/qualified_row\(/g)).toHaveLength(2);
    expect(SETTINGS_JS).not.toContain('then EUR 0.10/capture');
  });
});

describe('the question before they are on for the whole account', () => {
  const question = (usageData, now) => evalFromSource(BILLING_JS + QUALIFIED_JS, 'qualified_question')(usageData, now);
  const PRICE = 'Turn on qualified timestamps for every capture? 50 a month are free, then they cost EUR 0.10 each.';
  const usage = (used, hasPaymentMethod = true) => ({ hasPaymentMethod, captures: { used } });
  // Ten of the 31 days of December are over
  const now = new Date('2026-12-11T00:00:00.000Z');

  it('names the price and what it comes to at the pace of this month', () => {
    expect(question(usage(2000), now)).toBe(`${PRICE} At this month's pace, about 6,200 captures, that is about EUR 615.00 a month.`);
  });

  it('says when they stay free', () => {
    expect(question(usage(10), now)).toBe(`${PRICE} At this month's pace, about 31 captures, they stay free.`);
  });

  it('counts the first day of a month as a whole one', () => {
    expect(question(usage(10), new Date('2026-12-01T00:20:00.000Z'))).toContain('about 310 captures, that is about EUR 26.00 a month.');
  });

  it('has only the price before the first capture of a month, and when the usage is not known', () => {
    expect(question(usage(0), now)).toBe(PRICE);
    expect(question(null, now)).toBe(PRICE);
  });

  it('says that an account without a payment method pays nothing', () => {
    expect(question(usage(120, false), now)).toBe(`${PRICE} Without a payment method you are charged nothing.`);
  });

  it('is what the settings ask', () => {
    expect(SETTINGS_JS.match(/qualified_question\(usageData/g)).toHaveLength(1);
    expect(SETTINGS_JS).not.toContain('First 50/month are free');
  });
});

describe('request bodies', () => {
  it('a capture and a batch send the choice only when one was made', () => {
    const captureBody = evalFromSource(SUBMIT_VIEW_JS, 'submit_captureBody');
    expect(captureBody('https://example.com/', null)).toEqual({ url: 'https://example.com/' });
    expect(captureBody('https://example.com/', false)).toEqual({ url: 'https://example.com/', qualifiedTimestamp: false });
    const batchBody = evalFromSource(SUBMIT_VIEW_JS, 'bulk_batchBody');
    expect(batchBody(['https://example.com/'], null)).toEqual({ urls: [{ url: 'https://example.com/' }] });
    expect(batchBody(['https://example.com/'], true)).toEqual({ urls: [{ url: 'https://example.com/' }], qualifiedTimestamp: true });
  });

  it('Capture on a page of a site sends the choice of the site', () => {
    const sent = [];
    const doc = { createElement: () => ({ setAttribute() {}, addEventListener(type, fn) { this[type] = fn; } }) };
    // eslint-disable-next-line no-new-func
    const press = new Function('document', 'sent', SUBMIT_VIEW_JS + SITES_JS + `
      sites_send = function(path, method, body) { sent.push(body); return new Promise(function() {}); };
      return function(qualified) {
        _sitesQualified = qualified;
        sites_captureButton('https://example.com/a', 'Capture', {}).click();
      };`)(doc, sent);
    press(true);
    press(null);
    expect(sent).toEqual([{ url: 'https://example.com/a', qualifiedTimestamp: true }, { url: 'https://example.com/a' }]);
  });

  it("the page history reads the site's choice, so its button never sends the one of another site", async () => {
    const doc = { getElementById: () => ({ textContent: '', removeAttribute() {} }) };
    // eslint-disable-next-line no-new-func
    const open = new Function('document', SITES_JS + `
      var asked = [];
      apiFetch = function(path) {
        asked.push(path);
        var data = path.indexOf('/history') > 0 ? { versions: [] } : { settings: { qualifiedTimestamp: false } };
        if (path.indexOf('unknown') > 0 && path.indexOf('/history') < 0) return Promise.resolve({ ok: false, status: 404, json: function() { return Promise.resolve({}); } });
        return Promise.resolve({ ok: true, status: 200, json: function() { return Promise.resolve(data); } });
      };
      return function(host) {
        _sitesQualified = true; // the site opened before
        return new Promise(function(done) {
          sites_buildHistory = function() { done({ choice: _sitesQualified, asked: asked }); };
          mountPageHistory(host, 'https://' + host + '/a');
        });
      };`)(doc);
    const shown = await open('example.com');
    expect(shown.choice).toBe(false);
    expect(shown.asked).toContain('/v1/sites/example.com');
    expect((await open('unknown.example')).choice).toBe(null);
  });

  it('a schedule edit sends the choice when it differs, null included', () => {
    const updateBody = evalFromSource(SCHEDULES_JS + SUBMIT_VIEW_JS, 'scheduleUpdateBody');
    const same = { name: 'Homepage', url: 'https://example.com/', cron: '0 * * * *' };
    const schedule = { ...same, urls: [same.url], qualifiedTimestamp: true };
    expect(updateBody(schedule, { ...same, qualifiedTimestamp: true })).toEqual({});
    expect(updateBody(schedule, { ...same, qualifiedTimestamp: null })).toEqual({ qualifiedTimestamp: null });
    expect(updateBody({ ...schedule, qualifiedTimestamp: null }, { ...same, qualifiedTimestamp: false })).toEqual({ qualifiedTimestamp: false });
    expect(updateBody({ ...schedule, qualifiedTimestamp: null }, { ...same, qualifiedTimestamp: null })).toEqual({});
  });
});

describe('the forms', () => {
  it('each has the select, and the views read the account setting', () => {
    expect(SUBMIT_VIEW_JS).toContain("qualified_select('capture-qualified', null)");
    expect(SUBMIT_VIEW_JS).toContain("qualified_select('bulk-qualified', null)");
    expect(SCHEDULES_JS).toContain("qualified_select('schedule-qualified', null)");
    expect(SITES_JS).toContain("qualified_select('site-qualified', s.qualifiedTimestamp)");
    for (const source of [SUBMIT_VIEW_JS, SCHEDULES_JS, SITES_JS]) expect(source).toContain('qualified_loadAccount();');
  });

  it('are in the dashboard, whose script still parses', async () => {
    const script = (await htmlDashboard().text()).match(/<script>([\s\S]*)<\/script>/)[1];
    expect(script).toContain('function qualified_select(');
    // eslint-disable-next-line no-new-func
    expect(() => new Function(script)).not.toThrow();
  });
});
