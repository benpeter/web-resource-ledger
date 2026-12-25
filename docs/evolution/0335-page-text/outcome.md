# Outcome

Each new capture of a page has a text artifact, and the words are in its signed bundle.

- `src/capture.js`, `src/wacz.js`: store and sign the text.
- `src/index.js`: `artifacts/text`, with the rules of the other artifacts.
- `src/mcp.js`: `get_capture_text`.
- `src/webhook-dispatch.js`, `src/ui/ui-detail.js`: the address among the others.

## Checked

- `npx @w-r-l/verify@latest` accepts a bundle with text: 3 of 3 checks that apply pass.
- ReplayWeb.page 2.6.0 opens the bundle, finds a word that is only in the text and marks it. A
  word that isn't there gives no page.

## Surprises

- ReplayWeb.page shows one invalid entry for WRL bundles, also for those made before this change.
  It is the signature: ReplayWeb.page expects a signature over the hash of `datapackage.json` as
  written, and WRL signs the hash of its canonical form.

## Backlog changes

`docs/backlog.md` is frozen; no change there. Worth an item: make ReplayWeb.page accept the
signature.
