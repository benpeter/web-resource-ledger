# Decisions

- `parseHookBody` in `src/site-check.js` reads a plain-text body as
  addresses only when every line starts with `/`, `http://` or `https://`
  (any case). Any other text names no pages and asks for a check.
- A body that mixes addresses and other lines asks for a check too: WRL does
  not guess which lines were meant as pages.
- An `ftp://` line no longer gets a per-line rejection; the body asks for a
  check like any other text.
- JSON bodies are unchanged, so `{"urls": []}` still starts nothing.
- Docs: `capture-on-publish.md` and the `text/plain` description of
  `checkSite` in `openapi.yaml` state the rule.
