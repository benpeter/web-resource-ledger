// tva
// The consent and privacy notices of well-known tools are no change of a page (phase
// 0361). They depend on the city WRL opens the page from. The capture keeps them, and
// its text hash is the one from before.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture } from '../src/db.js';
import { detectChange, pageText, textHash } from '../src/change-detection.js';
import { reportChange } from '../src/change-notifications.js';
import { saveWatch } from '../src/change-watches.js';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { seedApiKey, seedWebhook, cleanDb, TEST_TENANT_KEY } from './fixtures.js';

const PAGE = 'https://example.com/pricing';
const PLANS = '<h1>Plans</h1><p>Team plan $49 per month</p>';
const id = (n) => `cap_${String(n).padStart(32, '0')}`;
const at = (n) => `2026-12-26T0${n}:00:00.000Z`;
const html = (body) => `<html><head><title>Plans</title></head><body>${body}</body></html>`;

let sent;
let testEnv;

async function store(n, body, url = PAGE) {
  await createCapture(env.DB, id(n), url, '1.2.3.4', 'default');
  await env.DB.prepare('UPDATE captures SET created_at = ?, completed_at = ? WHERE id = ?').bind(at(n), at(n), id(n)).run();
  const artifacts = { html: `captures/${id(n)}/rendered.html`, text: `captures/${id(n)}/text.txt` };
  await env.BUCKET.put(artifacts.html, html(body));
  await env.BUCKET.put(artifacts.text, pageText(html(body)));
  await completeCapture(env.DB, id(n), artifacts, null, 'full', { httpStatus: 200 });
}

/** Capture n, compared and reported as the queue consumer does. */
async function capture(n, body) {
  await store(n, body);
  await detectChange(testEnv, id(n));
  return reportChange(testEnv, id(n));
}

const row = (n) => env.DB.prepare('SELECT text_hash, text_changed, changed_places FROM captures WHERE id = ?').bind(id(n)).first();
const events = async () => (await env.DB.prepare('SELECT * FROM change_events ORDER BY created_at, rowid').all()).results;
const watchPage = (fields = {}) => saveWatch(env.DB, 'default', 'page', PAGE, fields, new Date(at(0)));

beforeEach(async () => {
  sent = [];
  testEnv = { ...env, WEBHOOK_QUEUE: { async send(message) { sent.push(message); } } };
  await cleanDb(env.DB);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: 'default', scopes: ['capture', 'read'] });
});

