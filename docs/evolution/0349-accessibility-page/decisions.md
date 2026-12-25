# Decisions

## What the page says

What works, what doesn't yet, how it was tested, and an address. It names no standard and
no law: nobody audited WRL against one, and a sentence such as "partially conforms" is a
legal statement in some countries. A test keeps such words off the page.

## Where each sentence comes from

- Keyboard, messages, focus: the persona test of 25 December and phases 0346 to 0348,
  each checked in Chromium.
- axe-core and the four widths: the run of phase 0346 over the views of the dashboard, the
  verification page and a shared case. The two pages that phase 0348 changed were checked
  again.
- Certificate: one made with `src/certificate.js` for this page. `pdfinfo` says "Tagged:
  no" and "Form: none", and `pdftotext -raw` has the text in order.
- Case report: `src/pdf.js` prints it with `tagged` and `outline`.

axe-core did not run again over all views, the docs and the landing page, because the Mac
is shared with other builds. The page doesn't claim a run over the docs and the landing
page.

## Where it is linked

In the footers of the docs, all seven files of the landing page and the dashboard, after
"Support", and in the nav of the docs and in `llms.txt`. The verification page has a footer
of its own with two legal links, and the brief doesn't name it.
