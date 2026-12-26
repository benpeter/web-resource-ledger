# Changelog

## v0.10.1 (2026-12-26)

- The `--legal` report says about Federal Rule of Evidence 901(b)(9) that it describes how the capture, the file record or the case report was checked, and not how it was made. It said that it is structured to support authentication under that rule, which asks how the exhibit was made

## v0.10.0 (2026-12-25)

**Check important files again with 0.10.0.** Versions 0.1.0 to 0.9.0 did not notice when somebody changed the time or the hash inside a timestamp. WRL's own timestamps are genuine, and no file has to be made again: a file that WRL made and nobody changed still passes. All versions noticed a change to the captured content, the manifest or WRL's signature.

- A changed time or hash inside a timestamp fails. The tool checked the signature of the authority, but not that it belongs to the content of the timestamp
- A timestamp from a certificate that only names DigiCert as its issuer fails. The tool compared names, and now checks the signature on each certificate, that each issuer is an authority, and that all were valid at the time of the timestamp
- A qualified timestamp gets the same checks, against the certificate of the Sectigo service on the EU Trusted List. Versions since 0.2.1 only compared its hash, so any timestamp with that label was called qualified, and since 0.3.0 the `--legal` report named the legal presumption of eIDAS Article 41(2) for it. Now a timestamp with a wrong label fails, and the report names the presumption only for one that passed. The new check is `qualifiedTimestampChain`
- A timestamp from before the time WRL signed fails. One that is more than an hour later gets a note with both times, and `warnings` in `--json`
- A file without a timestamp starts with `Unchanged since it was signed, date stated by WRL only`, and the verdict and the `--legal` report say so too. The exit code is still 0. `--require-timestamp` makes it 1
- The output shows the time of each timestamp, and the name of the authority from its certificate. A time that failed the checks is not shown. In `--json`, `timestamp` and `qualifiedTimestamp` have `authority` and `checked`, and there is `timeConfirmed`
- When WRL's list of keys says that others may have a key (`compromisedSince`), a file signed with it passes only with a timestamp from before that time. The new check is `signingKey`. No key has this mark today
- Unknown digest algorithms and SHA-1 fail. An unknown one was treated as SHA-256
- A file record that passes starts with `Unchanged since` and the date in place of `Verified`: WRL never saw the files, so all it can say is that they have not changed. Without all of its files (`--without-files`) it starts with `Signed on` and says what was not checked. Scripts should read `verified` in `--json` or the exit code, which are the same as before
- The statement WRL signed comes right after the first line, and at the top of the `--legal` report. It is only shown when the signature is valid
- File records of a web page the account holder saved (`tool` is `webpage`): the output names the page and when it was seen, as the statement of the account holder. `record.pageUrl` and `record.seenAt` in `--json` and `--legal --json`
- A case report can list files the owner of the case supplied. The line `Captures` counts them as "supplied by the case owner and not seen by WRL", and `report.counts` has `fileRecords`, null in reports made before
- Say where the screenshot is blank although the page has text there, in the output and in the `--legal` report. `capture.quality.screenshotBlank` has the stretches in `--json` and `--legal --json`. Such a capture is partial, and without this the note said that the page had not finished loading. WRL records it since 26 December 2026

## v0.9.0 (2026-12-24)

- Say when another screenshot stands in for the last one of the whole page: only the part in the window, or the one from before the cookie banner was answered, when the page stopped answering afterwards. A note in the output and in the `--legal` report, and `capture.quality.screenshotFallback` (`window` or `earlier`) in `--json` and `--legal --json`. WRL records it since 25 December 2026

## v0.8.0 (2026-12-24)

- Check case reports: the ZIP that WRL makes for a case, a named group of captures. The output names the case and says how many captures it lists. `--legal` has its own text for a case report. `--json` and `--legal --json` have `report` in place of `capture`
- `--captures <folder>` also checks the bundles a case report lists. The tool looks for them among the `.wacz` files in the folder and its subfolders, by their hash and not by their name, and prints one line for each capture: `pass`, `FAIL`, `missing`, or `skip` when WRL has no bundle of it. A failed or missing bundle makes the exit code 1
- A file that WRL did not sign now fails the check in a capture and in a case report, and the output names it. 0.7.0 only counted such files. WRL has never written a bundle with one. In a file record they are still only counted, because people add files to a record
- With `--origin`, the tool finds a key that is in use but not in the operator's list of keys yet. It compared the wrong ID before, so it stopped with "Key not found"
- The key ID shown with `--key`, `--key-file` and `--trust-embedded` is now the ID WRL uses for the key

