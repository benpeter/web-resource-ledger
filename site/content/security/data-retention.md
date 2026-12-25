---
layout: layouts/doc.njk
title: Data Retention and Deletion
description: WRL data retention periods — how long capture data, ephemeral data, and account data are retained, and how to request deletion under GDPR.
---

# Data Retention and Deletion

> **Summary:** WRL retains capture data indefinitely while your account is active; that is the product's purpose. Ephemeral data (sessions, rate limit counters) expires automatically within minutes to days. When you close your account, a 30-day grace period lets you export your data before everything is permanently deleted. You start it yourself in Settings, and can take it back until then. See the [Privacy Policy](https://webresourceledger.com/privacy) for the full data retention table and your GDPR rights.

---

## What data WRL stores and for how long

| Data category | Where it lives | Retention |
|---|---|---|
| Tenant account record | D1 database | Until deletion request, plus 30-day grace period |
| Capture metadata (URLs, timestamps, status) | D1 database | Until you delete the capture, or 30 days after account deletion |
| Capture artifacts (screenshot, HTML, headers, WACZ) | R2 object storage (wrl-captures) | Same as capture metadata |
| What stays of a capture you deleted (ID, times, two hashes) | D1 database | Until 30 days after account deletion |
| File records (hashes, sizes, app name, page address and time if entered, note, signature) | D1 database | Until you delete them, or 30 days after account deletion |
| API key hashes | D1 database | Until individually revoked or account deletion |
| Usage counters | D1 database | Current billing period plus 12 prior periods |
| Sessions | D1 database | 7 days; the row is deleted within an hour after it expires |
| GitHub identity (user ID, username) | D1 database | Until account deletion |
| Email sign-in identity (address, sign-up and last sign-in time) | D1 database | Until account deletion |
| Sign-in links | D1 database | SHA-256 hash only; a link expires 15 minutes after it is sent, and the row is deleted a day after expiry |
| First API key, shown once after sign-up | KV store | Deleted when shown, at most 24 hours |
| Cases (name, description, a note per capture and file record) | D1 database | Until deleted by tenant or account deletion. Deleting a case keeps its captures and file records. A capture or file record that is deleted leaves its cases with its note |
| Capture schedules | D1 database | Until deleted by tenant or account deletion |
| Runs of schedules (which page of the list was captured, failed or left out) | D1 database | 30 days after the run ended; the captures stay |
| Change notification settings | D1 database | Until deleted by tenant or account deletion |
| Page changes that were reported (address, status, up to three places of the text that differ, each with up to 160 characters before and after) | D1 database | 90 days; the newest one of each page stays until its setting is deleted, because the next capture is compared with it |
| Webhooks | D1 database | Until deleted by tenant or account deletion |
| Notification preferences and email address | D1 database | Until account deletion |
| Quarantined captures | R2 + D1 database | 90 days from quarantine date, then purged automatically |
| Rate limit counters | KV store | 2 minutes after the last counted request (auto-expire); sign-in link counters, keyed by hashes of the IP and address, 2 hours after the last link |
| OAuth state tokens | KV store | 600 seconds (auto-expire) |
| Operational logs | Coralogix (EU2 region, Stockholm) | About two days, then deleted automatically; never longer than 90 days. Pseudonymized, with no raw IP addresses or personal identifiers |

### Notes on specific categories

**Capture data is kept indefinitely by design.** WRL exists to create tamper-evident archival records. Deleting captures on a schedule would undermine that purpose.