describe('the box of a consent tool', () => {
  // The first three are from captures of asana.com, trello.com and clickup.com
  it.each([
    ['OneTrust', '<div id="onetrust-consent-sdk" data-nosnippet="true"><div id="onetrust-pc-sdk" class="ot-hide"><h2>Privacy Preference Center</h2><p>When you visit any website, it may store</p></div></div>'],
    ['the OneTrust button', '<div class="footer-links"><button id="ot-button-show-settings" type="button"><span>Your CA Privacy Choices</span></button></div>'],
    ['the Atlassian policy link', '<ul><li class="atl-policy-link-container"><a href="http://" class="atl-policy-link">Your California Privacy Choices</a></li></ul>'],
    ['Cookiebot', '<div id="CybotCookiebotDialog"><p>This website uses cookies</p></div>'],
    ['Usercentrics', '<div id="usercentrics-root"><p>Privacy settings</p></div>'],
    ['Didomi', '<div id="didomi-host"><div id="didomi-popup"><p>We care about your privacy</p></div></div>'],
    ['Sourcepoint', '<div id="sp_message_container_1204"><p>We value your privacy</p></div>'],
    ['TrustArc', '<div id="truste-consent-track"><p>Cookie preferences</p></div>'],
    ['Osano', '<div class="osano-cm-window"><div class="osano-cm-dialog"><p>This website stores data such as cookies</p></div></div>'],
    ['Quantcast', '<div id="qc-cmp2-container"><p>We and our 1,204 partners</p></div>'],
  ])('is no change: %s', async (_, box) => {
    await watchPage();
    await capture(1, PLANS);
    expect(await capture(2, PLANS + box)).toBeNull();
    expect(await row(2)).toMatchObject({ text_changed: 0, changed_places: null });
    expect(await capture(3, PLANS)).toBeNull();
    expect(await events()).toEqual([]);
  });

  it('stays in the capture: its text and its hash have the words', async () => {
    await capture(1, PLANS);
    const body = `${PLANS}<div id="onetrust-consent-sdk"><p>We use cookies</p></div>`;
    await capture(2, body);
    expect((await row(2)).text_hash).toBe(await textHash(html(body)));
    expect((await row(2)).text_hash).not.toBe((await row(1)).text_hash);
  });

  it('is left out next to a real change', async () => {
    await watchPage();
    await capture(1, `<div id="onetrust-consent-sdk"><p>We value your privacy</p></div>${PLANS}`);
    const change = await capture(2, `<div id="onetrust-consent-sdk"><p>Reject all $5</p></div>${PLANS.replace('$49', '$59')}`);
    expect(change).toMatchObject({ addedWords: 1, removedWords: 1, placeCount: 1 });
    expect(change.places[0].after).toContain('Team plan $59');
    expect(JSON.stringify(change)).not.toMatch(/privacy|Reject/);
  });

  it('is left out with rules of your own too', async () => {
    await watchPage({ ignoreSelectors: ['.clock'] });
    await capture(1, `${PLANS}<p class="clock">12:01</p>`);
    expect(await capture(2, `${PLANS}<p class="clock">12:02</p><div id="onetrust-consent-sdk"><p>We use cookies</p></div>`)).toBeNull();
  });

  it('is no version in the page history, and each capture has the hash of its own text', async () => {
    const box = '<div id="onetrust-consent-sdk"><p>We use cookies</p></div>';
    await capture(1, PLANS);
    await capture(2, PLANS + box);
    const res = await SELF.fetch(`https://worker.test/v1/sites/example.com/history?url=${encodeURIComponent(PAGE)}`, { headers: { Authorization: `Bearer ${TEST_TENANT_KEY}` } });
    const { versions } = await res.json();
    expect(versions).toHaveLength(1);
    const hashes = [await textHash(html(PLANS + box)), await textHash(html(PLANS))];
    expect(versions[0].captures.map((c) => c.textHash)).toEqual(hashes);
    expect(versions[0].textHash).toBe(hashes[1]);
    // eslint-disable-next-line no-new-func
    const csv = new Function(`${SITES_JS}\nreturn sites_historyCsv;`)()({ url: PAGE, versions });
    expect(csv.split('\n').slice(1).map((line) => line.split(',')[5])).toEqual([...hashes].reverse());
  });

  it('is still left out when the page has a picture of 4 MB in it', async () => {
    const picture = `<img alt="" src="data:image/png;base64,${'A'.repeat(4 * 1024 * 1024)}">`;
    await capture(1, picture + PLANS);
    await capture(2, `${picture}${PLANS}<div id="onetrust-consent-sdk"><p>We use cookies</p></div>`);
    expect((await row(2)).text_changed).toBe(0);
  });
});

describe('text that the page hides', () => {
  it('is compared: a click can open it', async () => {
    await watchPage();
    const page = (price) => `${PLANS}<div class="yearly" style="display:none"><p>Team plan ${price} per year</p></div>`;
    await capture(1, page('$490'));
    expect((await capture(2, page('$590'))).places[0].after).toContain('Team plan $590 per year');
  });
});

describe('the first run after the deploy', () => {
  /** Captures as the Worker before this phase left them: with a hash, without places. */
  const before = async (n, body, url) => {
    await store(n, body, url);
    await env.DB.prepare('UPDATE captures SET text_hash = ?, text_changed = 0 WHERE id = ?').bind(await textHash(html(body)), id(n)).run();
  };

  it('has the hash it had before', async () => {
    const body = '<h1>Plans</h1><p>Team plan $49</p><div id="onetrust-consent-sdk"><p>We use cookies</p></div>';
    expect(await textHash(html(body))).toBe('sha256:561008a0c7919db22e8817f1deb2822e631f35256a9b2364ee3f84d38296fedc');
  });

  it('reports no page that stayed the same', async () => {
    await watchPage();
    await seedWebhook(env.DB, `whk_${'a'.repeat(32)}`, { events: ['capture.changed'] });
    const pages = [
      PLANS,
      `${PLANS}<div id="onetrust-consent-sdk"><p>We use cookies</p></div>`,
      `${PLANS}<div hidden>Session 1</div><style>.a{}</style><noscript>No script</noscript>`,
    ];
    for (const body of pages) {
      await env.DB.prepare('DELETE FROM captures').run();
      await before(1, body);
      expect(await capture(2, body)).toBeNull();
    }
    expect(await events()).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('reports a page that changed, once', async () => {
    await watchPage();
    await before(1, PLANS);
    expect(await capture(2, PLANS.replace('$49', '$59'))).toMatchObject({ kind: 'text', placeCount: 1 });
    expect(await capture(3, PLANS.replace('$49', '$59'))).toBeNull();
    expect(await events()).toHaveLength(1);
  });
});
