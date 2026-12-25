// tva
/*
 * certificate.js -- the certification PDF of a capture, in two forms:
 *
 *   requester         for the person who ordered the capture (the default)
 *   qualified-person  for someone else who knows the process, such as an examiner
 *
 * Both have the same attachment: WRL's description of its process and of this
 * capture, marked as written by WRL. The forms were written after reading FRE
 * 901, 902(11) to (14) with their committee notes, and 28 U.S.C. 1746 (phase
 * 0326). They are forms, not legal advice, and say so.
 *
 * Tests: test/certificate.test.js
 */

import { PDFDocument, PDFString, StandardFonts, rgb } from 'pdf-lib';
import { signBytes } from './signing.js';
import { browserLocationText } from './browser-location.js';
import { headersFetchedSeparately } from './page-response.js';
import { captureNotes } from './capture-notes.js';
import { waczFileHash } from './wacz.js';
import { viewportText } from './viewport.js';

export const CERTIFICATE_FORMS = ['requester', 'qualified-person'];

// ---------------------------------------------------------------------------
// Layout constants
// ---------------------------------------------------------------------------

const PAGE_WIDTH  = 612;   // US Letter
const PAGE_HEIGHT = 792;
const MARGIN      = 72;    // 1 inch, so it also fits A4 when printed at its own size
const CONTENT_W   = PAGE_WIDTH - MARGIN * 2;
const GREY        = rgb(0.4, 0.4, 0.4);
const LINK        = rgb(0.05, 0.25, 0.6);

// ---------------------------------------------------------------------------
// Default operator identity
// ---------------------------------------------------------------------------

const defaultOperator = {
  name: 'Gerhard Benjamin Peter',
  address: 'Weidenhaeuser Str. 73, 35037 Marburg, Germany',
  email: 'bp@ben-peter.com',
  systemUrl: 'https://webresourceledger.com',
  sourceUrl: 'https://github.com/benpeter/web-resource-ledger',
};

// ---------------------------------------------------------------------------
// Text-flow helper
// Tracks Y cursor, handles word-wrap and automatic page breaks.
// ---------------------------------------------------------------------------

