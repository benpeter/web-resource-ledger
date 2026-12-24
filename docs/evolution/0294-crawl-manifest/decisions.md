# Decisions

**The signed list is a ZIP, not a JSON file.** The spec has a JSON document with the
signature in it, and a script in the docs to check it. A ZIP with `datapackage.json`
and `datapackage-digest.json` is what captures, file records and case reports are, so
`npx @w-r-l/verify` checks it today, without a new version, and so does the
verification page with the code it has. The list itself is `crawl.json` in that ZIP.
