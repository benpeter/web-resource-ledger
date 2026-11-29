# Decisions

- Cause on the server: `diffHtml` relies on diff-match-patch's
  `diffTimeout: 5`, which never fires on Workers because the clock does not
  advance during computation. Measured on the staging pair (1.5 MB, 566 lines
  each) in Node: 5 s with the timeout and a poor result, over 150 s without
  it, 3 ms line by line.
- `diffHtml` compares whole lines (`diffLinesToChars`) when both inputs
  together exceed `HTML_LINE_MODE_BYTES` (200 KB), with no timeout. Smaller
  pages keep the character diff. Hunk lines are cut at 2,000 characters with
  an ellipsis: the pair's answer went from 2.9 MB to 87 KB.
- Dashboard: Compare asks for `summary,text,screenshot,headers` first and
  renders the heading, history link, banner and sections from it, then asks
  for `html` with a 60 second limit (`apiFetch` takes `timeoutMs`). The
  banner leaves HTML out until it has loaded. A failure only rewrites the
  HTML section.
- A timeout of the first request says "This comparison took longer than 10
  seconds. Try again in a moment." instead of blaming the network.
