# Decisions

- **Five screenshots, 40,000 px.** Of 107 pages, 64 end within 8,000 px, 90 within 16,000,
  97 within 24,000, 99 within 32,000 and 103 within 40,000. Reaching 64,000 px would take
  three more screenshots and show three more pages whole.
- **One pixel per CSS pixel below the first.** At twice that resolution a further screenshot
  had 2 to 22 MB. At one it has 1.5 MB in the middle of 43 pages and 7.5 MB at most, and text is
  readable. The first screenshot stays as it was.
- **Two more limits: 64 MB for all screenshots, and 30 seconds.** A Worker has 128 MB. When
  WRL verifies a bundle it reads the whole file, so the file must fit in once. WRL takes no
  further screenshot when it is over one of the limits; the ones it has count.
- **Verifying a bundle no longer copies it.** `unzipSync` made a copy of every file in it, so
  a bundle of 64 MB took 128. `unzipInPlace` returns views of the file instead. It leaves the
  check of the archive to fflate, and an archive with compression goes to fflate as before.
  The download of an artifact is passed on from storage without reading it into memory.
- **One screenshot in memory at a time.** Each one is written to storage before the next is
  taken. The bundle has it as a part that is read from storage each time its bytes are
  needed: for the hashes, the checksum of the ZIP and the upload.
- **They come last.** WRL scrolls down for them, moves what is fixed to the window out of the
  picture and puts what sticks to it back to its own place. The HTML has been read by then, so it
  has none of that. A menu bar would otherwise cover the page in each screenshot.
- **They end where the page ended at the first screenshot.** A timeline gets longer with each
  screen a visitor scrolls. When a page loads something above instead, as a Telegram channel
  does, WRL follows the element at the start of the screenshot.
- **String keys in the record.** `artifacts.screenshot2` to `screenshot5` hold the storage
  keys. Retention and deletion remove every string value of `artifacts`, so they needed no
  change. In the API it is a list, `artifacts.moreScreenshots`, with the address and the part of the
  page of each.
- **WARC records, no new file in the bundle.** Each further screenshot is a record
  `urn:wrl:screenshot:2:<url>` and so on in `data.warc`, which is hashed and signed. The
  published verifier checks that file as a whole.
- **Not a failed capture.** When a further screenshot fails, the ones before it count, the log
  has `render.default.more_screenshots_fail`, and `screenshotClipped` is true.
- **The PDF exhibits have all of them.** An exhibit was made from the first screenshot and
  got its warning "Top of the page only" from `screenshotClipped`. That is false now for most
  long pages, so an exhibit with only the top would have said nothing. The browser puts the
  screenshots one below the other, with only one decoded at a time, and the first page of the
  exhibit has the hash of each.
- **A comparison of two captures compares the first screenshot only.** The text comparison
  covers the whole page already.