## v0.7.0 (2026-12-24)

- Check file records: ZIPs with WRL's signature and timestamp over the SHA-256 hashes of files that stayed with the user, such as a chat export. The output names the app the account holder selected, lists the files, and says what a record shows and what it does not. `--legal` has its own text for file records. `--json` and `--legal --json` have `record` in place of `capture`
- `--without-files` accepts a file record without its files: the file check is skipped and the output says that the files were not checked. Without the option a missing file fails
- The 100 MB limit on unpacked files, which protects against ZIP bombs, no longer refuses a large ZIP whose files are stored without compression
- The signing time in the output comes from the signed manifest. Until now it came from a field that the signature does not cover, so someone could change the date in an archive and the checks still passed. The time from the timestamp authority (`timestamp.genTime` in `--json`) was always checked
- Say where a redirect ended: `Final` in the output, `Final address` in the `--legal` report and `capture.finalUrl` in `--json` and `--legal --json`. WRL records it since 24 December 2026
- A ZIP with two entries of the same name fails, because programs disagree on which one they open
- Files in a WACZ archive that its signed manifest does not list are counted in the output, and as `capture.unlistedFiles` in `--json` and `--legal --json`
- Needs less memory for large files: the signing key is looked up without unpacking the whole ZIP

## v0.6.0 (2026-11-26)

- Say when the capture service held back requests the page started while it took the screenshots (mostly ads, so an ad slot that would only have filled then is empty in the screenshot): a note in the standard output and the `--legal` report, and `capture.quality.requestsHeldBack` in `--json` and `--legal --json`. WRL records it since 25 November 2026
- Name the size limit as the reason when a partial capture stopped loading because the page loaded more data than the capture service allows (`capture.quality.sizeLimitReached`, WRL records it since 26 November 2026)

## v0.5.0 (2026-11-25)

- Say where the capture service's browser loaded the page from: `From` in the standard output, `Captured from` in the subject section of the `--legal` report, and `capture.browserLocation` (`colo`, `country`) in `--json` and `--legal --json`. The values come from `captureSettings.browserLocation` in `datapackage.json`, which the signature covers; only a three-letter data center code and a two-letter country code are shown

## v0.4.0 (2026-11-25)

- License: Apache 2.0, as the LICENSE file in every published version says. The README and the v0.3.0 entry below named PolyForm Shield 1.0.0; that no longer applies to this package. The rest of WRL stays under PolyForm Shield
- Name the captured page: the standard output shows it, the `--legal` report lists it in the summary and the subject section with the time it was captured, and `--json` and `--legal --json` carry `capture.url` and `capture.capturedAt`. The values come from `datapackage.json`, which the signature covers
- Report what the capture service recorded about the capture: a note in the standard output and in the `--legal` report when the render was partial, when the screenshot shows only the top of the page, or when the site answered with an error status (the capture then shows an error page or a block page), and `capture.quality` in `--json` and `--legal --json`. The values come from `captureQuality` in `datapackage.json`, which the signature covers
- The README describes what the `--legal` report contains
- Require fflate 0.8.3 or later: in 0.8.0 to 0.8.2, unzipping a malformed ZIP64 archive could loop forever ([GHSA-px8p-9vwx-vf98](https://github.com/advisories/GHSA-px8p-9vwx-vf98)), so a crafted WACZ could hang the verifier

## v0.3.0 (2026-03-26)

- Add `--legal` flag for detailed verification reports
- Legal reports include plain-language explanations of each cryptographic check, trust model disclosure, and examiner attestation sections
- Supports both human-readable (`--legal`) and machine-readable (`--legal --json`) legal output formats
- License changed from Apache 2.0 to PolyForm Shield 1.0.0
- Merge timestamp checks into single Time verification row in standard output

## v0.2.1 (2026-03-20)

- Add `qualifiedTimestamp` check to verify CLI
- Replace workers.dev URLs with api.webresourceledger.com

## v0.1.0 (2026-03-17)

Initial release -- zero-install CLI tool for full cryptographic verification of WRL WACZ bundles.

- Ed25519 signature verification
- SHA-256 content hash validation
- RFC 3161 timestamp verification with DigiCert TSA chain
- CMS certificate chain validation
- Human-readable and JSON output formats
