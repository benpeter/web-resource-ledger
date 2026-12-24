# Decisions

- **The time comes from `datapackage.json`.** Its `created` has had the same
  value since the first signed bundle (2026-03-14), and the bundle hash covers
  it. `signedData.created` is only the fallback for an archive without it.
- **No new check for a mismatch.** The unsigned copy means nothing, so the tool
  ignores it instead of explaining it.
- **Duplicate names fail all three checks.** WRL never writes them. Choosing one
  of the two would say "pass" about a file the reader may never see.
- **Unlisted files are a note, not a failure.** They don't change what is signed,
  and people add files to archives for good reasons.
- **`src/verify.js` in the Worker is unchanged.** It checks bundles in WRL's own
  storage, which nobody else can write to.
