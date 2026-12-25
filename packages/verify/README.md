# @w-r-l/verify

Verify the cryptographic integrity of [WRL](https://github.com/benpeter/web-resource-ledger) WACZ capture bundles, file records and case reports: offline, zero-install.

```bash
npx @w-r-l/verify capture.wacz --origin https://api.webresourceledger.com
```

## What it checks

| Check | What it proves |
|-------|---------------|
| File integrity | Each file in the archive matches its SHA-256 hash, and no file was added |
| Bundle integrity | The archive manifest has not been modified |
| Digital signature | The bundle was signed by the operator's Ed25519 key |
| Time verification | Each RFC 3161 timestamp is for this file, and its time fits the time WRL signed |
| Timestamp chain | A trusted authority signed the timestamp, and nobody changed it since |
| Qualified chain | The same for a qualified timestamp (eIDAS), when the file has one |

Use version 0.10.0 or later. Earlier versions did not notice a time that was changed inside a timestamp, and called any timestamp with that label qualified.

Exit code `0` means that nothing was changed since WRL signed the file. Exit code `1` means one or more checks failed. Exit code `2` means a usage error (bad arguments, missing file, network failure).

### Timestamps

WRL's signature says who made a file. The date in it is WRL's statement, until an independent authority confirms it. For each timestamp in a file the tool checks that

- the hash in it is the one of this file
- the authority signed exactly this content: a changed time or hash fails
- the certificate it was signed with is the one it names, and is for timestamps only
- each certificate up to a trusted one was signed by the next, and all were valid at the time of the timestamp
- its time is not before the time WRL signed. One that is more than an hour later passes with a note that has both times

These certificates come with the tool:

| Timestamp | Trusted certificate |
|-----------|---------------------|
| Standard | DigiCert Trusted Root G4, and its time stamping CA of 2025 |
| Qualified | Sectigo Qualified Time Stamping CA R35, the service that the EU Trusted List of Spain names for qualified timestamps |

A timestamp is called qualified only when it was signed under that Sectigo certificate and says itself that it is a qualified one. The tool has the state of the list of 22 December 2026 and does not read it again. It does not check whether a certificate was revoked.

### Files without a timestamp

Some files have none, because the authority did not answer when WRL made them. They pass, but nobody except WRL confirms the date, so the first line is not `Verified`:

```
Unchanged since it was signed, date stated by WRL only  capture.wacz
```

WRL's signature does not record whether there was a timestamp, so a file from which somebody removed it looks the same. With `--require-timestamp` such a file fails and the exit code is `1`.

### A key that others may have

When WRL's list of keys says that a key must not be trusted from a certain time on (`compromisedSince`), the tool adds a check, Signing key. It passes only when a checked timestamp is from before that time. No key of WRL has this mark today. The tool sees it when it gets the key from the origin, and not with `--key` or `--key-file`.

## Usage

### Remote capture

```bash
npx @w-r-l/verify "https://api.webresourceledger.com/v1/captures/cap_abc123def456..."
```

The signing key is fetched from the server automatically. Individual captures are publicly accessible; no authentication or tokens are needed.

### Remote capture via server-side verify endpoint

The `/v1/verify/cap_<id>` endpoint returns a server-side verification result as JSON or HTML, without downloading the WACZ locally. Use it when you want a lightweight check or don't need local verification:

```bash
npx @w-r-l/verify https://api.webresourceledger.com/v1/verify/cap_abc123def456...
```

The distinction:
- `/v1/captures/cap_<id>`: CLI downloads the WACZ and verifies it locally (cryptographic proof)
- `/v1/verify/cap_<id>`: server returns its own verification result (JSON or HTML)

### Local file

```bash
# Fetch the key from the operator
npx @w-r-l/verify capture.wacz --origin https://api.webresourceledger.com

# Or provide the key directly
npx @w-r-l/verify capture.wacz --key <base64-encoded-public-key>

# Or read the key from a file
npx @w-r-l/verify capture.wacz --key-file signing-key.pub
```

Local files require an explicit key source. The WACZ embeds a public key, but using it would be insecure: an attacker who modifies the capture can also replace the embedded key.

### Self-consistency check

```bash
npx @w-r-l/verify capture.wacz --trust-embedded
```

Uses the key embedded in the WACZ. This proves the archive is internally consistent, but not that it came from a trusted operator.

### File record

A file record is WRL's signature and timestamp over the SHA-256 hashes of files that stay with the user, such as a chat export or a web page they saved. It is a ZIP with the two signature files and the user's own files under `original/`. Version 0.7.0 or later checks it:

```bash
npx @w-r-l/verify@latest wrl-record-rec_abc123.zip --origin https://api.webresourceledger.com
```

The first line is `Unchanged since` and the date, not `Verified`, because WRL never saw the files. After it comes the statement WRL signed. For a web page the account holder saved (`tool` is `webpage`), it says that WRL did not open the page and that the page could have been changed before it was saved. The page's address and the time it was seen are shown when the account holder gave them, marked as their statement.

When all checks pass, the files existed at the time of the timestamp and have not changed since. The record does not show who wrote the messages, which app the files come from, or whether an export was complete or edited before it was recorded. WRL did not receive the files.

A record can be passed on without the files, to show the time and the hashes only. `--without-files` accepts it: files that are missing are not checked, and the output says so. Files that are in the ZIP are checked as usual.

```bash
npx @w-r-l/verify@latest wrl-record-rec_abc123.zip --origin https://api.webresourceledger.com --without-files
```

To add the files later, put them under the names the record lists and leave them uncompressed: `zip -0 wrl-record-rec_abc123.zip original/file-1.zip`. The tool refuses a compressed ZIP that unpacks to more than 100 MB.

A file in the ZIP that the record does not list is not covered by the signature. The output counts such files.

With `--json` a file record has `record` in place of `capture`: `id`, `tool` (what the account holder said the files are), `toolStatedBy`, `pageUrl` and `seenAt` (for a saved web page, or null), `statement` (signed by WRL), `signedAt`, `files` (each with `path`, `hash`, `bytes` and `supplied`), `unlistedFiles`, `bundleHash`, `signature`, `embeddedPublicKey`, `timestamp` and `qualifiedTimestamp`.

### Case report

A case report is the ZIP that WRL makes for a case, a named group of captures: a PDF, a list of the captures with the hash of each bundle, and WRL's signature and timestamp over them. Version 0.8.0 or later checks it:

```bash
npx @w-r-l/verify@latest wrl-case-report.zip --origin https://api.webresourceledger.com
```

The bundles of the captures are separate files. To check them too, put them into a folder, such as the unpacked download of the case, and name the folder:

```bash
npx @w-r-l/verify@latest wrl-case-report.zip --origin https://api.webresourceledger.com --captures ./bundles
```

```
    1  pass     https://example.com/
    2  missing  https://example.com/jobs  cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6
    3  skip     https://example.com/news  WRL has no bundle of this capture

Verdict: This case report has not been modified since WRL signed it. Of its 2 bundles, 1 is missing.
```

The tool reads every `.wacz` file in the folder and its subfolders and finds the bundles by their hash, so their names don't matter. `FAIL` means that a bundle was changed, or that a file with the capture's ID in its name is another bundle. A failed or missing bundle makes the exit code `1`.

With `--json` a case report has `report` in place of `capture`: `name`, `counts` (`captured`, `notCaptured`, `withheld`, and `fileRecords` for files the case owner supplied), `captures` (each with `itemNo`, `captureId`, `url` and `bundleHash`, and after `--captures` also `status` and `detail`, which says so when a bundle has no timestamp), `signedAt`, `unlistedFiles`, `bundleHash`, `signature`, `embeddedPublicKey` and `timestamp`.

### Legal report

```bash
npx @w-r-l/verify capture.wacz --origin https://api.webresourceledger.com --legal
```

Produces a structured plain-text report designed for use in legal proceedings or formal documentation. No ANSI color codes are written, so the output is safe to redirect to a file or attach as a document.

The report is organized into seven sections: a plain-language summary, a description of the subject (the captured page, when it was captured and signed, its bundle hash, and what the capture service recorded about a partial render, a cut-off screenshot or an error answer from the site), per-check explanations in non-technical terms, a chain of custody narrative, applicable legal standards (FRE 901(b)(9) and eIDAS Art. 41), a methodology description, and full technical details with untruncated cryptographic values. The format version is WRL-LEGAL-1.0, which appears in the report header.

Standard and qualified timestamps are reported separately when both are present. A standard RFC 3161 timestamp (DigiCert) is included whenever the timestamp authority answered at capture time; the report says so when a capture has none. A qualified timestamp is there only when the account asked for one. The report names the presumption of eIDAS Article 41(2) only when that timestamp passed its checks.

```bash
# Machine-readable version of the same report
npx @w-r-l/verify capture.wacz --origin https://api.webresourceledger.com --legal --json
```

`--legal --json` produces a JSON object with the same seven sections as structured fields. All cryptographic values are untruncated in both output modes.

For a full explanation of the legal context and frameworks the report references, see the [Legal Evidence guide](https://webresourceledger.com/legal-evidence/).

### JSON output

```bash
npx @w-r-l/verify capture.wacz --origin https://api.webresourceledger.com --json
```

Outputs a single JSON object to stdout. All human messages go to stderr in JSON mode.

```json
{
  "verified": true,
  "timeConfirmed": true,
  "warnings": [],
  "checks": [
    { "name": "artifactHashes", "label": "File integrity", "status": "pass", "detail": null },
    { "name": "bundleHash", "label": "Bundle integrity", "status": "pass", "detail": null },
    { "name": "signature", "label": "Digital signature", "status": "pass", "detail": null },
    { "name": "timestamp", "label": "Timestamp imprint", "status": "pass", "detail": null },
    { "name": "timestampChain", "label": "Timestamp chain", "status": "pass", "detail": null }
  ],
  "capture": {
    "bundleHash": "sha256:...",
    "signature": "...",
    "embeddedPublicKey": "...",
    "signedAt": "2026-03-16T14:22:07Z",
    "url": "https://example.com/terms",
    "finalUrl": null,
    "unlistedFiles": 0,
    "capturedAt": "2026-03-16T14:22:05Z",
    "quality": { "renderQuality": "full", "waitUntilReached": "load", "timedOut": false, "httpStatus": 200 },
    "browserLocation": { "colo": "LAX", "country": "US" },
    "timestamp": {
      "genTime": "2026-03-16T14:22:08.000Z",
      "tsa": "http://timestamp.digicert.com",
      "authority": "DigiCert SHA256 RSA4096 Timestamp Responder 2025 1",
      "checked": true
    }
  },
  "keyResolution": {
    "keyId": "a1b2c3d4",
    "source": "origin",
    "origin": "https://api.webresourceledger.com",
    "endpoint": "https://api.webresourceledger.com/.well-known/signing-keys",
    "compromisedSince": null
  },
  "source": "capture.wacz",
  "verifiedAt": "2026-03-17T00:30:00.000Z"
}
```

`verified` is `true` when no check failed. `timeConfirmed` is `true` when at least one timestamp passed all its checks; when it is `false`, the date is WRL's statement alone. `warnings` has an entry with `code` `late_timestamp` and a `detail` for each timestamp made more than an hour after the time WRL signed.

`capture.timestamp` has the time (`genTime`) and the address WRL asked (`tsa`), which nobody signed. `authority` is the name in the certificate that signed it, and `checked` says that the signature and the certificates were checked. `capture.qualifiedTimestamp` has the same fields and `qualified`. Neither is there when a check of that timestamp failed. The checks `timestamp` and `qualifiedTimestamp` compare hash and time with the file, and `timestampChain` and `qualifiedTimestampChain` say who signed.

`capture.quality` is the capture service's record of how the page loaded, read from `datapackage.json` and so covered by the signature: whether the render was `full` or `partial` and why (`timedOut`, `subresourceLimitReached`, `sizeLimitReached`), whether the screenshot shows the whole page (`screenshotClipped`, `pageHeight`, `screenshotHeight`), whether another screenshot stands in for the last one of the whole page (`screenshotFallback`: `window` or `earlier`), where the screenshot is blank although the page has text there (`screenshotBlank`: `from` and `to` of each stretch, in CSS pixels from the top), the HTTP status the site answered with (`httpStatus`), and how many requests the capture service held back while it took the screenshots (`requestsHeldBack`). It is `null` for archives that record none; older captures have only some of the fields. The standard output and the legal report turn it into a note when the capture is partial, the screenshot is cut off or has a blank part, requests were held back, or the status is 400 or higher, for example `Note      The site answered with HTTP 403; the capture shows that answer, which can be an error page or a block page`.

`capture.finalUrl` is the address of the page the capture shows, when a redirect or the page's own script led away from `capture.url`. It is covered by the signature, and `null` when the page was at the captured address. WRL captures have it since 24 December 2026.

`capture.unlistedFiles` is the number of files in the archive that its signed manifest does not list. WRL writes none, so with such a file the archive fails the `artifactHashes` check, whose `detail` names it.

`capture.browserLocation` is where the capture service's browser went out to the web: the Cloudflare data center (`colo`, its three-letter airport code) and the country (`country`), from `captureSettings` in `datapackage.json`, so also covered by the signature. A site can show visitors in one place something it doesn't show elsewhere, a cookie banner for example. The standard output shows it as `From      LAX, US (Cloudflare data center)` and the legal report as `Captured from:`. It is `null` for archives that record none; WRL captures have it since 25 November 2026.

On errors, `verified` is `null` (not `false`) and an `error` field is present:

```json
{ "error": "Cannot read file capture.wacz: ...", "verified": null, "checks": [], "source": "capture.wacz" }
```

### Additional trusted roots

```bash
npx @w-r-l/verify capture.wacz --origin https://api.webresourceledger.com --trust-root /path/to/extra-root.pem
```

Use `--trust-root` to add PEM certificates of other timestamp authorities. Each has to be one that may issue certificates (a CA). It makes no timestamp a qualified one. Can be specified multiple times.

### From code

```js
import { verifyWacz } from '@w-r-l/verify/lib/verify.js';
import { loadTrustedRoots } from '@w-r-l/verify/lib/cms-verify.js';

const result = await verifyWacz(bytes, publicKeyBytes, { trustedRoots: loadTrustedRoots(), requireTimestamp: true });
```

The option `compromisedSince` takes the value from the list of keys. The result has the fields of the JSON output. Without `trustedRoots` nobody checks who signed a timestamp: the chain checks are `skip`, `checked` and `timeConfirmed` are `false`.

## Options

```
--origin <url>       WRL instance URL for key resolution
--key <base64>       Ed25519 public key (base64)
--key-file <path>    Read public key from file
--trust-embedded     Use the embedded key (insecure)
--trust-root <path>  Additional trusted root certificate (PEM)
--without-files      Accept a file record without its files, which are then not checked
--require-timestamp  Fail a file whose time no timestamp authority confirms
--captures <folder>  Also check the bundles a case report lists
--legal              Produce a structured plain-text legal report (WRL-LEGAL-1.0)
--json               Output machine-readable JSON to stdout
--no-color           Disable colored output
-h, --help           Show this help message
--version            Show version number
```

`--origin`, `--key`, `--key-file`, and `--trust-embedded` are mutually exclusive.

`--legal` can be combined with `--json` for a machine-readable version of the same report. `--legal` implies `--no-color`; ANSI codes are never written in legal mode.

## Requirements

Node.js 20 or later.

## Releasing

Releases are published to npm automatically when a `verify/v*` tag is pushed.

**Steps:**

1. Generate the changelog (review and edit before proceeding):
   ```bash
   ./scripts/changelog-verify.sh patch   # or minor, major
   ```

2. Bump version, commit, and create tag:
   ```bash
   cd packages/verify && npm version patch -m "chore(verify): release %s"
   ```

3. Push the commit and tag:
   ```bash
   git push origin main --follow-tags
   ```

The CI workflow (`.github/workflows/publish-verify.yml`, on a `verify/v*` tag) runs the tests and publishes to npm with provenance attestation. It needs no npm token: npm trusts this repository's workflow as a trusted publisher (OpenID Connect), set up in the package's settings on npmjs.com.
If the version already exists on npm, the publish step exits cleanly.

## License

[Apache 2.0](LICENSE). The verifier is under a permissive license so that anyone (a court, an opposing expert, another archive) can run, copy and build it into their own tools. The rest of WRL is under [PolyForm Shield 1.0.0](../../LICENSE).
