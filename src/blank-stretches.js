// tva
/**
 * blank-stretches.js -- where a screenshot shows nothing though the page has text
 * (phase 0329)
 *
 * On allbirds.com a popup cut the page off at the height of the window, and the
 * screenshot had one colour from there on. WRL looks for such stretches in the PNG
 * it signs, and then asks the page how much text belongs there: many pages have
 * empty space of their own.
 *
 * The PNG is unpacked in small pieces and read row by row, so that it never is in
 * the Worker's memory as pixels, which would be 120 MB. That takes about 0.3
 * seconds of CPU time, for a large screenshot up to 2.
 *
 * Measured on 107 pages: empty space that belongs to the page has 0 to 77
 * characters of text in it, a stretch that wasn't drawn 422 to 2,569.
 *
 * Tests: test/blank-stretches.test.js
 */

const MIN_STRETCH_PX = 300;
const MIN_STRETCH_CHARS = 200;

const PNG_HEADER_BYTES = 33;
const IDAT = 0x49444154;
/** One piece of packed PNG data. A blank one can unpack to a thousand times its size. */
const PIECE_BYTES = 16 * 1024;

/**
 * @param {import('@cloudflare/playwright').Page} page  as the screenshot shows it
 * @param {Uint8Array} png
 * @param {number} [top]  where the screenshot begins on the page, in CSS pixels
 * @param {number} [shift]  how far the page has moved down since `top` was measured
 * @returns {Promise<Array<{ from: number, to: number }>>} in CSS pixels from the top of the page
 */
export async function findBlankStretches(page, png, top = 0, shift = 0) {
  const scale = new DataView(png.buffer, png.byteOffset).getUint32(16) / page.viewportSize().width;
  const stretches = (await blankStretches(png, MIN_STRETCH_PX * scale))
    .map(({ from, to }) => ({ from: top + Math.ceil(from / scale), to: top + Math.floor(to / scale) }));
  if (stretches.length === 0) return [];
  const chars = await page.evaluate(textInStretches, stretches.map(({ from, to }) => ({ from: from + shift, to: to + shift })));
  return stretches.filter((_, i) => chars[i] >= MIN_STRETCH_CHARS);
}

/**
 * The stretches of a PNG in which every pixel has the same colour.
 *
 * @param {Uint8Array} png  8 bits per channel, RGB or RGBA, as Chromium writes it
 * @param {number} minRows
 * @returns {Promise<Array<{ from: number, to: number }>>} rows, `to` not included
 */
export async function blankStretches(png, minRows) {
  if (png.byteLength < PNG_HEADER_BYTES) return [];
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const pixelBytes = { 2: 3, 6: 4 }[png[25]];
  if (!pixelBytes || png[24] !== 8 || png[28] !== 0) return [];
  const rowBytes = view.getUint32(16) * pixelBytes;

  const packed = new ReadableStream({
    start(controller) {
      for (let at = 8; at + 8 <= png.byteLength;) {
        const end = at + 8 + view.getUint32(at);
        if (view.getUint32(at + 4) === IDAT) {
          for (let from = at + 8; from < end; from += PIECE_BYTES) controller.enqueue(png.subarray(from, Math.min(from + PIECE_BYTES, end)));
        }
        at = end + 4;
      }
      controller.close();
    },
  });

  const line = Buffer.alloc(1 + rowBytes);
  const zeros = Buffer.alloc(rowBytes);
  // The pixels of a row and of the one above it, with one empty pixel to their left
  let pixels = Buffer.alloc(pixelBytes + rowBytes);
  let above = Buffer.alloc(pixelBytes + rowBytes);

  const stretches = [];
  let row = 0;
  let from = 0;
  let color = null;
  let filled = 0;
  const end = () => {
    if (color !== null && row - from >= minRows) stretches.push({ from, to: row });
  };
  for await (const piece of packed.pipeThrough(new DecompressionStream('deflate'))) {
    for (let at = 0; at < piece.length;) {
      const taken = Math.min(line.length - filled, piece.length - at);
      line.set(piece.subarray(at, at + taken), filled);
      filled += taken;
      at += taken;
      if (filled < line.length) break;
      filled = 0;
      // Most rows of a blank stretch are "no difference to the row above"
      if (line[0] !== 2 || line.compare(zeros, 0, rowBytes, 1) !== 0) {
        [pixels, above] = [above, pixels];
        unfilterRow(line, above, pixels, pixelBytes);
        const oneColor = pixels.compare(pixels, pixelBytes, rowBytes, 2 * pixelBytes) === 0;
        const next = oneColor ? pixels.readUIntBE(pixelBytes, pixelBytes) : null;
        if (next !== color) {
          end();
          from = row;
          color = next;
        }
      }
      row++;
    }
  }
  end();
  return stretches;
}

/**
 * Undoes the filter a PNG row was written with: each byte is the difference to the
 * bytes to its left and above it.
 *
 * @param {Buffer} line  filter type and filtered bytes
 * @param {Buffer} above
 * @param {Buffer} pixels  gets the row
 * @param {number} n  bytes per pixel
 */
function unfilterRow(line, above, pixels, n) {
  const filter = line[0];
  for (let i = n; i < pixels.length; i++) {
    const left = pixels[i - n];
    const up = above[i];
    let guess = 0;
    if (filter === 1) guess = left;
    else if (filter === 2) guess = up;
    else if (filter === 3) guess = (left + up) >> 1;
    else if (filter === 4) {
      const corner = above[i - n];
      const toLeft = Math.abs(up - corner);
      const toUp = Math.abs(left - corner);
      const toCorner = Math.abs(left + up - 2 * corner);
      if (toLeft <= toUp && toLeft <= toCorner) guess = left;
      else guess = toUp <= toCorner ? up : corner;
    }
    pixels[i] = line[i - n + 1] + guess;
  }
}

/**
 * How many characters of text the page has in each stretch. Runs in the page. Text
 * that is transparent counts, because pages fade their sections in; text in closed
 * menus doesn't.
 *
 * @param {Array<{ from: number, to: number }>} stretches
 * @returns {number[]}
 */
export function textInStretches(stretches) {
  const chars = stretches.map(() => 0);
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const text = texts.currentNode.data.trim();
    const el = texts.currentNode.parentElement;
    if (!text || !el || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName)) continue;
    const box = el.getBoundingClientRect();
    // Hidden, or one pixel large for screen readers only, or beside the window
    if (box.width < 8 || box.height < 8 || box.right <= 0 || box.left >= innerWidth) continue;
    const middle = (box.top + box.bottom) / 2 + scrollY;
    const at = stretches.findIndex(({ from, to }) => middle > from && middle < to);
    if (at >= 0 && getComputedStyle(el).visibility === 'visible') chars[at] += text.length;
  }
  return chars;
}
