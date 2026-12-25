# Outcome

**Make exhibits** on a case and **Make an exhibit (PDF)** on a capture give a PDF that can be
printed and filed.

- `src/ui/ui-exhibits.js`: the layout, the text, the PDF writer and the form.
- `test/ui-exhibits.test.js`: the PDF with stand-ins for the canvas, read back with `pdf-lib`.
- `test/integration/exhibits.test.js`: Chromium and the Worker. The screenshot has bands of known
  greys, and the test finds them at the right place on each page.

No API change and no migration.

## Checked

20 captures of pages with 0.3 to 13 MB per screenshot, in both sizes and on both papers. Firefox and
WebKit made the same 52 pages from 5 captures as Chromium. The files opened in Quick Look on macOS, poppler and pdf-lib. The form works by keyboard and at 390 px.

## Surprises

- A capture made with a phone window is long: 26,256 px, or 30 pages. The PDF shows it at the size it
  has on a screen, so three columns on one page would be a way to save paper later.

## Backlog changes

No change there.
