// tva
/**
 * hidden-text.test.js -- what a page hides, noted by the real browser (phase 0379)
 *
 * Each word of fixtures/hidden-text.html says whether a visitor sees it without pressing
 * anything. The capture gets a note about that, which is in no signed file. /plans.html
 * has a price that is there at once and one behind a switch.
 */

import { env } from 'cloudflare:test';
import { describe, it, expect, beforeEach, inject } from 'vitest';
import { unzipSync } from 'fflate';
import { performCapture } from '../../src/capture.js';
import { comparedText, detectChange, pageText } from '../../src/change-detection.js';
import { reportChange } from '../../src/change-notifications.js';
import { saveWatch } from '../../src/change-watches.js';
import { hiddenWords } from '../../src/hidden-text.js';
import { createCapture, getCapture } from '../../src/db.js';
import { cleanDb } from '../fixtures.js';
import { ensureBrowserSession } from './browser.js';

const base = `http://127.0.0.1:${inject('testServerPort')}`;
let count = 0;

async function capture(url) {
  const captureId = `cap_${String(++count).padStart(32, '0')}`;
  await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
  await performCapture(env, url, '127.0.0.1', captureId, 'default');
  const record = await getCapture(env.DB, captureId);
  expect(record).toMatchObject({ status: 'complete', renderQuality: 'full' });
  return record;
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await ensureBrowserSession();
});

describe('the note about hidden text', () => {
  it('has each word of the page right', async () => {
    const { artifacts } = await capture(`${base}/hidden-text.html`);
    const { text, marked } = await comparedText(env, artifacts);
    const words = text.split(' ');
    const hidden = hiddenWords(marked);
    expect(hidden).toHaveLength(words.length);
    expect(words.filter((_, i) => hidden[i])).toEqual(words.filter((word) => word.startsWith('hid-')));
    expect(words.filter((_, i) => !hidden[i])).toEqual(words.filter((word) => word.startsWith('vis-')));
    expect(words).toHaveLength(28);
  }, 120_000);

  it('is in no signed file, and the HTML has no marks', async () => {
    const { artifacts, wacz } = await capture(`${base}/hidden-text.html`);
    const html = await (await env.BUCKET.get(artifacts.html)).text();
    expect(html).toContain('<p class="none">hid-display <b>hid-display-child</b></p>');
    expect(await (await env.BUCKET.get(artifacts.text)).text()).toBe(pageText(html));
    const note = await (await env.BUCKET.get(artifacts.hidden)).text();
    expect(note.length).toBeLessThan(200);
    const files = unzipSync(new Uint8Array(await (await env.BUCKET.get(wacz.key)).arrayBuffer()));
    expect(Object.keys(files).filter((name) => /hidden/.test(name))).toEqual([]);
    for (const bytes of Object.values(files)) expect(new TextDecoder().decode(bytes)).not.toContain('"flips"');
  }, 120_000);

  it.each(['whole', 'breaks', 'slow'])('is left out when it would say nothing or fails, and the capture goes on: %s', async (mode) => {
    const { artifacts } = await capture(`${base}/hidden-text.html?mode=${mode}`);
    expect(artifacts.html).toBeTruthy();
    expect(artifacts.hidden).toBeUndefined();
  }, 120_000);

  it('tells a new price behind a switch from one that shows', async () => {
    const page = `${base}/plans.html`;
    await saveWatch(env.DB, 'default', 'page', page, {}, new Date(0));
    const after = async (query) => {
      await fetch(`${page}?${query}`);
      const { captureId } = await capture(page);
      await detectChange(env, captureId);
      return reportChange(env, captureId);
    };
    expect(await after('monthly=$49&yearly=$490')).toBeNull();
    expect(await after('monthly=$49&yearly=$490')).toBeNull();
    const hidden = await after('yearly=$590');
    expect(hidden).toMatchObject({ hiddenOnly: true, placeCount: 1, places: [{ hidden: true }] });
    expect(hidden.after).toContain('Team $590 per year');
    const visible = await after('monthly=$59');
    expect(visible).toMatchObject({ hiddenOnly: false, placeCount: 1 });
    expect(visible.after).toContain('Team $59 per month');
  }, 240_000);
});
