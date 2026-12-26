// tva
// Text that a page hides (phase 0379): it counts as a change unless a setting says
// otherwise, and a report says when nothing else changed. The renderer notes which
// elements were hidden (test/integration/hidden-text.test.js), so the notes here are
// made by hand: `hidden` starts hidden text, `data-shown` ends it inside of it.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture, upsertNotificationPreferences } from '../src/db.js';
import { detectChange, pageText, sameText } from '../src/change-detection.js';
import { reportChange } from '../src/change-notifications.js';
import { saveWatch } from '../src/change-watches.js';
import { sendChangeEmails } from '../src/change-emails.js';
import { seedApiKey, seedWebhook, cleanDb, TEST_TENANT_KEY } from './fixtures.js';

const PAGE = 'https://example.com/pricing';
const NOTE = 'Only text that the page hides has changed. A visitor sees it after a click, or not at all.';
const id = (n) => `cap_${String(n).padStart(32, '0')}`;
const at = (n) => `2026-12-26T0${n}:00:00.000Z`;
const html = (body) => `<!DOCTYPE html><html><head><title>Plans</title></head><body>${body}</body></html>`;
const gap = '<p>All plans have unlimited projects, guests and single sign-on for everybody</p>';
/** A page with a price that is there at once, and one behind a switch. */
const plans = (monthly, yearly) => `<h1>Plans</h1><p>Team ${monthly} per month</p>${gap}<div hidden><p>Team ${yearly} per year</p></div><p>Contact us</p>`;

let sent;
let emails;
let testEnv;

/** What the renderer writes down about a page. */
function noteOf(body) {
  const tags = html(body).match(/<[a-z][^>]*>/g);
  return { elements: tags.length, flips: tags.flatMap((tag, i) => (/ (hidden|data-shown)/.test(tag) ? [i] : [])) };
}

/** Capture n, compared and reported as the queue consumer does. note: null for a capture from before this phase. */
async function capture(n, body, { note = noteOf(body) } = {}) {
  await createCapture(env.DB, id(n), PAGE, '1.2.3.4', 'default');
  const artifacts = { html: `captures/${id(n)}/rendered.html`, text: `captures/${id(n)}/text.txt` };
  await env.BUCKET.put(artifacts.html, html(body));
  await env.BUCKET.put(artifacts.text, pageText(html(body)));
  if (note) {
    artifacts.hidden = `captures/${id(n)}/hidden.json`;
    await env.BUCKET.put(artifacts.hidden, JSON.stringify(note));
  }
  await completeCapture(env.DB, id(n), artifacts, null, 'full', { httpStatus: 200 });
  await env.DB.prepare('UPDATE captures SET created_at = ?, completed_at = ? WHERE id = ?').bind(at(n), at(n), id(n)).run();
  await detectChange(testEnv, id(n));
  const change = await reportChange(testEnv, id(n));
  await env.DB.prepare('UPDATE change_events SET created_at = ? WHERE capture_id = ?').bind(at(n), id(n)).run();
  return change;
}

const watchPage = (fields = {}) => saveWatch(env.DB, 'default', 'page', PAGE, fields, new Date(at(0)));
const events = async () => (await env.DB.prepare('SELECT * FROM change_events ORDER BY created_at, rowid').all()).results;
const headers = { Authorization: `Bearer ${TEST_TENANT_KEY}` };

beforeEach(async () => {
  sent = [];
  emails = [];
  testEnv = {
    ...env,
    VERIFICATION_BASE_URL: 'https://api.webresourceledger.com',
    WEBHOOK_QUEUE: { async send(message) { sent.push(message); } },
    EMAIL_QUEUE: { async send(message) { emails.push(message); } },
  };
  await cleanDb(env.DB);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: 'default', scopes: ['capture', 'read'] });
});