function makeFlow(doc, fonts) {
  const pages = [];
  const state = { page: null, y: 0 };

  function newPage() {
    state.page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pages.push(state.page);
    state.y = PAGE_HEIGHT - MARGIN;
  }

  /** Start a new page if fewer than `needed` pts are left on this one. */
  function ensureSpace(needed) {
    if (state.y - needed < MARGIN) newPage();
  }

  function gap(pts) {
    state.y -= pts;
  }

  /** The lines of a text. A word that is wider than a line, such as an address, is cut. */
  function wrap(text, font, size, maxW) {
    const fits = (part) => font.widthOfTextAtSize(part, size) <= maxW;
    const lines = [];
    let line = '';
    for (let word of text.split(' ')) {
      if (fits(line ? `${line} ${word}` : word)) {
        line = line ? `${line} ${word}` : word;
        continue;
      }
      if (line) lines.push(line);
      while (!fits(word)) {
        let end = word.length - 1;
        while (!fits(word.slice(0, end))) end -= 1;
        lines.push(word.slice(0, end));
        word = word.slice(end);
      }
      line = word;
    }
    return [...lines, line];
  }

  /**
   * Word-wrapped text. With `url` each line is a link to it: only for addresses
   * made here, because PDFString doesn't escape. With `lead` the first line
   * starts with that text, to the left of the indent.
   */
  function drawText(text, { font = fonts.regular, size = 10, color = rgb(0, 0, 0), indent = 0, leading = 3, url, lead } = {}) {
    // The standard fonts have Latin letters only
    const lines = wrap(String(text).replace(/[^\x20-\x7E\xA0-\xFF]/g, '?'), font, size, CONTENT_W - indent);
    ensureSpace(Math.min(lines.length, 2) * (size + leading));
    lines.forEach((line, i) => {
      ensureSpace(size + leading);
      state.y -= size + leading;
      const x = MARGIN + indent;
      if (i === 0 && lead) {
        state.page.drawText(lead.text, { x: MARGIN + lead.indent, y: state.y, font: lead.font ?? font, size: lead.size ?? size, color });
      }
      state.page.drawText(line, { x, y: state.y, font, size, color: url ? LINK : color });
      if (url) {
        state.page.node.addAnnot(doc.context.register(doc.context.obj({
          Type: 'Annot', Subtype: 'Link', Border: [0, 0, 0],
          Rect: [x, state.y - 2, x + font.widthOfTextAtSize(line, size), state.y + size],
          A: { Type: 'Action', S: 'URI', URI: PDFString.of(url) },
        })));
      }
    });
  }

  function heading(text, size = 12) {
    ensureSpace(size + 40);
    gap(10);
    drawText(text, { font: fonts.bold, size });
    gap(3);
  }

  function item(lead, text, options = {}) {
    drawText(text, { indent: 18, lead: { text: lead, indent: 2 }, ...options });
    gap(3);
  }

  /** A label with its value, which wraps: an address is shown in full. */
  function drawKV(label, value, { mono = false, url } = {}) {
    drawText(value, {
      font: mono || url ? fonts.courier : fonts.regular, size: mono || url ? 9 : 10, indent: 118, url,
      lead: { text: label, indent: 0, font: fonts.bold, size: 10 },
    });
    gap(2);
  }

  /** A line to write on, with its label in front and an optional hint after it. */
  function blank(label, { indent = 0, width = CONTENT_W - indent, hint = '' } = {}) {
    ensureSpace(24);
    state.y -= 22;
    const x = MARGIN + indent;
    const start = x + (label ? fonts.regular.widthOfTextAtSize(label, 10) + 5 : 0);
    const end = x + width - (hint ? fonts.regular.widthOfTextAtSize(hint, 10) + 5 : 0);
    if (label) state.page.drawText(label, { x, y: state.y, font: fonts.regular, size: 10 });
    state.page.drawLine({ start: { x: start, y: state.y - 2 }, end: { x: end, y: state.y - 2 }, thickness: 0.5 });
    if (hint) state.page.drawText(hint, { x: end + 5, y: state.y, font: fonts.regular, size: 10 });
  }

  return { drawText, drawKV, heading, item, blank, gap, newPage, ensureSpace, pages };
}

// ---------------------------------------------------------------------------
// Date formatting (UTC, no Date.now())
// ---------------------------------------------------------------------------

function fmtUtc(isoString) {
  const d   = new Date(isoString);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`;
}

// ---------------------------------------------------------------------------
// The two forms
// ---------------------------------------------------------------------------

/** How the capture was ordered. Only what WRL has on record, because someone swears to it. */
function orderedText(capture) {
  const wrl = 'Web Resource Ledger (WRL), a web service that captures web pages';
  const when = fmtUtc(capture.createdAt);
  if (capture.scheduleId) return `I set up a schedule in ${wrl}. As part of it WRL started a capture of this address on ${when}:`;
  if (capture.crawlId) return `I started a crawl of a website in ${wrl}. As part of it WRL started a capture of this address on ${when}:`;
  if (capture.source) return `I set up Web Resource Ledger (WRL) to capture pages of a website by itself. WRL is a web service that captures web pages. It started a capture of this address on ${when}:`;
  return `On ${when} I entered this address in ${wrl}, and ordered a capture of it:`;
}

function drawRequesterForm({ drawText, item, blank, gap, fonts }, capture) {
  drawText('I state the following from my own knowledge:');
  gap(2);
  blank('My name:');
  blank('My occupation and employer:');
  gap(12);
  item('1.', orderedText(capture));
  drawText(capture.url, { font: fonts.courier, size: 9, indent: 18 });
  gap(6);
  item('2.', `WRL finished the capture on ${fmtUtc(capture.completedAt)}. WRL's server made it, not my own device.`);
  item('3.', 'I opened the result of that capture and looked at it on this date:');
  blank('Date:', { indent: 18, width: 220 });
  gap(10);
  item('4.', 'The copy attached to this declaration is a true copy of that result and fairly shows what I saw. It is marked as:');
  blank('Exhibit', { indent: 18, width: 220 });
  gap(10);
  item('5.', 'I have read part 2 of Attachment A, where WRL says what this capture shows and what it does not show.');
  item('6.', 'WRL describes its process in Attachment A. The description is by WRL, not by me.');
}

