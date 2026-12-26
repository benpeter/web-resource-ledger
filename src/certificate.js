// tva
/*
 * certificate.js -- the PDF forms of a capture for US federal courts:
 *
 *   requester         a declaration of the person who ordered the capture (the default)
 *   qualified-person  a certification under FRE 902(13) and 902(14) by someone who has
 *                     examined the process, such as a forensic examiner
 *
 * Both begin with a page that isn't part of the form, and end with the same
 * attachment: WRL's description of its process and of this capture. Somebody signs
 * under penalty of perjury, so each printed sentence has to be true for each capture
 * (phase 0381): times, sizes and versions come from the signed file or the record, and
 * a step the record doesn't show is left out. No licensed attorney has read the forms.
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
const BLANK_H     = 22;    // room for handwriting on a line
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
   * starts with that text, to the left of the indent. The lines stay on one page,
   * and so do `room` pts after them, unless that is more than half a page.
   */
  function drawText(text, { font = fonts.regular, size = 10, color = rgb(0, 0, 0), indent = 0, leading = 3, url, lead, room = 0 } = {}) {
    // The standard fonts have Latin letters only
    const lines = wrap(String(text).replace(/[^\x20-\x7E\xA0-\xFF]/g, '?'), font, size, CONTENT_W - indent);
    ensureSpace(Math.min(lines.length * (size + leading) + room, PAGE_HEIGHT / 2));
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

  /** `room` is for the paragraph under it. */
  function heading(text, size = 12, room = 40) {
    ensureSpace(size + room);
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

  /** A question with empty lines for the answer, over the whole width. Without a number it goes on from the one before. */
  function question(lead, text, lines) {
    drawText(text, { indent: 18, lead: lead && { text: lead, indent: 2 }, room: 3 + lines * BLANK_H });
    gap(3);
    for (let i = 0; i < lines; i += 1) blank('', { indent: 18 });
    gap(7);
  }

  /** A line to write on, with its label in front and an optional hint after it. */
  function blank(label, { indent = 0, width = CONTENT_W - indent, hint = '' } = {}) {
    ensureSpace(BLANK_H);
    state.y -= BLANK_H;
    const x = MARGIN + indent;
    const start = x + (label ? fonts.regular.widthOfTextAtSize(label, 10) + 5 : 0);
    const end = x + width - (hint ? fonts.regular.widthOfTextAtSize(hint, 10) + 5 : 0);
    if (label) state.page.drawText(label, { x, y: state.y, font: fonts.regular, size: 10 });
    state.page.drawLine({ start: { x: start, y: state.y - 2 }, end: { x: end, y: state.y - 2 }, thickness: 0.5 });
    if (hint) state.page.drawText(hint, { x: end + 5, y: state.y, font: fonts.regular, size: 10 });
  }

  return { drawText, drawKV, heading, item, question, blank, gap, newPage, ensureSpace, pages };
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

/** "December 25, 2026", in UTC. */
function fmtDay(isoString) {
  return new Date(isoString).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
}

// ---------------------------------------------------------------------------
// The two forms
// ---------------------------------------------------------------------------

/** Places to write on inside a sentence. */
const SHORT = '_'.repeat(14);
const LONG  = '_'.repeat(26);

const isFile = (capture) => capture.captureSettings?.method === 'fetch';

/** Whether somebody ordered this one capture. The others come from a schedule, a crawl or a site. */
const isOrdered = ({ scheduleId, crawlId, source }) => !scheduleId && !crawlId && !source;

/**
 * What to know before signing. A page of its own that isn't filed, so the paper for
 * the court has nothing but the statement in it.
 */
function drawReadFirst({ drawText, item, gap, fonts }, advice) {
  drawText('READ THIS FIRST', { font: fonts.bold, size: 15 });
  gap(6);
  drawText('This page is for you. It is not part of the form. Don\'t sign it and don\'t hand it in.');
  gap(10);
  [
    'Have a lawyer read the form before you sign. WRL gives no legal advice, and this form is not a substitute for the advice of an attorney.',
    'What you sign is your own statement, under penalty of perjury. Change or strike out what is not true for you. If you don\'t know something yourself, don\'t state it.',
    'This form is for federal courts in the United States. State courts can ask for other words above the signature. California, New York, Texas and Florida do.',
    ...advice,
    'Sign by hand, with a pen. Some courts refuse an electronic signature under a declaration.',
    'Keep the WACZ file as it is, and write down who keeps it and where. The other side and the court can check it.',
  ].forEach((text, i) => {
    item(`${i + 1}.`, text);
    gap(4);
  });
}

const REQUESTER_ADVICE = [
  'This declaration says what you did and saw. By itself it is not a certification under Federal Rule of Evidence 902(13), because it does not say that WRL\'s process gives accurate results. For a trial you will usually need more: the agreement of the other side, your own testimony, or a certification by somebody who has examined the process. WRL has a second form for that person.',
  'Paragraphs 5 and 6 are about things you may have done. Strike them out if you didn\'t. For paragraph 5, open the address in your own browser soon after the capture, because the page can change.',
];

const QUALIFIED_PERSON_ADVICE = [
  'This form is for somebody who has examined how WRL makes a capture, such as a forensic examiner. It is written for certifications under Federal Rules of Evidence 902(13) and 902(14). The court decides whether you are qualified and whether your reasons are enough. General answers are often not enough. Use extra pages if you need them.',
  'The form says that you made tests and checks. Make them before you sign, or strike out the sentence.',
  'If you sign outside the United States, or if it is a criminal case, ask the lawyer in the case first. Federal Rule of Evidence 902(12) has its own condition for certifications signed abroad.',
  'The other side must get written notice before the trial or hearing, and must be able to look at the record and the certification in time.',
];

/** What WRL has on record about the order. It doesn't know who sat at the keyboard, or how the order came. */
function orderedText(capture) {
  const wrl = 'Web Resource Ledger (WRL), an online service that captures web pages';
  const when = `or about ${fmtDay(capture.createdAt)}`;
  if (capture.scheduleId) return `I set up a schedule in ${wrl}. As part of it WRL captured this address on ${when}:`;
  if (capture.crawlId) return `I started a crawl of a website in ${wrl}. As part of it WRL captured this address on ${when}:`;
  if (capture.source) return `I set up a website in ${wrl}. WRL captured this address as a page of that website on ${when}:`;
  return `On ${when} I ordered a capture of this web address from ${wrl}:`;
}

function drawRequesterForm({ drawText, drawKV, item, question, blank, gap, fonts }, capture, { origin }) {
  const more = (text) => drawText(text, { indent: 18 });
  const verifyUrl = `${origin}/v1/verify/${capture.captureId}`;
  const ordered = isOrdered(capture);

  drawKV('Capture ID:', capture.captureId, { mono: true });
  drawKV('Verification page:', verifyUrl, { url: verifyUrl });
  blank('I,', { hint: '(full name), state:' });
  gap(12);
  question('1.', 'My occupation and employer:', 1);
  question(null, 'My connection to the parties in this matter:', 1);
  item('2.', orderedText(capture));
  drawText(capture.url, { font: fonts.courier, size: 9, indent: 18 });
  gap(4);
  if (ordered) {
    question(null, 'I ordered it in this way (for example on WRL\'s website, with its browser extension, or with a program I use):', 1);
  }
  more(`WRL's record gives ${fmtUtc(capture.createdAt)} as the time ${ordered ? 'of the order' : 'at which it put this capture in its queue'}.`);
  gap(4);
  item('3.', `On ${LONG} (date) I opened the result of that capture at WRL and looked at it.`);
  if (isFile(capture)) {
    item('4.', `The file marked as Exhibit ${SHORT} is a true copy of the file in that result.`);
  } else {
    question('4.', `The pages marked as Exhibit ${SHORT} are a true copy of the screenshots in that result. If they are only a part of the screenshots, they are this part:`, 1);
  }
  question('5.', `I also opened the same address myself, in a browser on my own device, on ${LONG}${SHORT} (date, time and time zone). I compared what I saw there with Exhibit ${SHORT} . These parts were the same:`, 2);
  question(null, 'These parts were different ("none" if I saw no difference):', 2);
  question('6.', `I have used WRL before. I compared ${SHORT} (number) of its captures with the same pages in my own browser at about the same time. This is what I found:`, 2);
  item('7.', 'WRL made the capture, not my device. Attachment A is WRL\'s own description of its process and of this capture. I did not write it and I do not swear to it.');
}

/** What the signer checked about the timestamps. A time that WRL couldn't read from the file stays blank. */
function checkedTimestamps({ timestampStatus, qualifiedTimestampStatus }, bundle) {
  const checked = [
    ...(timestampStatus === 'present' ? [['RFC 3161 timestamp', bundle.timestamp]] : []),
    ...(qualifiedTimestampStatus === 'present' ? [['qualified timestamp', bundle.qualifiedTimestamp]] : []),
  ];
  if (checked.length === 0) return 'The file has no independent timestamp. The time in paragraph 9 comes from WRL alone.';
  return checked.map(([name, stamp], i) => `I ${i > 0 ? 'also ' : ''}checked the ${name} in the file. It is valid. It is for the manifest hash above and gives the time ${
    stamp ? fmtUtc(stamp.genTime) : LONG}. The file says that it comes from the authority at ${stamp?.tsa ?? LONG}.`).join(' ');
}

function drawQualifiedPersonForm({ drawText, drawKV, heading, item, question, blank, gap, fonts }, capture, { bundle }) {
  const more = (text) => drawText(text, { indent: 18 });
  const { wacz } = capture;
  const fileHash = waczFileHash(wacz);
  let n = 0;
  const next = (text) => item(`${n += 1}.`, text);
  const ask = (text, lines) => question(`${n += 1}.`, text, lines);

  drawKV('Address:', capture.url, { mono: true });
  drawKV('Capture ID:', capture.captureId, { mono: true });
  gap(2);
  if (fileHash) {
    drawText('SHA-256 of the WACZ file:');
    drawText(fileHash, { font: fonts.courier, size: 9 });
    gap(3);
  }
  drawText('Manifest hash (SHA-256):');
  drawText(wacz.bundleHash, { font: fonts.courier, size: 9 });
  blank('I,', { hint: '(full name), state:' });
  gap(6);

  heading('Who I am', 10);
  ask('My occupation, employer and business address:', 2);
  ask('My training and experience that qualify me to judge this process (web browsers, web archives, hashes, digital signatures):', 4);
  more(`My CV is attached as: ${LONG}`);
  gap(3);
  ask('My connection to the parties and to WRL, and who pays me for this work:', 2);

  heading('What I examined', 10, 150);
  ask(`To learn how Web Resource Ledger (WRL) makes a capture, I did this. I read WRL's published source code, version ${LONG} . I ordered ${SHORT} (number) test captures on ${LONG} (dates) of pages that I could see in another browser at the same time, and compared them. I also did this:`, 3);
  ask('I compared part 3 of Attachment A with what I found. These steps are described correctly:', 2);
  question(null, 'These are not, or I could not check them:', 2);

  heading('Accuracy', 10, 250);
  ask(`WRL makes its captures by an electronic process. In my opinion the process produces an accurate result: ${isFile(capture)
    ? 'the bytes in the file are the ones WRL received from the site at that time'
    : 'the screenshots and the HTML in the file show the page as WRL\'s browser received and displayed it at that time, after the steps named in part 3 of Attachment A'}. These are my reasons:`, 8);
  ask('In my tests the captures differed from the pages in these cases, for these reasons:', 3);
  question(null, 'I know of these other errors and limits:', 3);

  heading('This capture', 10, 80);
  next(`On ${LONG} (date) I got the WACZ file of this capture from ${LONG} . I calculated its SHA-256 with ${LONG} (tool and version). ${fileHash
    ? 'It is the one printed above.'
    : `It is: ${LONG.repeat(3)} The manifest hash in the file is the one printed above.`}`);
  next(`The file names the address above as the page it captured. It gives ${bundle.signedAt ? fmtUtc(bundle.signedAt) : LONG} as the time at which it was made.`);
  next(`I checked WRL's signature on the file with ${LONG} (tool and version). It is valid for the public key ${wacz.keyId ? `with the ID ${wacz.keyId}` : 'in part 4 of Attachment A'}. I got that key from ${LONG} on ${LONG} (date).`);
  next(checkedTimestamps(wacz, bundle));

  heading('The copies', 10);
  next(`I calculated the SHA-256 of the file that is offered in this case as Exhibit ${SHORT} . It is the same as the SHA-256 of the file in paragraph 8, so the two files are identical.`);
  if (!isFile(capture)) {
    next(`The pages marked as Exhibit ${SHORT} were made from the screenshots in that file. I compared them with the screenshots, and they show the same.`);
  }
  next('WRL wrote Attachment A. I rely on it only as far as paragraph 5 says.');
}

/** The wording of 28 U.S.C. 1746(1), which has all the words of 1746(2) for signers inside the United States. */
function drawSignature({ drawText, blank, gap, ensureSpace }) {
  // Together on one page (123 pt high)
  ensureSpace(124);
  gap(12);
  drawText('I declare under penalty of perjury under the laws of the United States of America that the foregoing is true and correct.');
  blank('Executed on', { width: 260, hint: '(date)' });
  blank('in', { hint: '(city, and state or country)' });
  gap(6);
  blank('Signature:', { width: 360 });
}

const FORMS = {
  requester: {
    title: 'DECLARATION OF THE PERSON WHO ORDERED THE CAPTURE',
    law: 'Declaration under 28 U.S.C. 1746',
    advice: REQUESTER_ADVICE,
    draw: drawRequesterForm,
  },
  'qualified-person': {
    title: 'CERTIFICATION BY A QUALIFIED PERSON',
    law: 'Federal Rules of Evidence 902(13) and 902(14). Signed under 28 U.S.C. 1746',
    advice: QUALIFIED_PERSON_ADVICE,
    draw: drawQualifiedPersonForm,
  },
};

// ---------------------------------------------------------------------------
// Attachment A: WRL's own words
//
// The record says which steps a capture went through: render.stages.scrollMs is
// there since WRL scrolls and changes image tags (March 2026), render.lazyLoad
// since it also fills in addresses and accepts a banner that can't be declined
// (November 2026), captureSettings.browserVersion since December 25, 2026.
// ---------------------------------------------------------------------------

const px = (n) => Number(n).toLocaleString('en-US');

/** How high WRL made the window for the screenshot, when it was higher than usual. */
function tallWindow({ captureSettings: settings, render }) {
  return render?.windowHeight > settings?.viewport?.height ? px(render.windowHeight) : null;
}

/** "1.7.0, source code f2e7787", or null: old files say WRL/0.1, whatever version made them. */
function versionText(software) {
  const [, release, commit] = /^WRL\/([\w.]+)\+([0-9a-f]{7,40})$/.exec(software ?? '') ?? [];
  return commit ? `${release}, source code ${commit}` : null;
}

/** Where the response headers come from, after the sentence about the HTML. */
function headersNote(capture) {
  if (!capture.artifacts?.headers) return '. The HTTP response headers were not recorded for this capture.';
  if (headersFetchedSeparately(capture)) {
    return '. For this capture it fetched the HTTP response headers in a separate request, which did not follow redirects, so they can differ from what the browser received.';
  }
  return ', and the HTTP response headers the browser received with the page.';
}

function fileSteps(settings) {
  return [
    settings.fetchedBy === 'browser'
      ? 'The address answered with a file, not a web page. The browser received the file, and WRL recorded it.'
      : 'The address answered with a file, not a web page. WRL fetched the file without a browser and did not follow redirects.',
    'WRL records the bytes of the file as they arrived, with their content type, and the HTTP response headers.',
  ];
}

function pageSteps(capture) {
  const { captureSettings: settings, render, artifacts } = capture;
  const window = viewportText(settings?.viewport);
  const recent = Boolean(settings?.browserVersion);
  const scrolls = render?.stages?.scrollMs !== undefined;
  const fillsIn = Boolean(render?.lazyLoad);
  const tall = tallWindow(capture);
  const further = render?.moreScreenshots ?? [];

  const steps = [
    `WRL opens the address in a Chromium browser on a server of Cloudflare, Inc.${window ? `, in a window of ${window}.` : ''} The browser follows redirects and runs the scripts of the page. It tells the site that it is Chrome on Windows.${
      recent ? ' A header that Cloudflare adds says that it is automated.' : ''} WRL blocks service workers, which are programs a site can leave running in a browser.${
      recent ? ' When the page wants to move to another host by itself, WRL checks that address first. If the check fails, WRL stays on the page.' : ''}`,
  ];
  if (scrolls) {
    steps.push(`Unless the page is short, WRL scrolls it so that its images load. For this it also changes image tags in the page: images marked to load later are told to load at once${
      fillsIn ? ', and an address that a script would fill in later is filled in (the attributes loading, src and srcset)' : ' (the attribute loading)'}.`);
  }
  if (settings?.consent) {
    steps.push(`If the page shows a cookie banner, WRL declines it where the banner allows that${
      fillsIn ? ', and accepts it only when there is no way to decline' : ''}. WRL clicks nothing else on the page.`);
  }
  steps.push(`${tall ? `For the screenshot WRL made the window ${tall} CSS pixels high. Parts of a page that depend on the height of the window can look different from what a visitor sees. ` : ''}${
    tall && recent ? 'If something fixed to the window, such as a popup, would then have covered too much of the page, WRL held it at its place and size until the screenshot was taken. ' : ''
  }WRL takes a screenshot (PNG) from the top of the page down. Part 2 says how much of the page it shows. Then WRL records the HTML of the page as the browser has it at that moment${headersNote(capture)}${
    artifacts?.screenshotBefore ? ' There is also a screenshot from before WRL tried to close the cookie banner.' : ''}`);
  if (render?.popup) {
    const result = !render.popup.closed ? 'It did not close.'
      : render.popup.screenshotHeight ? 'It closed, and WRL took another screenshot of the top of the page.' : 'It closed.';
    steps.push(`A popup or something else fixed to the window covered the page. After the screenshot and the HTML were recorded, WRL pressed the Escape key once. ${result}`);
  }
  if (further.length > 0) {
    steps.push(`The page is longer than the first screenshot, which ends at ${px(further[0].from)} px. WRL scrolled down and took ${
      further.length === 1 ? '1 further screenshot, which begins there. For it, WRL' : `${further.length} further screenshots. Each begins where the one before ends. For these it`} moved what is fixed to the window out of the picture, and what sticks to the window back to its own place on the page. The HTML is from before that.`);
  }
  return steps;
}

const setUp = ({ scheduleId, crawlId }) => (scheduleId ? 'a schedule' : crawlId ? 'a crawl of a website' : 'a website in WRL');

function processSteps(capture) {
  const settings = capture.captureSettings ?? {};
  const stamp = {
    present: ' It then sends the hash to an independent timestamp authority, which signs the hash with the time (RFC 3161).',
    error: ' It then asked an independent timestamp authority to sign the hash with the time, and got no usable answer.',
  }[capture.wacz.timestampStatus] ?? '';
  return [
    isOrdered(capture)
      ? `The person who orders a capture chooses the address${settings.viewport ? ', the moment and, if they want, the size of the window' : ' and the moment'}. They have no part in the steps that follow.`
      : `WRL started this capture by itself, because somebody had set up ${setUp(capture)} before. That person has no part in the steps that follow.`,
    // Only captures ordered one by one have the answer on record
    `WRL accepts public http and https addresses and refuses private network addresses.${
      capture.threatCheck === 'pass' || !isOrdered(capture) ? ' It asks Google Web Risk whether the address is on a list of dangerous sites.' : ''}`,
    ...(isFile(capture) ? fileSteps(settings) : pageSteps(capture)),
    'WRL packs these records into one file in the open WACZ format (Web Archive Collection Zipped). The manifest in that file, datapackage.json, lists each part with its SHA-256 hash.',
    `WRL computes the SHA-256 hash of the manifest and signs it with its Ed25519 key.${stamp}`,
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

function drawAttachment(flow, capture, { op, origin, bundle }) {
  const { drawText, drawKV, heading, item, gap, fonts } = flow;
  const { wacz, captureSettings: settings, render } = capture;
  const verifyUrl = `${origin}/v1/verify/${capture.captureId}`;
  const keyUrl = `${origin}/.well-known/signing-key`;
  const fileHash = waczFileHash(wacz);

  drawText('ATTACHMENT A: DESCRIPTION BY WEB RESOURCE LEDGER', { font: fonts.bold, size: 14 });
  gap(4);
  drawText('WRL wrote this attachment. The person who signs did not. It is information about the process, not a sworn statement.', { font: fonts.oblique });

  heading('1. The capture');
  drawKV('Address:', capture.url, { mono: true });
  if (render?.finalUrl) drawKV('Final address:', render.finalUrl, { mono: true });
  drawKV('Capture ID:', capture.captureId, { mono: true });
  drawKV(isOrdered(capture) ? 'Ordered:' : 'Put in the queue:', fmtUtc(capture.createdAt));
  if (bundle.signedAt) drawKV('File made:', `${fmtUtc(bundle.signedAt)}, the time in the signed file`);
  if (render?.httpStatus) drawKV('Site answer:', `HTTP ${render.httpStatus}`);
  if (!isFile(capture)) drawKV('Page load:', capture.renderQuality === 'partial' ? 'partial, see part 2' : 'full');
  const location = browserLocationText(settings?.browserLocation);
  if (location) drawKV('Captured from:', location);
  const viewport = viewportText(settings?.viewport);
  const tall = tallWindow(capture);
  if (viewport) drawKV('Window:', tall ? `${viewport} to load the page, ${settings.viewport.width} x ${tall} for the screenshot` : viewport);
  if (settings?.browserVersion) drawKV('Browser:', `Chromium ${settings.browserVersion}`);
  const version = versionText(bundle.software);
  if (version) drawKV('WRL version:', version);

  heading('2. What this capture shows and what it does not show');
  for (const note of captureNotes(capture)) item('-', note);
  if (!isFile(capture)) {
    item('-', 'Files the page loads from other addresses, such as pictures, style sheets and scripts, are not in the file. The pictures are only in the screenshots.');
  }

  heading('3. How WRL makes a capture');
  drawText('The steps run by themselves. Nobody at WRL takes part in them. One person runs WRL (part 6). That person can change WRL\'s software and can reach the stored files and the signing key.');
  if (!isFile(capture) && !settings?.browserVersion) {
    gap(3);
    drawText('This is an older capture, and its record has fewer details than newer ones. The list has the steps that are certain for it. The source code from that time is public (part 6).');
  }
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
  const stamped = [wacz.timestampStatus, wacz.qualifiedTimestampStatus].includes('present');
  drawText(`This is the hash of the manifest in the file, datapackage.json in its canonical JSON form. It is not the hash of the file. The manifest lists the hash of each part, so a changed part no longer matches. WRL signed this hash${stamped ? ', and the timestamps in part 5 are for it' : ''}. The API and the @w-r-l/verify tool call it the bundle hash.`);
  gap(6);
  drawKV('Signature:', 'Ed25519');
  drawKV('Key ID:', wacz.keyId ?? 'not recorded', { mono: true });
  if (bundle.publicKey) drawKV('Public key:', bundle.publicKey, { mono: true });

  heading('5. Timestamps');
  for (const text of timestampTexts(wacz, bundle)) item('-', text);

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
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Makes the PDF form of a capture, always the same bytes for the same capture.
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
 *           bundle?: { signedAt?: string, software?: string, publicKey?: string,
 *             timestamp?: { genTime: string, tsa: string }, qualifiedTimestamp?: { genTime: string, tsa: string } } }} [options]
 *   bundle: what the signed file says, and WRL's public key for it. A form without it
 *   has blanks or says where to look
 * @returns {Promise<{ pdfBytes: Uint8Array, signature: string }>}
 */
export async function generateCertificate(capture, signingKeys, origin, { form = 'requester', operatorInfo = {}, bundle = {} } = {}) {
  const op = { ...defaultOperator, ...operatorInfo };
  const { title, law, advice, draw } = FORMS[form];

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
  const { drawText, blank, gap, newPage, pages } = flow;

  newPage();
  drawReadFirst(flow, advice);
  const firstFormPage = pages.length;

  newPage();
  drawText(title, { font: fonts.bold, size: 15 });
  gap(3);
  drawText(law, { font: fonts.oblique });
  gap(8);
  drawText('Court, case name and case number, if there is a case:');
  blank('');
  gap(12);
  draw(flow, capture, { origin, bundle });
  drawSignature(flow);

  const firstAttachmentPage = pages.length;
  newPage();
  drawAttachment(flow, capture, { op, origin, bundle });

  pages.slice(firstFormPage).forEach((page, i, filed) => {
    const left = `Page ${i + 1} of ${filed.length}`;
    const right = `${firstFormPage + i < firstAttachmentPage ? '' : 'Attachment A, written by WRL. '}Capture ${capture.captureId}`;
    const options = { y: MARGIN / 2, font: fonts.regular, size: 7, color: GREY };
    page.drawText(left, { x: MARGIN, ...options });
    page.drawText(right, { x: PAGE_WIDTH - MARGIN - fonts.regular.widthOfTextAtSize(right, 7), ...options });
  });

  // Saved without object stream compression (determinism requirement)
  const pdfBytes = await doc.save({ useObjectStreams: false });
  return { pdfBytes, signature: await signBytes(signingKeys.privateKey, pdfBytes) };
}
