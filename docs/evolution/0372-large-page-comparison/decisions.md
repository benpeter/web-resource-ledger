# Decisions

- **The text doesn't depend on the size of the HTML.** The limit of 2 MB was for the HTML, and the
  text was worked out from it, so it fell under the same limit. Since phase 0335 a capture has its
  text as a file. The comparison reads that, or works the text out for older captures, one after
  the other. For 15 million characters of HTML that took 50 ms here.
- **One comparison for the API and MCP** (`src/compare.js`). Both had their own copy of about 80
  lines, with their own limit and their own words.
- **`compared: false`, as the headers have had since phase 0342.** The other choice was `changed:
  null`, which would break programs that expect true or false. `changed` stays, and is true when
  WRL knows that the two are not the same: the bytes differ, or only one has the part.
- **HTML over 2 MB is still not compared**, but WRL looks at the checksum of both files, so two
  equal ones are "unchanged".
- **Files too.** Two different PDFs said "Page text: unchanged", "HTML unchanged" and "Screenshot
  unchanged". They have none of the three. For two files WRL compares the bytes.
- **Headers that one capture lacks are not compared.** They were "unchanged" too.
- **The reasons are one function** that MCP calls and the dashboard takes in as source, as with
  the citation (0370).
- **No limit on time in this phase.** The limit of 5 seconds in the text comparison can't stop
  anything on Workers, where the clock stands still while a request computes. Phase 0360, in
  another branch, replaces it with a limit on the work. A text of 50,000 characters, as on the
  pages of the finding, with every word different takes 0.5 s without that and 0.1 s with it.

## Not done

- The HTML limit isn't higher. Both pages are in memory at once, and the text answers the question.
