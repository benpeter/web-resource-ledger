# Prompt

Sites PR 37 (2026-11-29): staging check of #552. webresourceledger.com has 8
pages and 7 in its sitemap, but the check recorded `notInSitemapCount: 0`:
the 8th page, `/pricing`, has only failed captures, and the comparison used
`listLatestCaptureTimes`, which leaves failed captures out.
