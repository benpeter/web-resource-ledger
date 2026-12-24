# Decisions

- **25 MB, and the copies had to go first.** With the old code a file of 24 MB needed
  115 MB of the Worker's 128 MB, and two at once up to 236 MB. Raising the number alone would
  have made captures fail that nobody could explain.
- **A bundle is a list of byte arrays.** `buildWarc()` and `buildWacz()` made a new array
  at each step: the WARC record, the WARC, the ZIP. Now the file's own array is in the
  list, between the small pieces of WARC and ZIP that WRL writes around it. The hashes
  are computed over the list, and the list goes to R2 as a stream. Pages gain the same:
  their HTML and screenshots are no longer copied three times.
- **An own writer for the ZIP, `src/stored-zip.js`.** fflate's `zipSync` returns one new
  array. Its streaming `Zip` keeps the parts, but writes the sizes behind each file,
  and some programs don't read that for files without compression. The new module
  has about 70 lines and writes what `zipSync` wrote: no compression, sizes and CRC-32 in
  front. fflate stays, WRL reads bundles with it.
- **Hashes with `createHash` from `node:crypto`**, because `crypto.subtle.digest` takes
  only one array.
- **One buffer for a fetched file**, of the size the site announces. Without one it grows
  by doubling.
- **From the browser in slices of 3 MB.** The browser's answers are JSON, so a file
  arrives as base64 text. The old code took the whole file as one text and unpacked it
  character by character.
- **Not streamed from the site to R2.** That would need no memory for the file at all,
  but R2 wants the size first and the signature needs the hash first, so each file would
  be read back from R2 twice. 25 MB covers two of the three files the audit saw fail.
- **The check of a bundle stays as it is.** It holds the bundle and its unzipped files,
  66 MB for a file of 24 MB, less than for the heaviest pages today.

## Measured

`wrangler dev` with the real capture code, a file of random bytes served on the same
machine, and the memory of the Worker read through the inspector every millisecond.
"In use" is with garbage collected all the time, so it shows what the code holds.
Without that the peaks are higher, but the runtime can free the difference.

| In use at the peak | Old code | New code |
|---|---|---|
| nothing to do | 16 MB | 16 MB |
| 9 MB, fetched | 64 MB | 29 MB |
| 9 MB PDF through the browser | 84 MB | 51 MB |
| 24 MB, fetched | 115 MB | 45 MB |
| 24 MB, two at once | up to 236 MB | 68 MB |
| 24 MB, four at once | | 116 MB |
| 24 MB PDF through the browser | no result in 60 seconds | 66 MB |
| 25 MB, fetched | | 45 MB |
| 25 MB, four at once | | 120 MB |

Each file adds its own size and nothing else. The Worker in production has more code
loaded than this test, so three files of 25 MB at the same moment in one isolate fit, and
the fourth may not. A capture that fails for memory is tried again by the queue.

Without forced collection the old code peaked at 479 MB for the 9 MB PDF through the
browser, because of the character by character unpacking. In production the heap has a
limit, so the runtime would have collected earlier or stopped.
