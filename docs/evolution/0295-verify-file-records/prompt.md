# Prompt

First of four pull requests for file records: WRL signs and timestamps the
SHA-256 hashes of files the user already has, such as a chat export
(2026-12-24). The files stay with the user. This PR teaches the verifier to
check such a record, before anything can create one.

`@w-r-l/verify` 0.7.0:

- **Size.** The 100 MB limit protects against ZIP bombs. A ZIP without
  compression can't be one, so a stored ZIP over 100 MB passes and a small
  compressed ZIP that unpacks to over 100 MB is still refused.
- **Words.** For a ZIP with `wrlRecord` in `datapackage.json` the output says
  what a record shows: "All <n> checks passed. These files have not changed
  since WRL signed their hashes on <date>. WRL did not receive the files and did
  not check where they come from." The `--legal` report the same, with the app
  name and "stated by the account holder".
- **Records without files.** `--without-files` skips the file check with "Files
  not supplied: 1". Without the option a missing file is a failure.

All outputs for captures stay as they are. The coordinator publishes to npm
after the merge.