**You can delete a single capture yourself**, with **Delete** at the end of its page in the dashboard or with [`DELETE /v1/captures/{captureId}`](/api-reference/#deleteCapture). This can't be undone:

- The screenshot, the HTML, the text, the HTTP headers, the signed file and the address of the page are gone at once. So are the words in the search index, unless another of your captures has the same text, and the passages in reported page changes.
- The capture leaves your list and its cases, with its notes there. A report you made before is a file you have, and stays as it is.
- WRL keeps the ID, the time of the capture, the time of the deletion and two hashes: the manifest hash and the SHA-256 of the signed file. The link to the capture answers with them and says that its owner deleted it (HTTP 410). So nobody takes it for a capture that never was, and somebody who saved the signed file can still check it. The address isn't kept, because it can be the reason for the deletion.
- If a crawl made the capture, the page leaves the crawl too. WRL signs the [list of the crawl](/crawls/#the-signed-list) again, and the new list says which capture was deleted.
- What you used of your monthly quota, and what you pay, stays the same.
- Cloudflare can restore the database to an earlier state for up to 30 days ([Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)), so the address can still be in those backups. The files can't be restored.

**You can delete a case yourself.** Its name, description and notes are gone from the database at once. Cloudflare can restore the database to an earlier state for up to 30 days ([Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)), so a deleted case can still be in those backups.

**File records are yours to delete.** WRL stores the hashes of your files, never the files or their names. When you delete a record, it is gone from the database and from its cases at once. Cloudflare can restore the database to an earlier state for up to 30 days ([Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)), so a deleted record can still be in those backups. If you downloaded the record before, you can still check it.

**The link of a shared case is stored until you turn it off.** The page closes at once then, and the address never works again. Deleting the case turns the link off too.

**A case report is not stored.** WRL makes it on request and sends it to you. A second request makes a new one.

**Quarantined captures are different.** When a capture is flagged by threat detection, its artifacts are quarantined rather than served normally. Quarantined content is automatically purged after 90 days regardless of account status.

**Usage counters go back 12 billing periods** (approximately one year) so that billing disputes can be resolved with accurate historical data.

**Logs contain no raw personal data.** IP addresses are pseudonymized using HMAC-SHA-256 with a daily rotating key before they reach Coralogix. The pseudonym cannot be reversed and changes every 24 hours. After your account is deleted, log entries cannot be attributed to you.

---

## How account deletion works

You delete your account in the dashboard: open **Settings**, choose **Delete account** at the end of the page, and type your GitHub username or the email address you sign in with. Can't sign in? Write to [hello@webresourceledger.com](mailto:hello@webresourceledger.com) with that name or address. We confirm within 2 business days.

You then have 30 days to download your data or to change your mind.

### Day 0

1. Your account makes no new captures. Capture requests answer 403 with the date of the deletion, and your schedules stop.
2. Everything in the account stays readable. You can sign in, look at your captures and download them.
3. Your API keys keep working for reading, so a script can download everything too. If you worry that somebody else has a key, revoke it in Settings.
4. WRL sends you an email with the date of the deletion. It goes to the address you sign in with, or after a GitHub sign-in to your verified address for notifications. Without one there is no email, and the dashboard shows the date on every page.

### Day 30

After 30 days an hourly job deletes the account. One with thousands of captures takes it a few hours.

1. All capture artifacts are deleted from R2 object storage.
2. All capture metadata records and file records are removed from the database.
3. All sessions and API keys are invalidated. Links to your captures and shared cases stop working.
4. Your tenant record, GitHub or email sign-in identity, usage counters, cases, schedules and their runs, change notifications, webhooks, and notification preferences are permanently removed.
5. Your customer record at Stripe is deleted, with the payment method. Captures you made before are still on your next invoice. WRL bills captures after they are made, so there is no balance to pay out; see the [Refund Policy](https://webresourceledger.com/refund-policy).
6. Coralogix operational logs are deleted automatically after about two days, and never kept longer than 90 days. Because they are pseudonymized, they cannot be attributed to your account after deletion.

You get an email when it is done. **From day 30 on, nobody can bring the account back.**

---

## Keep the account after all

Sign in within the 30 days and choose **Keep account** in the notice at the top of the page. Captures and schedules work again at once, with the same API keys.

---

## Download everything

You can do this at any time, not only before you delete the account.

**In the dashboard**, open **Settings** and go to **Download everything**:

- **List of captures (CSV)** has a line for each capture, with its address, times, hashes, title, warnings and links.
- **List of captures, cases with your notes, and file records (JSON)** has the same and more, for a program to read.
- **Show signed files** lists ZIP files with the signed WACZ file of every capture. Each has up to 500 captures and 500 MB. The signature files of your [file records](/chat-exports/) are in the last one.

You can check a signed file after the account is gone: see [Verification](/verification/). For the captures of one matter, use a [case](/cases/) and its **Download bundles**.

**With the API**, read the list and fetch the signed file of each capture:

```bash
# List your captures, 100 at a time. Go on with offset=100, then offset=200.
curl "https://api.webresourceledger.com/v1/captures?limit=100&offset=0" \
  -H "Authorization: Bearer YOUR_API_KEY"

# Download the signed WACZ file of one capture. It needs no key.
curl https://api.webresourceledger.com/v1/captures/{id}/artifacts/wacz \
  -o capture.wacz
```

The list has the ID, address, status and times of each capture. The address of a file is made from the ID, as in the second command. The WACZ file contains the screenshot, the HTML, the headers, the signature and the timestamps. To fetch one part alone, replace `wacz` with `screenshot`, `html`, `text` or `headers`. See the [API Reference](https://docs.webresourceledger.com/api-reference/#getCaptureArtifact) for all of them.

---

<details>
<summary>Implementation details for infosec reviewers</summary>

**Account deletion.** The hourly job (`purgeDueAccounts` in `src/account-deletion.js`) takes the accounts whose request is at least 30 days old. It deletes their captures one by one, with their R2 objects, up to 1,000 per run, then the customer at Stripe, the signed lists of crawls and the rows of the account. A step that fails is logged and tried again an hour later.

**Deletion ordering.** The D1 schema uses foreign key constraints, so rows are deleted children first, in one batch (a single transaction): threat checks (found through the tenant's captures), sign-in links (found through its email address), sessions, cases with their notes, captures, what stayed of deleted captures, the runs of schedules with their pages, schedules, change notifications with the changes that were reported, webhooks, API keys, usage counters, site settings, file records, notification records, the GitHub and email sign-in identities, and last the tenant row (`deleteTenantRows` in `src/db.js`).

**R2 artifact resolution.** Artifact objects in R2 are keyed by capture ID (e.g., `captures/{captureId}/screenshot.png`); the WACZ bundle is stored under its content hash (`captures/{hash}.wacz`). The capture row lists both, so deletion reads the row first, deletes the R2 objects, then deletes the row. A WACZ object that another capture still references is kept.

**Edge cache purge.** Artifacts are not cached at the edge, but verification responses for verified captures (they name the captured URL and its times) are kept in Cloudflare's per-location cache for up to 24 hours. When an owner deletes a capture, WRL purges its responses, and doesn't serve one that is still there: it looks for the capture before it looks into the cache. Deletion of an account ends with a call to the Cloudflare Cache Purge API so these responses stop being served once deletion completes; any that the purge misses expire within those 24 hours.

**Quarantine purge.** Quarantined captures are purged by a weekly scheduled job (Mondays 09:00 UTC, `0 9 * * MON` in `wrangler.toml`, code in `src/retention.js`). It deletes the R2 objects and D1 rows (the capture and its threat checks) of captures quarantined more than 90 days earlier, up to 100 per run. Quarantined artifacts are not served, so no cache purge is needed. This runs independently of the tenant deletion flow.

**Usage counter trimming.** The same weekly job deletes usage counters for periods more than 12 billing periods before the current one.

**Runs of schedules.** The same weekly job deletes the runs that ended more than 30 days earlier, with their lists of pages (tables `crawls` and `crawl_pages`). The captures of these runs are not touched.

**Crawls.** A crawl that you started, with the list of its pages, is kept as long as your account. The rules that WRL read from a site's `robots.txt` for a crawl are deleted after 15 days.

**Reported page changes.** The same weekly job deletes rows of the table `change_events` that are older than 90 days, except the newest one of each page and setting. Deleting a setting deletes its rows at once.

**Session TTL.** Sessions have an `expires_at` column set to 7 days from creation and count as expired from then on. An hourly job (`purgeExpiredSignIns` in `src/retention.js`, run by the per-minute cron at minute 0) deletes expired sessions, and sign-in links a day after they expired. For deletion purposes, all sessions for a tenant are removed explicitly regardless of expiry state.

**Notification preferences.** The `notification_preferences` and `notification_sent` tables are deleted in the same batch. Apart from the sign-in identities in `github_users` and `email_users`, the email address stored in `notification_preferences` is the only directly personal field (distinct from hashed or pseudonymized data).

</details>

---

## Related pages

- [Privacy Policy](https://webresourceledger.com/privacy): full data inventory, legal bases, and your GDPR rights
- [Authentication](/authentication/): API key lifecycle and revocation
- [Security Whitepaper: Encryption](/security/whitepaper/#5-encryption): how WRL protects data in transit and at rest
