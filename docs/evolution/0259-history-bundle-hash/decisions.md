# Decisions

- `listPageCaptures` reads `json_extract(wacz, '$.bundleHash')`; each capture
  of `GET /v1/sites/{host}/history` has `bundleHash` (null without a
  bundle), required in `PageHistoryCapture` like `httpStatus`.
- The CSV columns are now `captured_at, capture_id, url, version, source,
  text_hash, bundle_hash, verify_url`: the URL makes a file that leaves the
  dashboard self-describing.
- Failed attempts stay out of the CSV, which lists versions.