describe('what a change report knows about hidden text', () => {
  beforeEach(() => watchPage());

  it('says when only hidden text changed', async () => {
    await capture(1, plans('$49', '$490'));
    const change = await capture(2, plans('$49', '$590'));
    expect(change).toMatchObject({ kind: 'text', hiddenOnly: true, addedWords: 1, removedWords: 1, placeCount: 1 });
    expect(change.places).toEqual([{ before: expect.stringContaining('Team $490 per year'), after: expect.stringContaining('Team $590 per year'), hidden: true }]);
  });

  it('says when a visitor sees the change', async () => {
    await capture(1, plans('$49', '$490'));
    const change = await capture(2, plans('$59', '$490'));
    expect(change).toMatchObject({ hiddenOnly: false, placeCount: 1 });
    expect(change.places).toEqual([{ before: expect.stringContaining('Team $49 per month'), after: expect.stringContaining('Team $59 per month') }]);
  });

  it('shows what a visitor sees first, in each group those with a price first', async () => {
    const page = (word, monthly, yearly) => `<div hidden><p>${word} secret</p>${gap}<p>Team ${yearly} per year</p></div>${gap}<p>${word} title</p>${gap}<p>Team ${monthly} per month</p>`;
    await capture(1, page('old', '$49', '$490'));
    const { hiddenOnly, places, placeCount, after } = await capture(2, page('new', '$59', '$590'));
    expect({ hiddenOnly, placeCount }).toEqual({ hiddenOnly: false, placeCount: 4 });
    expect(places.map((place) => [/Team \$\d+ per \w+|new \w+/.exec(place.after)[0], place.hidden])).toEqual([
      ['Team $59 per month', undefined], ['new title', undefined], ['Team $590 per year', true],
    ]);
    // Still the first place on the page
    expect(after).toContain('new secret');
  });

  it('knows text that shows inside of a hidden element', async () => {
    const page = (price) => `<div hidden>Plans <p data-shown>Team ${price} per month</p></div>${gap}`;
    await capture(1, page('$49'));
    expect(await capture(2, page('$59'))).toMatchObject({ hiddenOnly: false });
  });

  it('counts a hidden text that is shown with other words now', async () => {
    await capture(1, `${gap}<p hidden>Team $49</p>`);
    expect(await capture(2, `${gap}<p>Team $59</p>`)).toMatchObject({ hiddenOnly: false });
  });

  it('does not say so when a visible text is gone that is hidden right next to it too', async () => {
    const sale = (hidden) => `<p${hidden}>Summer sale</p>`;
    await capture(1, `${gap}${sale('')}${sale(' hidden')}${gap}`);
    expect(await capture(2, `${gap}${sale(' hidden')}${gap}`)).toMatchObject({ hiddenOnly: false, removedWords: 2 });
  });

  it('does not take a text for changed that is only shown or hidden now', async () => {
    const slides = (first, second) => `${gap}<p${first}>Summer sale</p><p${second}>New: teams</p>`;
    await capture(1, slides('', ' hidden'));
    expect(await capture(2, slides(' hidden', ''))).toBeNull();
  });

  it('leaves out templates, scripts and the notices of consent tools', async () => {
    const page = (price, n) => `<noscript><p>none</p></noscript><template><p>t</p><i>t</i></template><script>a = ${n}</script>`
      + `<div id="onetrust-consent-sdk"><p>We use ${n} cookies</p><p hidden>Details ${n}</p></div>${plans('$49', price)}`;
    // The browser has the elements of a template and of noscript in no list
    const note = (body) => ({ elements: noteOf(body).elements - 3, flips: noteOf(body).flips.map((i) => i - 3) });
    await capture(1, page('$490', 1), { note: note(page('$490', 1)) });
    const change = await capture(2, page('$590', 2), { note: note(page('$590', 2)) });
    expect(change).toMatchObject({ hiddenOnly: true, placeCount: 1 });
    expect(change.after).toContain('Team $590 per year');
  });

  it('knows nothing about a file and a text over 500 KB', async () => {
    const long = (word) => `<p>${`${word} `.repeat(110_000)}</p>${plans('$49', '$490')}`;
    await capture(1, long('older'));
    expect(await capture(2, long('newer'))).toMatchObject({ addedWords: null, places: [], hiddenOnly: null });
  });
});

