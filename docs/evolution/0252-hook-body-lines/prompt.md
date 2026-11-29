# Prompt

Sites PR 33 (2026-11-29): docs review M11, code note 6. A plain-text hook
body counted as a list of addresses when every line started with `/` or a
scheme-like word and a colon. A deploy notification such as `status: done`
or `ref: main` was read as an address, rejected, and no check ran, although
the docs promise that a body without URLs asks for a check.