function drawQualifiedPersonForm({ drawText, item, blank, gap, fonts }, capture) {
  drawText('This form is for someone who knows the process from training, experience or tests, such as a forensic examiner. It is not for the person who only ordered the capture.', { font: fonts.oblique });
  gap(6);
  drawText('I state the following:');
  gap(2);
  blank('My name:');
  blank('My occupation and employer:');
  gap(12);
  item('1.', 'I am qualified to make this certification. I know the process described in Attachment A from:');
  blank('', { indent: 18 });
  gap(10);
  item('2.', 'It is an electronic process that produces an accurate result. I base this on:');
  blank('', { indent: 18 });
  gap(10);
  item('3.', `The signed file of the capture named above says that this process captured the address named above and finished on ${fmtUtc(capture.completedAt)}.`);
  item('4.', `I checked that file. WRL's signature on it is valid, and ${waczFileHash(capture.wacz) ? 'its SHA-256 and its manifest hash are the ones' : 'its manifest hash is the one'} in part 4 of Attachment A. I checked it on this date and with this tool:`);
  blank('Date:', { indent: 18, width: 180 });
  blank('Tool:', { indent: 18 });
  gap(10);
  item('5.', 'The copy attached to this certification was made from that file and shows what is in it. It is marked as:');
  blank('Exhibit', { indent: 18, width: 220 });
  gap(10);
  item('6.', 'I have read Attachment A. The description in it is by WRL, not by me.');
}

/** 28 U.S.C. 1746 has one wording for each side of the border. */
function drawSignature({ drawText, heading, blank, gap, ensureSpace, fonts }, capture) {
  // Together on one page (233 pt high). It names the capture, because a long form puts it on a page of its own
  ensureSpace(234);
  heading(`Signature for capture ${capture.captureId}`);
  drawText('Sign in one of the two places and strike out the other. The wording is the one 28 U.S.C. 1746 gives for each.');
  for (const [where, wording] of [
    ['If you sign in the United States, its territories, possessions or commonwealths:',
      'I declare under penalty of perjury that the foregoing is true and correct.'],
    ['If you sign outside the United States:',
      'I declare under penalty of perjury under the laws of the United States of America that the foregoing is true and correct.'],
  ]) {
    gap(10);
    drawText(where, { font: fonts.bold });
    gap(3);
    drawText(wording);
    blank('Executed on', { width: 260, hint: '(date)' });
    blank('Signature:', { width: 360 });
  }
}

const FORMS = {
  requester: {
    title: 'DECLARATION OF THE PERSON WHO ORDERED THE CAPTURE',
    draw: drawRequesterForm,
  },
  'qualified-person': {
    title: 'CERTIFICATION BY A QUALIFIED PERSON',
    draw: drawQualifiedPersonForm,
  },
};

// ---------------------------------------------------------------------------
// Attachment A: WRL's own words
// ---------------------------------------------------------------------------

function furtherScreenshots(render) {
  const count = render?.moreScreenshots?.length ?? 0;
  if (count === 0) return '';
  return ` This page is longer, so WRL scrolled down and took ${count} further ${count === 1 ? 'screenshot' : 'screenshots'}. Each begins where the one before ends.`;
}

/** How far down the first screenshot can reach. A heavy page has lower ones (phase 0375). */
function screenshotLimit(render) {
  const first = render?.screenshotScale === 1
    ? render.moreScreenshots?.[0]?.from ?? (render.screenshotClipped ? render.screenshotHeight : undefined)
    : undefined;
  return first
    ? `was ${first.toLocaleString('en-US')} CSS pixels for this capture`
    : 'is 8,000 CSS pixels in a window up to 1,280 pixels wide';
}

