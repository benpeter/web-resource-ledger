# Prompt

> PR 2: `feat/case-exhibits` (0323): PDF exhibits
>
> - A PDF per case and per single capture. Each screenshot is cut into US letter or A4 pages (the
>   user picks, the default follows the region of the browser's language) with a small overlap.
> - A footer on each page: address, capture time in UTC, capture ID, "page x of y", and an
>   exhibit label the user types with a number per capture.
> - A first page per capture says what the picture shows and what it doesn't (the labels of
>   phase 0322), the final address, the place, the hashes and the verification link.
> - Normal text is at least 6.5 pt high on portrait letter.
> - Think about size and time first: up to 500 captures, 128 MB in a Worker, a screenshot of up
>   to 24 MB. Pick what is reliable for 20 captures on a normal laptop, set an honest limit per
>   PDF and split larger cases. Offer a smaller size if that is simple.
> - The PDF says in one sentence that it is a copy for reading and the signed file is the
>   evidence.
> - Captures of files say so on the first page and are not converted.

A paralegal had to file web pages with a US court. She could not print a screenshot of 1280 by
8,000 px, and cut one by hand to show what she needed. German police portals take 7 files of
5 MB.
