// tva
// PDF exhibits (phase 0323): the screenshots of a case or of one capture, cut
// into letter or A4 pages with the facts about the capture on each. The browser
// makes the PDF. A decoded screenshot takes up to 164 MB, more than a Worker
// has, and nothing about the exhibit has to leave the user's computer.
// Exports a JS string constant for inline use in the HTML shell.
import { caseFilePart } from '../case-report.js';

export const EXHIBITS_JS = `
// ---------------------------------------------------------------------------
// The pages. Lengths are in points (1/72 inch), those of a screenshot in CSS px
// ---------------------------------------------------------------------------

var EXHIBITS_PAPERS = { letter: [612, 792], a4: [595.28, 841.89] };
var EXHIBITS_SIDE = 36;
var EXHIBITS_TOP = 28;
var EXHIBITS_FOOT = 70;            // the margin at the bottom with the footer in it
var EXHIBITS_OVERLAP = 48;         // px that a page repeats of the one before, about two lines
var EXHIBITS_PER_FILE = 20;        // captures in one PDF
var EXHIBITS_SIZES = {
  sharp: { label: 'Sharp (up to 50 MB per file)', dpi: 200, quality: 0.85, bytes: 50e6 },
  small: { label: 'Small (up to 5 MB per file)', dpi: 130, quality: 0.6, bytes: 5e6 },
};
var EXHIBITS_TEXT_SCALE = 4;       // px per point of a text that is drawn as a picture
var EXHIBITS_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// The paper people use where the language of the browser is spoken.
function exhibits_paper(language) {
  var region = '';
  try {
    region = new Intl.Locale(language || '').maximize().region;
  } catch (e) { /* not a language: A4 */ }
  return region === 'US' || region === 'CA' ? 'letter' : 'a4';
}

// How a screenshot goes onto pages: 'scale' is points per px. 16 px, the normal
// text of most pages, is 6.75 pt high on letter and 6.5 pt on A4 for a page of
// 1280 px. A wider one gets the paper on its side, and a phone page is no
// larger than on a screen.
function exhibits_layout(cssWidth, cssHeight, paper) {
  var size = EXHIBITS_PAPERS[paper];
  if (16 * (size[0] - 2 * EXHIBITS_SIDE) / cssWidth < 6.5) size = [size[1], size[0]];
  var scale = Math.min(0.75, (size[0] - 2 * EXHIBITS_SIDE) / cssWidth);
  var most = Math.floor((size[1] - EXHIBITS_TOP - EXHIBITS_FOOT) / scale);
  var slices = [];
  for (var top = 0; slices.length === 0 || top + EXHIBITS_OVERLAP < cssHeight; top += most - EXHIBITS_OVERLAP) {
    slices.push({ top: top, height: Math.min(most, cssHeight - top) });
  }
  return { width: size[0], height: size[1], scale: scale, slices: slices };
}

function exhibits_utc(iso) {
  var parts = new Date(iso).toISOString().split('T');
  var day = parts[0].split('-').map(Number);
  return day[2] + ' ' + EXHIBITS_MONTHS[day[1] - 1] + ' ' + day[0] + ', ' + parts[1].slice(0, 8) + ' UTC';
}

// ---------------------------------------------------------------------------
// Text. The fonts every PDF reader has know the letters of western Europe
// (WinAnsi). Text with others is drawn as a picture.
// ---------------------------------------------------------------------------

var EXHIBITS_WINANSI = '\\u20ac\\u0000\\u201a\\u0192\\u201e\\u2026\\u2020\\u2021\\u02c6\\u2030\\u0160\\u2039\\u0152\\u0000\\u017d\\u0000' +
  '\\u0000\\u2018\\u2019\\u201c\\u201d\\u2022\\u2013\\u2014\\u02dc\\u2122\\u0161\\u203a\\u0153\\u0000\\u017e\\u0178';

// The inside of a PDF string, in ASCII. null when a letter is missing.
function exhibits_encode(text) {
  var out = '';
  for (var i = 0; i < text.length; i++) {
    var c = text.charCodeAt(i);
    if (c > 0xff || (c > 0x7e && c < 0xa0)) c = c > 0xff && EXHIBITS_WINANSI.indexOf(text[i]) >= 0 ? 0x80 + EXHIBITS_WINANSI.indexOf(text[i]) : 0;
    if (c < 0x20) return null;
    if (c === 0x28 || c === 0x29 || c === 0x5c) out += '\\\\' + text[i];
    else out += c > 0x7e ? '\\\\' + c.toString(8) : text[i];
  }
  return out;
}

var EXHIBITS_FONTS = { plain: 'F1', bold: 'F2', code: 'F3' };

// A page under construction: 'ops' is what is drawn, 'images' the pictures in it.
function exhibits_newPage(size) {
  return { width: size.width, height: size.height, ops: [], images: [], links: [], waits: [] };
}

function exhibits_num(n) {
  return String(Math.round(n * 100) / 100);
}

function exhibits_putImage(page, at, image, x, y, width, height) {
  page.images.push(image);
  page.ops[at] = 'q ' + [width, 0, 0, height, x, y].map(exhibits_num).join(' ') + ' cm /Im' + page.images.length + ' Do Q';
}

function exhibits_putText(page, tools, x, y, size, font, text) {
  var encoded = exhibits_encode(text);
  if (encoded !== null) {
    page.ops.push('BT /' + EXHIBITS_FONTS[font] + ' ' + size + ' Tf ' + exhibits_num(x) + ' ' + exhibits_num(y) + ' Td (' + encoded + ') Tj ET');
    return;
  }
  var at = page.ops.push('') - 1;
  page.waits.push(tools.textImage(text, size, font === 'bold').then(function(image) {
    exhibits_putImage(page, at, image, x, y - 0.35 * size, image.width / EXHIBITS_TEXT_SCALE, image.height / EXHIBITS_TEXT_SCALE);
  }));
}

function exhibits_measure(tools, text, size, font) {
  return font === 'code' ? text.length * size * 0.6 : tools.measure(text, size, font === 'bold');
}

// Lines that fit into a width. A word that is too long, such as an address, is cut.
function exhibits_wrap(tools, text, width, size, font) {
  var lines = [];
  var line = '';
  text.split(' ').forEach(function(word) {
    var longer = line ? line + ' ' + word : word;
    if (exhibits_measure(tools, longer, size, font) <= width) { line = longer; return; }
    if (line) lines.push(line);
    line = '';
    Array.from(word).forEach(function(letter) {
      if (line && exhibits_measure(tools, line + letter, size, font) > width) { lines.push(line); line = ''; }
      line += letter;
    });
  });
  lines.push(line);
  return lines;
}

// ---------------------------------------------------------------------------
// What is on the pages of one capture
// ---------------------------------------------------------------------------

// The facts of the first page as [label, text, font].
function exhibits_rows(data, sha256, more) {
  var render = data.render || {};
  var place = data.captureSettings && data.captureSettings.browserLocation;
  var stamps = data.timestamps || {};
  var times = [stamps.standard && 'Standard (RFC 3161)', stamps.qualified && 'Qualified (eIDAS)'].filter(Boolean).join(', ');
  return [
    ['Page title', render.title],
    ['Address', data.url],
    ['Final address', render.finalUrl],
    ['Captured', exhibits_utc(data.completedAt)],
    ['Captured from', place ? place.colo + ', ' + place.country + ' (Cloudflare data center)' : ''],
    ['Page answer', render.httpStatus ? 'HTTP ' + render.httpStatus : ''],
    ['Timestamps', times || 'None'],
    ['Capture ID', data.id, 'code'],
    ['Signed file', data.wacz && data.wacz.sha256, 'code'],
    ['Manifest hash', data.wacz && data.wacz.bundleHash, 'code'],
    ['Screenshot hash', sha256 && 'sha256:' + sha256, 'code'],
  ].concat((more || []).map(function(hash, i) { return ['Screenshot ' + (i + 2) + ' hash', 'sha256:' + hash, 'code']; }), [
    ['Check it at', data.wacz && data.verifyUrl],
  ]).filter(function(row) { return row[1]; });
}

// The sentences of the first page, by heading.
function exhibits_words(data, picture) {
  var shows = [];
  if (picture) {
    var several = picture.more.length > 0;
    shows.push(picture.pages === 1 ? 'The next page shows the screenshot WRL took of the page.'
      : 'The next ' + picture.pages + ' pages show the ' + (several ? (picture.more.length + 1) + ' screenshots WRL took of the page, one below the other' : 'screenshot WRL took of the page') +
        ', cut from top to bottom. Each repeats the last ' + EXHIBITS_OVERLAP + ' px of the one before.');
    shows.push((several ? 'Together the screenshots are ' : 'The screenshot is ') + picture.width.toLocaleString('en-US') + ' px wide and ' + picture.height.toLocaleString('en-US') + ' px high. WRL was not signed in to the site.');
  } else {
    shows.push('The address answered with a file, such as a PDF, so there is no screenshot. ' +
      (data.wacz ? 'The file is in the signed bundle, which you can download at the address above.' : 'WRL has the file.'));
  }
  (data.warnings || []).forEach(function(warning) { shows.push(warning.label + '. ' + warning.text); });
  return [
    [picture ? 'What the pictures show' : 'What this is', shows],
    [picture ? "What they don't show" : "What it doesn't show", [
      picture && 'Parts of the page that open on a click, and what a visitor with an account sees.',
      'That the page told the truth, or who wrote it.',
      'When the page was first or last online.',
    ].filter(Boolean)],
    ['', ['This PDF is a copy for reading. ' + (data.wacz
      ? 'The evidence is the signed file (WACZ). Anyone can download and check it at the address above.'
      : 'WRL could not make a signed file of this capture.')]],
  ];
}

// The line that names the capture: 'Exhibit A-3', 'Item 3', or nothing.
function exhibits_name(label, itemNo) {
  if (itemNo === null) return label;
  return label ? label + '-' + itemNo : 'Item ' + itemNo;
}

// The facts, on as many pages as they need.
function exhibits_factPages(tools, size, name, data, sha256, picture) {
  var pages = [];
  var page;
  var y;
  var width = size.width - 2 * EXHIBITS_SIDE;
  function room(height) {
    if (page && y - height >= EXHIBITS_FOOT) return;
    page = exhibits_newPage(size);
    pages.push(page);
    y = size.height - EXHIBITS_TOP - 12;
  }
  function put(text, x, across, textSize, font) {
    exhibits_wrap(tools, text, across, textSize, font).forEach(function(line) {
      room(textSize * 1.4);
      exhibits_putText(page, tools, x, y, textSize, font, line);
      y -= textSize * 1.4;
    });
  }
  put(name || 'Web capture', EXHIBITS_SIDE, width, 16, 'bold');
  y -= 6;
  exhibits_rows(data, sha256, picture && picture.more).forEach(function(row) {
    room(13);
    exhibits_putText(page, tools, EXHIBITS_SIDE, y, 9, 'bold', row[0]);
    var from = y;
    var on = page;
    put(row[1], EXHIBITS_SIDE + 95, width - 95, row[2] === 'code' ? 8.5 : 9, row[2] || 'plain');
    if (row[0] === 'Check it at' && on === page) page.links.push({ url: row[1], box: [EXHIBITS_SIDE + 95, y + 8, EXHIBITS_SIDE + width, from + 9] });
    y -= 2;
  });
  exhibits_words(data, picture).forEach(function(group) {
    y -= 8;
    if (group[0]) put(group[0], EXHIBITS_SIDE, width, 11, 'bold');
    group[1].forEach(function(sentence) {
      if (group[0]) { room(14); exhibits_putText(page, tools, EXHIBITS_SIDE + 2, y, 10, 'plain', '\\u2022'); }
      put(sentence, EXHIBITS_SIDE + (group[0] ? 12 : 0), width - 12, 10, 'plain');
    });
  });
  return pages;
}

function exhibits_foot(page, tools, name, data, number, total) {
  var right = page.width - EXHIBITS_SIDE;
  var left = right - EXHIBITS_SIDE - 150;
  page.ops.push('0.5 w ' + EXHIBITS_SIDE + ' 64 m ' + exhibits_num(right) + ' 64 l S');
  var url = exhibits_wrap(tools, data.url, left, 8, 'plain');
  if (url.length > 2) url = [url[0], url[1].slice(0, -3) + '\\u2026'];
  url.concat('Captured ' + exhibits_utc(data.completedAt) + ' by Web Resource Ledger, ' + data.id).forEach(function(line, i) {
    exhibits_putText(page, tools, EXHIBITS_SIDE, 53 - 10 * i, 8, 'plain', line);
  });
  var size = 11;
  while (size > 6 && exhibits_measure(tools, name, size, 'bold') > 140) size -= 1;
  if (name) exhibits_putText(page, tools, right - exhibits_measure(tools, name, size, 'bold'), 51, size, 'bold', name);
  var place = 'Page ' + number + ' of ' + total;
  exhibits_putText(page, tools, right - exhibits_measure(tools, place, 9, 'plain'), 37, 9, 'plain', place);
}

// All pages of one capture. 'loaded' is what tools.load gave.
function exhibits_capturePages(loaded, itemNo, options, tools) {
  var data = loaded.data;
  var name = exhibits_name(options.label, itemNo);
  var size = EXHIBITS_SIZES[options.size];
  var isFile = !loaded.slice;
  var view = data.captureSettings && data.captureSettings.viewport;
  var cssWidth = (view && view.width) || 1280;
  var cssHeight = isFile ? 0 : Math.round(loaded.height * cssWidth / loaded.width);
  var layout = exhibits_layout(cssWidth, cssHeight, options.paper);
  var pages = exhibits_factPages(tools, layout, name, data, loaded.sha256,
    isFile ? null : { pages: layout.slices.length, width: cssWidth, height: cssHeight, more: loaded.more });
  var px = loaded.width / cssWidth;
  var drawn = isFile ? Promise.resolve() : layout.slices.reduce(function(before, slice) {
    return before.then(function() {
      var wide = cssWidth * layout.scale;
      var high = slice.height * layout.scale;
      var top = Math.round(slice.top * px);
      var pixels = Math.min(Math.round(slice.height * px), loaded.height - top);
      return loaded.slice(top, pixels, Math.min(loaded.width, Math.round(wide / 72 * size.dpi)), size.quality).then(function(image) {
        var page = exhibits_newPage(layout);
        var box = [(layout.width - wide) / 2, layout.height - EXHIBITS_TOP - high, wide, high];
        exhibits_putImage(page, page.ops.length, image, box[0], box[1], wide, high);
        // A thin frame shows where a white page ends
        page.ops.push('q 0.7 G 0.5 w ' + box.map(exhibits_num).join(' ') + ' re S Q');
        pages.push(page);
      });
    });
  }, Promise.resolve());
  return drawn.then(function() {
    pages.forEach(function(page, i) { exhibits_foot(page, tools, name, data, i + 1, pages.length); });
    return Promise.all(pages.reduce(function(all, page) { return all.concat(page.waits); }, []));
  }).then(function() { return pages; });
}

// ---------------------------------------------------------------------------
// The PDF file
// ---------------------------------------------------------------------------

// What a page adds to a file, a little more than it takes.
function exhibits_pageBytes(page) {
  return page.ops.join('').length + page.images.reduce(function(sum, image) { return sum + image.jpeg.size + 300; }, 1000);
}

function exhibits_pdf(pages, title) {
  var parts = [];
  var size = 0;
  var offsets = [];
  // Strings are ASCII, so one letter is one byte
  function put(part) { parts.push(part); size += typeof part === 'string' ? part.length : part.size; }
  function object(id, body, stream) {
    offsets[id] = size;
    put(id + ' 0 obj\\n' + body);
    if (stream) { put('\\nstream\\n'); put(stream); put('\\nendstream'); }
    put('\\nendobj\\n');
  }
  var wide = Array.from(title).map(function(letter) {
    return letter.split('').map(function(unit) { return ('000' + unit.charCodeAt(0).toString(16)).slice(-4); }).join('');
  }).join('');
  var next = 7;
  var ids = [];

  put('%PDF-1.4\\n%');
  put(new Blob([new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 0x0a])]));
  object(3, '<< /Title <feff' + wide + '> /Creator (Web Resource Ledger) >>');
  ['Helvetica', 'Helvetica-Bold', 'Courier'].forEach(function(font, i) {
    object(4 + i, '<< /Type /Font /Subtype /Type1 /BaseFont /' + font + ' /Encoding /WinAnsiEncoding >>');
  });
  pages.forEach(function(page) {
    var images = page.images.map(function(image) {
      object(next, '<< /Type /XObject /Subtype /Image /Width ' + image.width + ' /Height ' + image.height +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + image.jpeg.size + ' >>', image.jpeg);
      return next++;
    });
    var content = page.ops.join('\\n');
    object(next, '<< /Length ' + content.length + ' >>', content);
    var links = page.links.map(function(link) {
      return '<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [' + link.box.map(exhibits_num).join(' ') + '] /A << /S /URI /URI (' + exhibits_encode(link.url) + ') >> >>';
    });
    object(next + 1, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + page.width + ' ' + page.height + '] /Contents ' + next + ' 0 R' +
      ' /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >> /XObject << ' +
      images.map(function(id, i) { return '/Im' + (i + 1) + ' ' + id + ' 0 R'; }).join(' ') + ' >> >>' +
      (links.length ? ' /Annots [' + links.join(' ') + ']' : '') + ' >>');
    ids.push(next + 1);
    next += 2;
  });
  object(2, '<< /Type /Pages /Count ' + ids.length + ' /Kids [' + ids.map(function(id) { return id + ' 0 R'; }).join(' ') + '] >>');
  object(1, '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /DisplayDocTitle true >> >>');
  var xref = size;
  var table = 'xref\\n0 ' + next + '\\n0000000000 65535 f \\n';
  for (var id = 1; id < next; id++) table += ('0000000000' + offsets[id]).slice(-10) + ' 00000 n \\n';
  put(table + 'trailer\\n<< /Size ' + next + ' /Root 1 0 R /Info 3 0 R >>\\nstartxref\\n' + xref + '\\n%%EOF\\n');
  return new Blob(parts, { type: 'application/pdf' });
}

// ---------------------------------------------------------------------------
// From captures to files
// ---------------------------------------------------------------------------

// What needs a browser: loading a capture with its screenshot, cutting that,
// and drawing and measuring text.
function exhibits_browserTools() {
  var pen = document.createElement('canvas').getContext('2d');
  function font(size, bold) { return (bold ? 'bold ' : '') + size + 'px Helvetica, Arial, sans-serif'; }
  function jpeg(canvas, quality) {
    return new Promise(function(resolve, reject) {
      canvas.toBlob(function(blob) {
        if (blob) resolve({ jpeg: blob, width: canvas.width, height: canvas.height });
        else reject(new Error('The browser could not write the picture'));
        canvas.width = canvas.height = 0; // gives the memory back at once
      }, 'image/jpeg', quality);
    });
  }
  function canvas(width, height) {
    var el = document.createElement('canvas');
    el.width = Math.max(1, width);
    el.height = Math.max(1, height);
    var context = el.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, el.width, el.height);
    context.fillStyle = '#000';
    context.imageSmoothingQuality = 'high';
    return context;
  }
  function answer(res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res;
  }
  return {
    measure: function(text, size, bold) {
      pen.font = font(size, bold);
      return pen.measureText(text).width;
    },
    textImage: function(text, size, bold) {
      var px = size * EXHIBITS_TEXT_SCALE;
      pen.font = font(px, bold);
      var context = canvas(Math.ceil(pen.measureText(text).width) + 2, Math.ceil(px * 1.4));
      context.font = font(px, bold);
      context.fillText(text, 0, px * 1.05);
      return jpeg(context.canvas, 0.9);
    },
    load: function(id) {
      return apiFetch('/v1/captures/' + id).then(answer).then(function(res) { return res.json(); }).then(function(data) {
        if (data.artifacts && data.artifacts.resource) return { data: data, close: function() {} };
        return exhibits_wholePage(data, canvas, jpeg);
      });
    },
  };
}

// The screenshots of a page as one picture, in pixels of the first. A long page
// has further ones below it, with fewer pixels (phase 0330). Only one is decoded
// at a time.
function exhibits_wholePage(data, canvas, jpeg) {
  var base = '/v1/captures/' + data.id + '/artifacts/screenshot';
  var further = (data.render && data.render.moreScreenshots) || [];
  var open = null; // { part, bitmap }

  function fetchPart(path) {
    return apiFetch(path, { timeoutMs: 120000 }).then(function(res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.arrayBuffer();
    }).then(function(bytes) {
      return crypto.subtle.digest('SHA-256', bytes).then(function(digest) {
        return {
          blob: new Blob([bytes], { type: 'image/png' }),
          sha256: Array.from(new Uint8Array(digest)).map(function(b) { return ('0' + b.toString(16)).slice(-2); }).join(''),
        };
      });
    });
  }
  function close() {
    if (open) open.bitmap.close();
    open = null;
  }
  function bitmapOf(part) {
    if (open && open.part === part) return Promise.resolve(open.bitmap);
    close();
    return createImageBitmap(part.blob).then(function(bitmap) {
      open = { part: part, bitmap: bitmap };
      return bitmap;
    });
  }

  return Promise.all([base].concat(further.map(function(_, i) { return base + '-' + (i + 2); })).map(fetchPart)).then(function(parts) {
    return bitmapOf(parts[0]).then(function(first) {
      var width = first.width;
      var top = first.height;
      parts[0].top = 0;
      parts[0].bottom = top;
      further.forEach(function(piece, i) {
        parts[i + 1].top = top;
        top = parts[i + 1].bottom = parts[0].bottom + Math.round((piece.to - further[0].from) * parts[0].bottom / further[0].from);
      });
      return {
        data: data,
        sha256: parts[0].sha256,
        more: parts.slice(1).map(function(part) { return part.sha256; }),
        width: width,
        height: top,
        slice: function(from, height, across, quality) {
          var context = canvas(across, Math.round(across * height / width));
          function down(y) { return Math.round((y - from) * context.canvas.height / height); }
          return parts.filter(function(part) { return part.top < from + height && part.bottom > from; }).reduce(function(before, part) {
            return before.then(function() { return bitmapOf(part); }).then(function(bitmap) {
              var a = Math.max(from, part.top);
              var b = Math.min(from + height, part.bottom);
              var px = bitmap.height / (part.bottom - part.top);
              context.drawImage(bitmap, 0, (a - part.top) * px, bitmap.width, (b - a) * px, 0, down(a), context.canvas.width, down(b) - down(a));
            });
          }, Promise.resolve()).then(function() { return jpeg(context.canvas, quality); });
        },
        close: close,
      };
    });
  });
}

// Makes the PDFs, one capture after the other, so only one screenshot is in
// memory. A new file starts after EXHIBITS_PER_FILE captures, or when the next
// capture would take the file past its size.
//   items    [{ id, itemNo }], itemNo null for a capture that is not in a case
//   options  { label, paper, size, name, onProgress(number, of), stopped() }
// Resolves with { files: [{ name, blob }], skipped: [itemNo] }.
function exhibits_make(items, options, tools) {
  tools = tools || exhibits_browserTools();
  var files = [];
  var skipped = [];
  var open = null; // the file being filled: { pages, bytes, numbers, last }
  var stopped = options.stopped || function() { return false; };

  function finish() {
    if (!open) return;
    var from = open.numbers[0];
    var to = open.numbers[open.numbers.length - 1];
    var title = exhibits_name(options.label, from) || 'Web capture';
    if (from !== to) title += ' to ' + (options.label ? options.label.split(' ').pop() + '-' : '') + to;
    files.push({
      name: from === null ? 'wrl-exhibit-' + new URL(open.last.url).hostname + '-' + open.last.id + '.pdf'
        : 'wrl-exhibits-' + options.name + '-items-' + from + '-to-' + to + '.pdf',
      blob: exhibits_pdf(open.pages, title),
    });
    open = null;
  }

  return items.reduce(function(before, item, i) {
    return before.then(function() {
      if (stopped()) return;
      if (options.onProgress) options.onProgress(i + 1, items.length);
      return tools.load(item.id).then(function(loaded) {
        return exhibits_capturePages(loaded, item.itemNo, options, tools).finally(loaded.close).then(function(pages) {
          var bytes = pages.reduce(function(sum, page) { return sum + exhibits_pageBytes(page); }, 0);
          if (open && (open.numbers.length === EXHIBITS_PER_FILE || open.bytes + bytes > EXHIBITS_SIZES[options.size].bytes)) finish();
          if (!open) open = { pages: [], bytes: 2000, numbers: [] };
          open.pages = open.pages.concat(pages);
          open.bytes += bytes;
          open.numbers.push(item.itemNo);
          open.last = loaded.data;
        });
      }).catch(function() { skipped.push(item.itemNo); }); // the caller names them to the user
    });
  }, Promise.resolve()).then(function() {
    if (stopped()) return { files: [], skipped: [] };
    finish();
    return { files: files, skipped: skipped };
  });
}

// ---------------------------------------------------------------------------
// The form: a panel on the page of a case, and a button on that of a capture
// ---------------------------------------------------------------------------

var exhibits_filePart = ${caseFilePart.toString()};

function exhibits_field(form, id, labelText, control) {
  var row = cases_el('div', 'sites-field');
  var label = cases_el('label', '', labelText);
  label.htmlFor = control.id = id;
  control.className = 'input';
  row.appendChild(label);
  row.appendChild(control);
  form.appendChild(row);
  return control;
}

function exhibits_select(choices, chosen) {
  var select = document.createElement('select');
  choices.forEach(function(choice) {
    var option = document.createElement('option');
    option.value = choice[0];
    option.textContent = choice[1];
    select.appendChild(option);
  });
  select.value = chosen;
  return select;
}

// getItems gives the captures at the moment of the click. Returns
// { el, first, make }: the form, its first field and its button.
function exhibits_form(getItems, name) {
  var form = cases_el('div', 'exhibits');
  var label = document.createElement('input');
  label.type = 'text';
  label.maxLength = 40;
  label.placeholder = 'Exhibit A';
  exhibits_field(form, 'exhibit-label', 'Exhibit label (optional)', label);
  var paper = exhibits_field(form, 'exhibit-paper', 'Paper',
    exhibits_select([['letter', 'US letter'], ['a4', 'A4']], exhibits_paper(navigator.language)));
  var size = exhibits_field(form, 'exhibit-size', 'File size',
    exhibits_select(Object.keys(EXHIBITS_SIZES).map(function(key) { return [key, EXHIBITS_SIZES[key].label]; }), 'sharp'));
  var progress = cases_el('p', 'sites-hint');
  progress.hidden = true;
  var result = cases_el('div', 'exhibits-result');
  result.setAttribute('role', 'status');
  var links = [];
  var halted = false;

  var make = cases_button('Make PDF', 'btn--primary', function() {
    var items = getItems();
    halted = false;
    make.disabled = true;
    stop.hidden = progress.hidden = false;
    result.textContent = '';
    links.forEach(function(link) { URL.revokeObjectURL(link.href); });
    links = [];
    exhibits_make(items, {
      label: label.value.trim(),
      paper: paper.value,
      size: size.value,
      name: name,
      onProgress: function(number, of) { progress.textContent = of === 1 ? 'Drawing the pages...' : 'Drawing capture ' + number + ' of ' + of + '...'; },
      stopped: function() { return halted || !form.isConnected; },
    }).then(function(made) {
      make.disabled = false;
      stop.hidden = progress.hidden = true;
      if (halted) { result.textContent = 'Stopped.'; return; }
      show(made, items.length);
    });
  });
  var stop = cases_button('Stop', 'btn--ghost', function() {
    halted = true;
    make.focus();
  });
  stop.hidden = true;

  function show(made, asked) {
    if (made.files.length > 1) result.appendChild(cases_el('p', '', made.files.length + ' files. Save each of them:'));
    var list = cases_el('ul', 'cases-files');
    made.files.forEach(function(file) {
      var link = cases_link(URL.createObjectURL(file.blob), 'Save ' + file.name + ' (' + formatBytes(file.blob.size) + ')');
      link.download = file.name;
      links.push(link);
      var row = cases_el('li');
      row.appendChild(link);
      list.appendChild(row);
    });
    if (made.files.length) result.appendChild(list);
    if (made.skipped.length) {
      result.appendChild(cases_el('p', '', asked === 1 ? 'The PDF could not be made, because the screenshot did not load. Try again.'
        : 'Not in the PDF, because the screenshot did not load: ' + (made.skipped.length === 1 ? 'item ' : 'items ') + made.skipped.join(', ') + '.'));
    }
    if (made.files.length === 1 && links[0].click) links[0].click();
  }

  var buttons = cases_el('div', 'cases-actions');
  buttons.appendChild(make);
  buttons.appendChild(stop);
  form.appendChild(buttons);
  form.appendChild(progress);
  form.appendChild(result);
  return { el: form, first: label, make: make };
}

function exhibits_casePanel(page, panel) {
  panel.appendChild(cases_el('h2', 'sites-group-heading', 'Make exhibits'));
  panel.appendChild(cases_el('p', 'sites-intro', 'A PDF with the screenshots of this case, cut into pages you can print or file. ' +
    'Each page has the address, the time and the capture ID. The number after the label is the item number in this case. ' +
    'Your notes are not in it. After ' + EXHIBITS_PER_FILE + ' captures a new file starts.'));
  function complete() { return page.record.captures.filter(function(item) { return item.status === 'complete'; }); }
  var form = exhibits_form(complete, exhibits_filePart(page.record.name));
  var state = cases_el('p', 'sites-hint');
  panel.appendChild(state);
  panel.appendChild(form.el);
  page.onUpdate = function() {
    var left = page.record.captures.length - complete().length;
    form.make.hidden = !complete().length;
    state.textContent = !complete().length ? 'This case has no finished captures yet.'
      : left === 1 ? '1 item has no finished capture and is left out.'
      : left ? left + ' items have no finished capture and are left out.' : '';
    state.hidden = !state.textContent;
  };
  page.onUpdate();
  return form.first;
}

// The button on the page of a complete capture, which opens the form.
function exhibits_captureForm(data) {
  var box = cases_el('div', 'exhibits');
  var form = null;
  var button = cases_button('Make an exhibit (PDF)', 'btn--ghost', function() {
    if (form) { form.el.remove(); form = null; button.setAttribute('aria-expanded', 'false'); return; }
    form = exhibits_form(function() { return [{ id: data.id, itemNo: null }]; });
    box.appendChild(form.el);
    button.setAttribute('aria-expanded', 'true');
    form.first.focus();
  });
  button.setAttribute('aria-expanded', 'false');
  box.appendChild(button);
  return box;
}
`;
