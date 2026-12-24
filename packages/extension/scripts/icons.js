// tva
// Draws extension/icons from the site's favicon: node scripts/icons.js
// The mark is dark blue on transparent, which disappears on a dark toolbar, so
// it sits on a white tile. The store wants a transparent margin around the 128.
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const favicon = readFileSync(join(root, '../../site/assets/favicon.svg'), 'utf8');

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 128, height: 128 } });
for (const [size, margin] of [[16, 0], [32, 0], [48, 0], [128, 16]]) {
  const tile = size - 2 * margin;
  await page.setContent(`<style>
    body { margin: ${margin}px }
    div { width: ${tile}px; height: ${tile}px; background: #fff; border-radius: 20% }
    svg { display: block; width: 100%; height: 100% }
  </style><div>${favicon}</div>`);
  // Without the empty border the favicon has.
  await page.evaluate(() => {
    const svg = document.querySelector('svg');
    const { x, y, width, height } = svg.getBBox();
    const side = Math.max(width, height) * 1.08;
    svg.setAttribute('viewBox', `${x + (width - side) / 2} ${y + (height - side) / 2} ${side} ${side}`);
  });
  await page.screenshot({ path: join(root, `extension/icons/${size}.png`), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}
await browser.close();
