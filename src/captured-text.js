// tva
/**
 * captured-text.js -- the text of a captured page next to its screenshot, for
 * everybody who can't make out the picture (phase 0348)
 *
 * Browser code of the verification page and of the capture page in the
 * dashboard. The browser loads the text artifact, so that route decides who gets
 * it. What the page says goes in as text, never as HTML.
 *
 * Tests: test/captured-text.test.js
 */

export const CAPTURED_TEXT_JS = `
// About 300 words
var CAPTURED_TEXT_SHOWN = 2000;
// The end of a screenshot's text alternative
var CAPTURED_TEXT_POINTER = '. The words of the page are under \\u201cText of this page\\u201d.';

// What a screenshot shows: the page's title, if WRL has it, and its address
function capturedText_name(title, url) {
  return (title ? '\\u201c' + title + '\\u201d, ' : '') + url;
}

// Fills a section that has only its heading, and shows it. request is the promise
// of a response with the text.
function capturedText_show(section, title, request) {
  function add(tag, className, text) {
    var el = document.createElement(tag);
    el.className = className;
    el.textContent = text;
    section.appendChild(el);
    return el;
  }
  if (title) add('p', 'captured-text-title', 'Title: ' + title);
  request.then(function (res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.text();
  }).then(function (text) {
    add('p', 'captured-text-note', text
      ? 'These are words of the captured page, not of WRL. They come from its HTML, so words in pictures are missing, and some may not be in the screenshot.'
      : 'WRL found no text in the HTML of this page.');
    if (!text) return;

    // By characters, so that none is cut in half, and between words where there are any
    var chars = Array.from(text);
    var start = chars.slice(0, CAPTURED_TEXT_SHOWN).join('');
    var space = chars.length > CAPTURED_TEXT_SHOWN ? start.search(/\\s\\S{0,99}$/) : -1;
    if (space > 0) start = start.slice(0, space);

    var quote = add('blockquote', 'captured-text', start);
    quote.setAttribute('dir', 'auto');
    if (start.length === text.length) return;

    var button = add('button', 'btn btn--ghost', 'Show the whole text (' + chars.length.toLocaleString('en-US') + ' characters)');
    button.type = 'button';
    button.addEventListener('click', function () {
      // The focus goes to the first new word, so that a screen reader reads on there
      var rest = document.createElement('span');
      rest.textContent = text.slice(start.length);
      rest.tabIndex = -1;
      quote.appendChild(rest);
      button.remove();
      rest.focus({ preventScroll: true });
    });
  }, function () {
    add('p', 'captured-text-note', 'WRL could not load the text. Reload the page to try again.');
  }).then(function () { section.hidden = false; });
}
`;

export const CAPTURED_TEXT_CSS = `
/* Text of this page (phase 0348) */
.captured-text-title { font-weight: var(--weight-medium); overflow-wrap: anywhere; }
.captured-text-note { font-size: var(--text-sm); color: var(--color-text-muted); margin-top: var(--space-2); }
.captured-text { max-width: 70ch; margin: var(--space-3) 0; padding-left: var(--space-4); border-left: 3px solid var(--color-border); overflow-wrap: anywhere; }
.captured-text span:focus { outline: none; }
`;
