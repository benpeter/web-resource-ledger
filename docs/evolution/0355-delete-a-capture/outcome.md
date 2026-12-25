# Outcome

An owner deletes a single capture, in the dashboard or with `DELETE /v1/captures/{captureId}`.

- **Delete** on the page of a capture asks first: what goes, how many cases lose the capture, what
  a link to it shows then, and that it can't be undone.
- The files, the page's text and its search entry, the passages in reported changes, the place in
  cases and in the crawl, and the cached verification page go. The ID, the times and the hashes
  stay in `deleted_captures` (migration 0045).
- Each address of the capture answers HTTP 410 with what stays. The verification page says
  "deleted by its owner", without the address of the page.
- A crawl gets a new signed list that names the deleted capture under `deleted`.
- A running capture, a capture of a crawl that runs, and one that a security check closed answer
  409 with the reason.

Red tests: 08066a80, 33 failed. They pass with the code of this phase.

## Surprises

- The signed list of a crawl is public and has every address in it. Without a new list, the
  address of a deleted page would have stayed there for everybody to read, and in the crawl's
  start addresses.
- The operator's delete and the retention jobs left the passages of the page in reported changes.
  They use the same function, so they no longer do.
- The page called the manifest hash "Bundle hash", while the verification page and the docs say
  "Manifest hash". It has one name now.

## Not done

- No MCP tool: an agent shouldn't delete evidence.
- Copies outside WRL (a downloaded file, a case report, a message that a webhook delivered) can't
  be called back. The retention page says so.

## Backlog changes

`docs/backlog.md` is frozen; no change there. Nothing new for the private backlog.
