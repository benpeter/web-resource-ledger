# Decisions

## The user's browser makes the PDF

A screenshot of 2560 by 16,000 pixels takes 164 MB once it is decoded. A Worker has 128 MB, so it
can't cut one. WRL's own browser could, as it prints the case report, but a PDF of a case would
hold a browser for a minute or more, and captures need those browsers.

The user's browser has the memory and the picture. It loads one screenshot at a time and keeps
only the finished pages as JPEG. The screenshot of a phone page is 26,256 px high, and that
works too.

## No PDF library in the dashboard

`pdf-lib` is in the Worker, and the dashboard has no build step that could bundle it. What the
exhibits need is small: pages, JPEG pictures, three standard fonts, a link. The writer in
`ui-exhibits.js` has about 60 lines. The tests read its files with `pdf-lib`.

The standard fonts have the letters of western Europe only. A title in Russian or Arabic is drawn
by the browser and put in as a picture. The address needs none of that, because the exact one is
ASCII. The fonts are not embedded, so the file is not PDF/A.

## Size of the text

On letter with margins of half an inch, 16 px become 6.75 pt, on A4 6.54 pt. A page captured with
a window of more than about 1,330 px (1,290 px on A4) goes on paper turned on its side. At 1,920 px, the widest
window WRL allows, 16 px are then 6 pt.

## Two sizes, and a new file at a limit

| Size | Resolution | A file has at most |
|---|---|---|
| Sharp | 200 dpi, JPEG 0.85 | 20 captures, 50 MB |
| Small | 130 dpi, JPEG 0.6 | 20 captures, 5 MB |

Measured in Chromium on a laptop with 20 captures of full height, a fifth of them phone pages:
9.8 s and two files (47.2 and 10.5 MB) with Sharp, 8.9 s and five files (2.2 to 4.8 MB) with
Small.

A capture is not split between files. With several files the user saves each by a click, because
browsers block a page that saves several files by itself.

## The number is the item number

"Exhibit A-12" is item 12 of the case, in the report and in the CSV too. A count of its own
would change whenever a capture is left out.

## Pages are counted per capture

"Page 2 of 6" counts the pages of one exhibit, because exhibits are filed and quoted one by one.

## A screenshot that does not load

The PDF is made without it, and the form names the item. A PDF that leaves something out in
silence would be worse than none.

## Left out

- Searchable text on the pictures. That needs the position of each word at capture time.
- A choice of captures. The page of a capture makes an exhibit of that one.
