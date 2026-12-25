// tva
// The dashboard on a phone, at 400% zoom and by keyboard (phase 0346): nothing
// covers a link, the focus is never behind the header, long IDs wrap, and the
// borders and small texts have enough contrast.

import { env } from 'cloudflare:test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { completeCapture, createCapture } from '../../src/db.js';
import { ORIGIN, openDashboard } from './dashboard.js';

const EMAIL = 'compliance.department.nord@example-company.eu';
const ID = 'cap_' + 'aeaec5c50ea04c2e'.repeat(2);
const LATER_ID = 'cap_' + 'beaec5c50ea04c2e'.repeat(2);
const URL_ = 'https://www.example.org/wai/fundamentals/accessibilityintroductionwithoutanybreak/index.html';

let browser;
let page;

beforeAll(async () => {
  for (const id of [ID, LATER_ID]) {
    await env.BUCKET.put(`captures/${id}/page.html`, '<p>The same page</p>');
    await createCapture(env.DB, id, URL_, '1.2.3.4', 'layout');
    await completeCapture(env.DB, id, { html: `captures/${id}/page.html` });
  }
  ({ browser, page } = await openDashboard({ email: EMAIL, tenantId: 'layout' }));
}, 60000);
afterAll(() => browser?.close());

async function open(width, hash, heading) {
  await page.setViewportSize({ width, height: 800 });
  await page.goto(`${ORIGIN}/ui${hash}`);
  await page.reload();
  await page.getByRole('heading', { name: heading }).first().waitFor();
}

describe('the header with an email address of 45 characters', () => {
  it.each([320, 390, 640, 1280])('covers nothing at %i px', async (width) => {
    expect(EMAIL).toHaveLength(45);
    await open(width, '#/captures', 'Captures');
    const covered = await page.evaluate(() => [...document.querySelectorAll('header a, header button, .app-nav a')].filter((el) => {
      const box = el.getBoundingClientRect();
      const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return !el.contains(top);
    }).map((el) => el.textContent));
    expect(covered).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    // Where the name is cut, the whole of it is in the title
    expect(await page.locator('.site-header__username').getAttribute('title')).toBe(EMAIL);
  });
});

it.each([
  ['the page of a capture', `#/captures/${ID}`],
  ['a comparison', `#/diff/${ID}/${LATER_ID}`],
])('%s shows the whole ID and address at 320 px', async (_, hash) => {
  await open(320, hash, 'Capture Details');
  const cut = await page.evaluate(() => {
    const card = document.querySelector('.detail-card').getBoundingClientRect();
    return [...document.querySelectorAll('.detail-card *')]
      .filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > card.right)
      .map((el) => `${el.tagName} ${el.textContent.slice(0, 40)}`);
  });
  expect(cut).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

it('Shift+Tab never leaves the focus behind the header', async () => {
  await open(640, '#/settings', 'Settings');
  await page.setViewportSize({ width: 640, height: 360 });
  await page.evaluate(() => [...document.querySelectorAll('footer a')].at(-1).focus());
  const hidden = [];
  let steps = 0;
  for (; steps < 80; steps++) {
    await page.keyboard.press('Shift+Tab');
    const focused = await page.evaluate(() => {
      const el = document.activeElement;
      const header = document.querySelector('.site-header');
      return {
        inHeader: header.contains(el),
        name: el.textContent || el.id,
        behind: el.getBoundingClientRect().top < header.getBoundingClientRect().bottom,
      };
    });
    if (focused.inHeader) break;
    if (focused.behind) hidden.push(focused.name);
  }
  expect(steps).toBeGreaterThan(15);
  expect(hidden).toEqual([]);
});

it('borders of controls have a contrast of 3:1, small texts 4.5:1', async () => {
  await open(1280, '#/captures', 'Captures');
  const contrast = await page.evaluate(() => {
    const rgba = (color) => { const [r, g, b, a = 1] = color.match(/[\d.]+/g).map(Number); return [r, g, b, a]; };
    const over = (top, below) => top.slice(0, 3).map((v, i) => v * top[3] + below[i] * (1 - top[3]));
    const lum = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const background = (el) => {
      const own = rgba(getComputedStyle(el).backgroundColor);
      return own[3] === 1 || !el.parentElement ? own.slice(0, 3) : over(own, background(el.parentElement));
    };
    const ratio = (color, el) => {
      const below = background(el);
      const [a, b] = [lum(over(rgba(color), below)), lum(below)].sort((x, y) => y - x);
      return (a + 0.05) / (b + 0.05);
    };
    // A link and a line number on the grey of the page and of the comparison
    document.getElementById('view').insertAdjacentHTML('beforeend', '<p><a class="detail-url-link" href="#/x">x</a></p><div class="diff-gutter"><span class="diff-gutter-num">1</span></div>');
    const border = (selector) => { const el = document.querySelector(selector); return ratio(getComputedStyle(el).borderTopColor, el.parentElement); };
    const text = (selector) => {
      const el = document.querySelector(selector);
      const color = rgba(getComputedStyle(el).color);
      for (let at = el; at; at = at.parentElement) color[3] *= Number(getComputedStyle(at).opacity);
      return ratio(`rgba(${color})`, el);
    };
    return {
      borders: { field: border('input.input'), select: border('select'), button: border('.btn--ghost') },
      texts: { footer: text('.site-footer__heading'), link: text('.detail-url-link'), lineNumber: text('.diff-gutter-num') },
    };
  });
  for (const [what, value] of Object.entries(contrast.borders)) expect(value, what).toBeGreaterThanOrEqual(3);
  for (const [what, value] of Object.entries(contrast.texts)) expect(value, what).toBeGreaterThanOrEqual(4.5);
});
