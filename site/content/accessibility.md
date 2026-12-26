---
layout: layouts/doc.njk
title: Accessibility
description: What works in WRL with a keyboard, a screen reader or large text, what doesn't yet, how it was tested, and whom to write to when something fails.
---

# Accessibility

This page says what works in WRL if you don't use a mouse, can't see the screen well or can't see it at all, and what doesn't work yet. It was last checked on 25 December 2026.

## What works

- **Keyboard.** You can sign in, capture a page, compare captures, build a case, share it, make its report, and set up crawls and schedules without a mouse. When a new page of the dashboard opens, the focus goes to its heading.
- **Messages.** "Capture submitted", "Capture complete", "Note saved" and the like are in live regions, so that a screen reader can read them out while you do something else.
- **The words of a captured page.** The screenshot is a picture. The title and the words of the page are under **Text of this page**, in the dashboard and on the public [verification page](/verification/#the-words-of-the-page).
- **Comparisons.** Changed text is marked with the words "added" and "removed", not only with color.
- **Large text.** At 400% zoom in a window of 1280 pixels, and on a phone, the pages of the dashboard, the verification page and a shared case need no scrolling to the side.
- **Case reports.** The PDF has headings, bookmarks and tags for screen readers.
- **Emails.** They have headings.

## What doesn't work yet

- **The forms for US courts.** The PDFs have no tags and no headings, and their lines for answers, date and signature aren't form fields. Their text is in the right order.
- **PDF exhibits.** They have the screenshots as pictures, without the text of the page. The text is at the verification address that each exhibit names.
- **The structure of a captured page.** Text of this page is one block without headings, paragraphs or links, and words in pictures are missing. For the structure, download **HTML snapshot** from the capture in the dashboard and open it in your browser.
- **Other languages.** WRL doesn't mark the language of the captured text. A screen reader may read a German page with an English voice.
- **Small things.** The list of captures and an empty list of schedules are marked up wrongly as lists. The checkboxes for the scopes of an API key are small. The links at the end of the verification page look almost like the text around them.

## How it was tested

- By keyboard alone, in Chromium, with a look at the focus, at the accessibility tree that a screen reader reads, and at what the live regions say.
- With [axe-core](https://github.com/dequelabs/axe-core), a tool that finds common faults, on the pages of the dashboard, on the verification page and on a shared case.
- At widths of 1280, 640, 390 and 320 pixels.

WRL has not been tested with a real screen reader, a braille display or voice control, nor in Firefox or Safari. The payment form, the Chrome extension and the upload of your own files were not part of the keyboard test.

## If something doesn't work for you

Write to [hello@webresourceledger.com](mailto:hello@webresourceledger.com). Say which page it was, what you wanted to do, and which browser and which aid you use. If you need the content of a capture in another form, write to the same address. [Support](/support/) says how long an answer usually takes.
