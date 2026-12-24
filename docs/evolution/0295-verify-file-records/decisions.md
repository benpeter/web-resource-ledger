# Decisions

- **`record` in place of `capture`.** `verifyWacz` returns `result.record` for a
  ZIP whose signed manifest has `wrlRecord` with kind `file-hashes`, and the
  JSON outputs use the same name. Captures have no new field, so their output is
  the same byte for byte. Any other kind falls through to the web archive path:
  a new kind needs a new verifier anyway.
- **The signing time of a record comes from `datapackage.json`.** The verifier
  shows `signedData.created` for captures, which the signature doesn't cover.
  In a record the time is what the user came for, so it is read from `created`
  in the signed manifest. The timestamp's own time is printed next to it.
  Captures are unchanged; the same gap there is noted under Backlog.
- **`--without-files` allows missing files, it doesn't turn the check off.** A
  file that is in the ZIP is always hashed, and a wrong one fails. So someone
  can pass on two of three files, and the verdict says "2 of 3 files have not
  changed". The option does nothing for a web archive.
- **Files the record doesn't list are counted.** Someone could add a second
  export to a record's ZIP and point at "All checks passed". The output lists
  the files it checked and says how many others are in the ZIP. It doesn't fail:
  `zip` adds folder entries, and Finder adds its own files.
- **Text from the manifest is stripped of control characters**, since a record
  can come from anyone and its text goes to a terminal before the reader sees
  the verdict.
- **The size rule is the spec's**: refuse over 100 MB unpacked only when that is
  more than the ZIP itself. Entries that point at the same stored bytes still
  add up to more than the ZIP and are refused.
- **The report format is still WRL-LEGAL-1.0.** A file record has the same seven
  sections with its own text. Its missing files read "NOT CHECKED"; "not
  applicable" would hide them.
- **The key is looked up without unpacking the ZIP.** The CLI unpacked it once
  for the key and once for the check. Reading only `datapackage-digest.json`
  the first time brought a 490 MB record from 1.6 GB to 1.1 GB of memory.