/** The step for a popup over the page (phase 0331), or none. */
function popupStep(popup) {
  if (!popup) return [];
  const result = !popup.closed ? 'It did not close.'
    : popup.screenshotHeight ? 'It closed, and WRL took another screenshot of the top of the page.' : 'It closed.';
  return [`A popup or something else fixed to the window covered the page. After the first screenshot and the HTML were recorded, WRL pressed the Escape key once. ${result}`];
}

/** Where the response headers come from, after the sentence about the HTML. */
function headersNote(capture) {
  if (!capture.artifacts?.headers) return '. The HTTP response headers were not recorded for this capture.';
  if (headersFetchedSeparately(capture)) {
    return '. For this capture it fetched the HTTP response headers in a separate request, which did not follow redirects, so they can differ from what the browser received.';
  }
  return ' and the HTTP response headers the browser received with the page.';
}

function processSteps(capture) {
  const settings = capture.captureSettings ?? {};
  const loading = settings.method === 'fetch'
    ? [
      settings.fetchedBy === 'browser'
        ? 'The address answered with a file, not a web page. The browser received the file, and WRL recorded it.'
        : 'The address answered with a file, not a web page. WRL fetched the file without a browser and did not follow redirects.',
      'WRL records the bytes of the file as they arrived, with their content type, and the HTTP response headers.',
    ]
    : [
      `WRL opens the address in a Chromium browser on a server of Cloudflare, Inc., in a window of ${viewportText(settings.viewport) ?? '1280 x 720 CSS pixels'}. The browser follows redirects and runs the scripts of the page.`,
      'WRL scrolls the page so that its images load. If the page shows a cookie banner, WRL declines it where the banner allows that, and accepts it only when there is no way to decline. WRL clicks nothing else on the page.',
      `WRL takes a screenshot (PNG) from the top of the page down to a fixed limit, which ${screenshotLimit(capture.render)}.${furtherScreenshots(capture.render)} If a banner was answered, there is a second screenshot from before that. WRL also records the HTML of the page as the browser had it${headersNote(capture)}`,
      ...popupStep(capture.render?.popup),
    ];
  return [
    'The person who orders a capture chooses the address, the moment and, if they want, the size of the window. They have no part in the steps that follow.',
    'WRL accepts public http and https addresses. It refuses private network addresses and checks the address against a list of dangerous sites.',
    ...loading,
    'WRL packs these records into one file in the open WACZ format (Web Archive Collection Zipped). The manifest in that file, datapackage.json, lists each part with its SHA-256 hash.',
    'WRL computes the SHA-256 hash of the manifest and signs it with its Ed25519 key. It then sends the hash to an independent timestamp authority, which signs the hash with the time (RFC 3161).',
    'WRL stores the file under its own SHA-256 hash and does not change it afterwards. Captures can be deleted, so keep a copy of the file.',
  ];
}

function timestampTexts({ timestampStatus, qualifiedTimestampStatus }, { timestamp, qualifiedTimestamp }) {
  const signed = (who, stamp) => (stamp
    ? `${who} at ${stamp.tsa} signed the manifest hash on ${fmtUtc(stamp.genTime)}.`
    : `${who.replace(/^the/, 'a')} signed the manifest hash with the time. Its time is in the WACZ file and on the verification page.`);
  return [
    timestampStatus === 'present'
      ? `RFC 3161: ${signed('the timestamp authority', timestamp)} The authority is independent of WRL. The timestamp is in the WACZ file and shows that the manifest existed at that time.`
      : timestampStatus === 'error'
        ? 'RFC 3161: a timestamp was requested and could not be obtained.'
        : 'No independent timestamp was requested for this capture.',
    ...(qualifiedTimestampStatus === 'present'
      ? [`eIDAS: ${signed('the qualified trust service provider', qualifiedTimestamp)} It is a qualified electronic timestamp. Under Article 41(2) of Regulation (EU) No 910/2014 it is presumed that its date and time are accurate and that the data they are bound to is intact.`]
      : []),
  ];
}