describe('ignoreHidden', () => {
  it('is off by default', async () => {
    expect(await watchPage()).toMatchObject({ ignoreHidden: false });
  });

  it('reports no change of hidden text, and the visible one next to it alone', async () => {
    await watchPage({ ignoreHidden: true });
    await capture(1, plans('$49', '$490'));
    expect(await capture(2, plans('$49', '$590'))).toBeNull();
    const change = await capture(3, plans('$59', '$690'));
    expect(change).toMatchObject({ previousCaptureId: id(1), hiddenOnly: false, addedWords: 1, removedWords: 1, placeCount: 1 });
    expect(change.after).toContain('Team $59 per month');
    expect(change.places).toHaveLength(1);
  });

  it('counts only the words a visitor sees for minWords', async () => {
    await watchPage({ ignoreHidden: true, minWords: 3 });
    const page = (words, hidden) => `${gap}<p>${words}</p><p hidden>${hidden}</p>`;
    await capture(1, page('one', 'a'));
    expect(await capture(2, page('one two three', 'b c d e f g'))).toBeNull();
    expect(await capture(3, page('one two three four', 'h'))).toMatchObject({ addedWords: 3, removedWords: 0 });
  });

  it('works together with the other rules', async () => {
    await watchPage({ ignoreHidden: true, ignoreNumbers: true, ignoreSelectors: ['.clock'] });
    const page = (n, word, hidden) => `<p class="clock">${n} <i hidden>${n}</i></p>${gap}<p>${n} teams ${word}</p><p hidden>${hidden}</p>`;
    await capture(1, page(1, 'wait', 'a'));
    expect(await capture(2, page(2, 'wait', 'b'))).toBeNull();
    expect(await capture(3, page(3, 'left', 'c'))).toMatchObject({ addedWords: 1, removedWords: 1 });
  });

  it('is part of the settings in the API', async () => {
    const path = `https://worker.test/v1/change-notifications/page/${encodeURIComponent(PAGE)}`;
    const put = async (body) => {
      const res = await SELF.fetch(path, { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return { status: res.status, json: await res.json() };
    };
    expect(await put({ ignoreHidden: true })).toMatchObject({ status: 200, json: { ignoreHidden: true, ignoreNumbers: false } });
    expect(await put({ minWords: 2 })).toMatchObject({ status: 200, json: { ignoreHidden: true, minWords: 2 } });
    expect(await put({ ignoreHidden: 'yes' })).toMatchObject({ status: 400, json: { detail: "Field 'ignoreHidden' must be true or false" } });
    const list = await (await SELF.fetch('https://worker.test/v1/change-notifications', { headers })).json();
    expect(list.data).toMatchObject([{ target: PAGE, ignoreHidden: true }]);
  });

  it('has no say in what goes into a case: each version of the page belongs there', async () => {
    await watchPage({ ignoreHidden: true });
    await capture(1, plans('$49', '$490'));
    await capture(2, plans('$49', '$590'));
    expect(await sameText(env, id(1), id(2))).toBe(false);
  });
});

describe('a capture without a note, or with one that does not fit', () => {
  it.each([[{}, 'without a setting for it'], [{ ignoreHidden: true }, 'with ignoreHidden']])('counts everything and says nothing about it, %j', async (fields) => {
    await watchPage(fields);
    await capture(1, plans('$49', '$490'), { note: null });
    const change = await capture(2, plans('$49', '$590'));
    expect(change).toMatchObject({ kind: 'text', hiddenOnly: null, placeCount: 1 });
    expect(change.places[0]).not.toHaveProperty('hidden');
    // The next comparison has a note on both sides
    expect((await capture(3, plans('$49', '$690')))?.hiddenOnly ?? null).toBe(fields.ignoreHidden ? null : true);
    expect(await events()).toHaveLength(fields.ignoreHidden ? 1 : 2);
  });

  it('does not use a note about other HTML', async () => {
    await watchPage({ ignoreHidden: true });
    const { elements, flips } = noteOf(plans('$49', '$490'));
    await capture(1, plans('$49', '$490'));
    expect(await capture(2, plans('$49', '$590'), { note: { elements: elements + 1, flips } })).toMatchObject({ hiddenOnly: null });
  });

  it('starts no wave of reports after the deploy', async () => {
    await watchPage();
    await seedWebhook(env.DB, `whk_${'a'.repeat(32)}`, { events: ['capture.changed'] });
    // As the Worker before this phase left it, then two captures of the same page
    await capture(1, plans('$49', '$490'), { note: null });
    expect(await capture(2, plans('$49', '$490'))).toBeNull();
    expect(await capture(3, plans('$49', '$490'))).toBeNull();
    expect(await events()).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('has the settings of before the deploy count hidden text as they did', async () => {
    await env.DB.prepare(
      `INSERT INTO change_watches (id, tenant_id, scope, target, email, created_at, updated_at) VALUES ('wat_old', 'default', 'page', ?, 'daily', ?, ?)`,
    ).bind(PAGE, at(0), at(0)).run();
    await capture(1, plans('$49', '$490'));
    expect(await capture(2, plans('$49', '$590'))).toMatchObject({ kind: 'text', placeCount: 1 });
  });
});

describe('where it says that only hidden text changed', () => {
  const tick = (hour) => sendChangeEmails(testEnv, new Date(hour.includes('T') ? hour : `2026-12-26T${hour}:00.000Z`));
  beforeEach(() => upsertNotificationPreferences(env.DB, 'default', { email: 'owner@example.com', emailVerified: true }));

  it('the email about one page: in the subject, the preview and the text', async () => {
    await watchPage({ email: 'immediate' });
    await capture(1, plans('$49', '$490'));
    await capture(2, plans('$49', '$590'));
    await tick('02:15');
    expect(emails).toMatchObject([{ subject: 'example.com/pricing changed, only in hidden text' }]);
    expect(emails[0].text).toContain(`\n${NOTE}\nDifference: 1 word added, 1 word removed\n`);
    expect(emails[0].text).not.toContain('Hidden on the page');
    expect(emails[0].html.indexOf(NOTE)).toBeLessThan(emails[0].html.indexOf('<h1'));
    expect(emails[0].html.split(NOTE)).toHaveLength(3);
  });

  it('not when a visitor sees a change too, which marks the hidden place', async () => {
    await watchPage({ email: 'immediate' });
    await capture(1, plans('$49', '$490'));
    await capture(2, plans('$59', '$590'));
    await tick('02:15');
    expect(emails).toMatchObject([{ subject: 'example.com/pricing changed' }]);
    expect(emails[0].text).not.toContain(NOTE);
    const [, visible, hidden] = /removed\n\n([\s\S]*?)\n\n([\s\S]*?)\n\nCompare/.exec(emails[0].text);
    expect(visible).toMatch(/^Before: .*\$49 per month.*\nNow: {4}.*\$59 per month/);
    expect(hidden).toMatch(/^Hidden on the page:\nBefore: .*\$490 per year.*\nNow: {4}.*\$590 per year/);
  });

  it.each(['daily', 'weekly'])('the %s email, for all changes of the page together', async (email) => {
    await watchPage({ email });
    await capture(1, plans('$49', '$490'));
    await capture(2, plans('$49', '$590'));
    await capture(3, plans('$49', '$690'));
    const next = email === 'daily' ? '2026-12-27T07:00:00.000Z' : '2026-12-28T07:00:00.000Z';
    await tick(next);
    expect(emails[0].text).toContain(`${PAGE} (changed 2 times)\n  ${NOTE}\n`);
  });

  it('not when one of several changes was visible', async () => {
    await watchPage({ email: 'daily' });
    await capture(1, plans('$49', '$490'));
    await capture(2, plans('$59', '$490'));
    await capture(3, plans('$59', '$590'));
    await tick('2026-12-27T07:00:00.000Z');
    expect(emails[0].text).toContain('(changed 2 times)');
    expect(emails[0].text).not.toContain(NOTE);
  });

  it('the webhook event', async () => {
    await seedWebhook(env.DB, `whk_${'a'.repeat(32)}`, { events: ['capture.changed'] });
    await capture(1, plans('$49', '$490'));
    await capture(2, plans('$49', '$590'));
    await capture(3, plans('$59', '$590'));
    expect(sent.map(({ payload }) => JSON.parse(payload).data.hiddenOnly)).toEqual([true, false]);
    expect(JSON.parse(sent[0].payload).data.places).toMatchObject([{ hidden: true }]);
  });

  it('the list of changes, and MCP', async () => {
    await capture(1, plans('$49', '$490'));
    await capture(2, plans('$49', '$590'));
    await capture(3, plans('$59', '$690'));
    const { changes } = await (await SELF.fetch('https://worker.test/v1/sites/example.com/changes', { headers })).json();
    expect(changes.map((change) => [change.captureId, change.hiddenOnly, change.places.map((place) => place.hidden ?? false)]))
      .toEqual([[id(3), false, [false, true]], [id(2), true, [true]]]);
    const res = await SELF.fetch('http://localhost/mcp', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_site_changes', arguments: { host: 'example.com' } } }),
    });
    const lines = (await res.json()).result.content[0].text.split('\n');
    expect(lines.slice(4, 7)).toEqual(['  Hidden on the page:', expect.stringContaining('$590 per year'), expect.stringContaining('$690 per year')]);
    expect(lines[8]).toBe(`  ${NOTE}`);
  });
});

describe('the note itself', () => {
  it('is in no answer about the capture, and goes with it', async () => {
    await capture(1, plans('$49', '$490'));
    const res = await SELF.fetch(`https://worker.test/v1/captures/${id(1)}`);
    expect(res.status).toBe(200);
    expect(await res.text()).not.toMatch(/hidden/i);
    expect((await SELF.fetch(`https://worker.test/v1/captures/${id(1)}/artifacts/hidden`, { headers })).status).toBe(404);
    expect(await env.BUCKET.head(`captures/${id(1)}/hidden.json`)).not.toBeNull();
    expect((await SELF.fetch(`https://worker.test/v1/captures/${id(1)}`, { method: 'DELETE', headers })).status).toBe(204);
    expect(await env.BUCKET.head(`captures/${id(1)}/hidden.json`)).toBeNull();
  });
});