function drawAttachment(flow, capture, { op, origin, notes, timestamps }) {
  const { drawText, drawKV, heading, item, gap, fonts } = flow;
  const { wacz, captureSettings: settings, render } = capture;
  const verifyUrl = `${origin}/v1/verify/${capture.captureId}`;
  const keyUrl = `${origin}/.well-known/signing-key`;
  const fileHash = waczFileHash(wacz);

  drawText('ATTACHMENT A: DESCRIPTION BY WEB RESOURCE LEDGER', { font: fonts.bold, size: 14 });
  gap(4);
  drawText('WRL wrote this attachment. The person who signs did not.', { font: fonts.oblique });

  heading('1. The capture');
  drawKV('Address:', capture.url, { mono: true });
  if (render?.finalUrl) drawKV('Final address:', render.finalUrl, { mono: true });
  drawKV('Capture ID:', capture.captureId, { mono: true });
  drawKV('Ordered:', fmtUtc(capture.createdAt));
  drawKV('Finished:', fmtUtc(capture.completedAt));
  if (render?.httpStatus) drawKV('Site answer:', `HTTP ${render.httpStatus}`);
  if (settings?.method !== 'fetch') drawKV('Page load:', capture.renderQuality === 'partial' ? 'partial, see part 2' : 'full');
  const location = browserLocationText(settings?.browserLocation);
  if (location) drawKV('Captured from:', location);
  const viewport = viewportText(settings?.viewport);
  if (viewport) drawKV('Window:', viewport);

  heading('2. What this capture shows and what it does not show');
  for (const note of notes) item('-', note);

  heading('3. How WRL makes a capture');
  drawText('The steps run by themselves. Nobody at WRL takes part in them.');
  gap(4);
  processSteps(capture).forEach((step, i) => item(`${i + 1}.`, step));

  heading('4. Hashes and signature');
  if (fileHash) {
    drawText('SHA-256 of the WACZ file:', { font: fonts.bold });
    drawText(fileHash, { font: fonts.courier, size: 9 });
    gap(2);
    drawText(`This is the hash of the file as you download it (${Number(wacz.size).toLocaleString('en-US')} bytes). If the hash of your copy is the same, your copy is the file WRL made.`);
    gap(6);
  }
  drawText('Manifest hash (SHA-256):', { font: fonts.bold });
  drawText(wacz.bundleHash, { font: fonts.courier, size: 9 });
  gap(2);
  drawText('This is the hash of the manifest in the file, datapackage.json in its canonical JSON form. It is not the hash of the file. The manifest lists the hash of each part, so a changed part no longer matches. WRL signed this hash, and the timestamps are for it. The API and the @w-r-l/verify tool call it the bundle hash.');
  gap(6);
  drawKV('Signature:', 'Ed25519');
  drawKV('Key ID:', wacz.keyId ?? 'not recorded', { mono: true });

  heading('5. Timestamps');
  for (const text of timestampTexts(wacz, timestamps)) item('-', text);

  heading('6. Who runs WRL');
  drawText(`${op.name}, ${op.address}, ${op.email}`);
  drawText(op.systemUrl, { url: op.systemUrl });
  gap(2);
  drawText('The source code is public:');
  drawText(op.sourceUrl, { url: op.sourceUrl });

  heading('7. How to check this capture');
  drawText('Verification page:', { font: fonts.bold });
  drawText(verifyUrl, { font: fonts.courier, size: 9, url: verifyUrl });
  gap(2);
  drawText('The page checks the file in WRL\'s storage and says what it found. To check your own copy without WRL\'s storage, use the tool:');
  drawText(`npx @w-r-l/verify FILE.wacz --origin ${origin}`, { font: fonts.courier, size: 9 });
  gap(6);
  drawText('WRL\'s public key:', { font: fonts.bold });
  drawText(keyUrl, { font: fonts.courier, size: 9, url: keyUrl });
  gap(6);
  drawText('WRL\'s software made this document. WRL signed the PDF as it was downloaded, and the signature is in the X-Signature-Ed25519 header of the download. Whether a court accepts the document is for the court to decide.', { size: 9, color: GREY });
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Generates a deterministic PDF certificate for a capture.
 *
 * Determinism guarantee: given identical inputs, produces byte-identical output.
 * Achieved by:
 *   - PDFDocument.create({ updateMetadata: false })
 *   - CreationDate / ModDate set to capture.completedAt (never Date.now())
 *   - Standard PDF fonts only (no embedding/subsetting)
 *   - doc.save({ useObjectStreams: false }) -- no content stream compression
 *
 * @param {Object} capture       Capture record from D1
 * @param {Object} signingKeys   { privateKey, publicKeyBytes, keyId }
 * @param {string} origin        Request origin for building URLs
 * @param {{ form?: 'requester'|'qualified-person', operatorInfo?: object,
 *           timestamps?: { timestamp?: { genTime: string, tsa: string }, qualifiedTimestamp?: { genTime: string, tsa: string } } }} [options]
 *   timestamps: what verifyWacz read from the bundle
 * @returns {Promise<{ pdfBytes: Uint8Array, signature: string }>}
 */
export async function generateCertificate(capture, signingKeys, origin, { form = 'requester', operatorInfo = {}, timestamps = {} } = {}) {
  const op = { ...defaultOperator, ...operatorInfo };
  const { title, draw } = FORMS[form];
  const verifyUrl = `${origin}/v1/verify/${capture.captureId}`;

  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.setTitle(`${title[0]}${title.slice(1).toLowerCase()}: ${capture.captureId}`);
  doc.setLanguage('en');
  doc.setProducer('Web Resource Ledger');
  doc.setCreator('Web Resource Ledger');
  doc.setCreationDate(new Date(capture.completedAt));
  doc.setModificationDate(new Date(capture.completedAt));

  const fonts = {
    bold:    await doc.embedFont(StandardFonts.HelveticaBold),
    oblique: await doc.embedFont(StandardFonts.HelveticaOblique),
    regular: await doc.embedFont(StandardFonts.Helvetica),
    courier: await doc.embedFont(StandardFonts.Courier),
  };
  const flow = { ...makeFlow(doc, fonts), fonts };
  const { drawText, drawKV, gap, newPage, pages } = flow;

  newPage();
  drawText(title, { font: fonts.bold, size: 15 });
  gap(3);
  drawText('Form for a certification under Federal Rule of Evidence 902(13)', { font: fonts.oblique });
  gap(8);
  drawText('Have a lawyer read it before you sign. Strike out or change what is not true for you. WRL gives no legal advice.', { font: fonts.bold });
  gap(8);
  if (form !== 'requester') drawKV('Address:', capture.url, { mono: true });
  drawKV('Capture ID:', capture.captureId, { mono: true });
  drawKV('Verification page:', verifyUrl, { url: verifyUrl });
  gap(6);
  draw(flow, capture);
  drawSignature(flow, capture);

  const firstAttachmentPage = pages.length;
  newPage();
  drawAttachment(flow, capture, { op, origin, notes: captureNotes(capture), timestamps });

  pages.forEach((page, i) => {
    const left = `Page ${i + 1} of ${pages.length}`;
    const right = `${i < firstAttachmentPage ? '' : 'Attachment A, written by WRL. '}Capture ${capture.captureId}`;
    const options = { y: MARGIN / 2, font: fonts.regular, size: 7, color: GREY };
    page.drawText(left, { x: MARGIN, ...options });
    page.drawText(right, { x: PAGE_WIDTH - MARGIN - fonts.regular.widthOfTextAtSize(right, 7), ...options });
  });

  // Saved without object stream compression (determinism requirement)
  const pdfBytes = await doc.save({ useObjectStreams: false });
  return { pdfBytes, signature: await signBytes(signingKeys.privateKey, pdfBytes) };
}
