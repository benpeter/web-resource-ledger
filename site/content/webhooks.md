---
layout: layouts/doc.njk
title: Webhooks
description: Signed events when a capture completes or fails, a page changed, or a crawl or a site check is done. Register an HTTPS endpoint and WRL posts to it.
---

# Webhooks

WRL can push event notifications to your HTTPS endpoint whenever a capture completes or fails, when a page changed, when a crawl is done, and after each check of one of your sites. You don't have to poll `/v1/captures`: your server receives a signed POST request when the state changes.

To receive these events in Zapier, Make or n8n, see [Zapier, Make and n8n](/automation/).

## Prerequisites

- An API key with `capture` scope. See [Authentication](/authentication/).
- An HTTPS endpoint that accepts POST requests and returns a 2xx response.

---

## Register a webhook

Send a `POST /v1/webhooks` request with your endpoint URL, the event types you want to receive, and a name.

```bash
curl -X POST https://api.webresourceledger.com/v1/webhooks \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://hooks.example.com/wrl-events",
    "events": ["capture.complete", "capture.failed", "capture.quarantined"],
    "name": "ci-notifier"
  }'
```

```json
{
  "id": "whk_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
  "url": "https://hooks.example.com/wrl-events",
  "events": ["capture.complete", "capture.failed", "capture.quarantined"],
  "name": "ci-notifier",
  "secret": "wrlsec_0000000000000000000000000000000000000000000000000000000000000000",
  "createdAt": "2026-03-22T12:00:00.000Z",
  "warning": "Store this secret now. It cannot be retrieved after this response."
}
```

**The `secret` is shown exactly once.** Store it in a secrets manager immediately, because it cannot be retrieved later. You will use it to verify the signature on every incoming event.

Constraints:
- URL must use `https`. HTTP endpoints are rejected.
- Maximum 5 webhooks per tenant. To add a sixth, delete one first.
- Maximum URL length: 2048 characters.

---

## Event types

### `capture.complete`

Fired when a capture finishes successfully with all artifacts available. For a URL that answered with a file (a PDF, JSON, an image), `artifacts` has `resource` and `headers` instead of `screenshot`, `html` and `text` (see [Files](/limits/#files-pdf-json-images)).

```json
{
  "id": "evt_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
  "type": "capture.complete",
  "createdAt": "2026-03-22T12:05:00.000Z",
  "data": {
    "captureId": "cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
    "status": "complete",
    "url": "https://example.com",
    "verificationUrl": "https://api.webresourceledger.com/v1/verify/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
    "completedAt": "2026-03-22T12:05:00.312Z",
    "artifacts": {
      "screenshot": "https://api.webresourceledger.com/v1/captures/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/artifacts/screenshot",
      "html": "https://api.webresourceledger.com/v1/captures/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/artifacts/html",
      "text": "https://api.webresourceledger.com/v1/captures/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/artifacts/text",
      "headers": "https://api.webresourceledger.com/v1/captures/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/artifacts/headers"
    }
  }
}
```

#### Change detection (conditional)

When your account has an earlier complete capture of the same URL, the payload includes a `changeDetection` object that compares the two, however the capture was started: by hand, in a batch, by a schedule, through MCP, by a publish hook call or by a site check. It is absent for the first capture of a URL. `summary.textChanged` says whether the page's text changed. The other three flags are also true for changes a reader doesn't see, such as a new script or a response header that differs on each request. `changed` is true when the HTML, the screenshot or a header differs, so it is true for nearly every capture. To react to changes of the page, use `summary.textChanged` or the event [`capture.changed`](#capture-changed).

```json
{
  "id": "evt_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
  "type": "capture.complete",
  "createdAt": "2026-03-22T12:05:00.000Z",
  "data": {
    "captureId": "cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
    "status": "complete",
    "url": "https://example.com",
    "verificationUrl": "https://api.webresourceledger.com/v1/verify/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
    "completedAt": "2026-03-22T12:05:00.312Z",
    "artifacts": {
      "screenshot": "https://api.webresourceledger.com/v1/captures/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/artifacts/screenshot",
      "html": "https://api.webresourceledger.com/v1/captures/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/artifacts/html",
      "text": "https://api.webresourceledger.com/v1/captures/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/artifacts/text",
      "headers": "https://api.webresourceledger.com/v1/captures/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/artifacts/headers"
    },
    "changeDetection": {
      "changed": true,
      "previousCaptureId": "cap_z9y8x7w6v5u4t3s2r1q0p9o8n7m6l5k4",
      "diffUrl": "https://api.webresourceledger.com/v1/captures/cap_z9y8x7w6v5u4t3s2r1q0p9o8n7m6l5k4/diff/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
      "summary": {
        "htmlChanged": true,
        "screenshotChanged": true,
        "headersChanged": false,
        "textChanged": true
      }
    }
  }
}
```

### `capture.failed`

Fired when a capture fails: WRL used all its attempts, the error is one another attempt won't fix, or the capture was still pending 24 hours after it was submitted because WRL lost track of it. `error` is the message the API and the dashboard show; [Why Captures Fail](/limits/#why-captures-fail) lists them. `retryable` is `true` only when the failure was on WRL's side, such as a capture WRL lost track of, and submitting it again may well work.

```json
{
  "id": "evt_b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7",
  "type": "capture.failed",
  "createdAt": "2026-03-22T12:05:10.000Z",
  "data": {
    "captureId": "cap_b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7",
    "status": "failed",
    "url": "https://example.com/missing-page",
    "verificationUrl": "https://api.webresourceledger.com/v1/verify/cap_b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7",
    "failedAt": "2026-03-22T12:05:10.000Z",
    "error": "Page did not finish loading within 20 seconds. WRL tried 4 times.",
    "retryable": false
  }
}
```

### `capture.quarantined`

Fired when the nightly re-scan finds the URL of a complete capture on one of Google Web Risk's threat lists. Every complete capture of that URL is quarantined, and each account that has one gets the event. `quarantineReason` names the lists, comma-separated: `MALWARE`, `SOCIAL_ENGINEERING` or `UNWANTED_SOFTWARE`. From then on the capture record shows the status `quarantined`, its artifacts and its verification (`/v1/verify/{id}`) answer `451`, and the capture is deleted 90 days later. If you think the page was flagged by mistake, email [hello@webresourceledger.com](mailto:hello@webresourceledger.com) with the capture ID: once the URL checks out, WRL releases the quarantine and the capture is readable again.

```json
{
  "id": "evt_c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8",
  "type": "capture.quarantined",
  "createdAt": "2026-03-22T12:05:20.000Z",
  "data": {
    "captureId": "cap_c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8",
    "status": "quarantined",
    "url": "https://example.com/flagged-page",
    "verificationUrl": "https://api.webresourceledger.com/v1/verify/cap_c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8",
    "quarantineReason": "MALWARE",
    "quarantinedAt": "2026-03-22T12:05:20.000Z"
  }
}
```

### `capture.changed`

Fired when a new capture shows that the page changed. You don't have to set anything else up: subscribing to the event is enough. The capture also sends its `capture.complete`, and the two can arrive in either order.

`kind` says what happened:

| `kind` | When |
|---|---|
| `text` | The text of the page differs. A new script, another response header, another picture or the notice of a consent tool is not a change. [How WRL decides the text changed](/sites/#how-wrl-decides-the-text-changed) has the rule. |
| `error` | The page answered below 400 before and answers with an error now. 404 and 410 are reported at once. Other errors, such as 403, 429 or 503, often pass, so they are reported when two captures in a row show one. |
| `back` | The page answers below 400 again after an error. |

The first capture of a page is never a change, and neither is a capture that failed. A partial capture is not compared, because its text may be cut off; the next full one is. If it is partial only because its screenshot has a blank part, WRL has the whole text and compares it.

```json
{
  "id": "evt_e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0",
  "type": "capture.changed",
  "createdAt": "2026-12-26T09:00:48.000Z",
  "data": {
    "url": "https://example.com/pricing",
    "kind": "text",
    "captureId": "cap_b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7",
    "previousCaptureId": "cap_f6e5d4c3b2a1f6e5d4c3b2a1f6e5d4c3",
    "httpStatus": 200,
    "previousHttpStatus": 200,
    "addedWords": 1,
    "removedWords": 1,
    "before": "Team plan $49 per month, billed yearly",
    "after": "Team plan $59 per month, billed yearly",
    "places": [
      { "before": "Team plan $49 per month, billed yearly", "after": "Team plan $59 per month, billed yearly" }
    ],
    "placeCount": 1,
    "hiddenOnly": false,
    "diffUrl": "https://api.webresourceledger.com/v1/captures/cap_f6e5d4c3b2a1f6e5d4c3b2a1f6e5d4c3/diff/cap_b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7",
    "verificationUrl": "https://api.webresourceledger.com/v1/verify/cap_b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7",
    "scheduleId": "sch_a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4",
    "crawlId": "crl_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6"
  }
}
```

`before` and `after` show the first place that differs, up to 160 characters. `places` shows up to three places in the same way, those with a price first, and `placeCount` says how many differ in all. Web addresses in them are replaced with `[link]`. `diffUrl` has the whole comparison; open it with your API key. The words, the two texts and `placeCount` are `null`, and `places` is empty, for an error, for a file such as a PDF, and for a page with more than 500 KB of text. For `back` they compare the page with the last version before the error. `crawlId` is the run of the schedule that made the capture.

`hiddenOnly` is `true` when only [text that the page hides](/change-notifications/#text-that-the-page-hides) changed, such as an answer of an FAQ or a yearly price behind a switch. It is `false` when a visitor sees a change without pressing something, and `null` when WRL doesn't know: in the cases above in which the words are `null`, and for captures from before WRL noted what a page hides. In `places`, a hidden place has `"hidden": true` and comes after the others.

#### Choose which changes count

By default each changed word counts. To leave out small changes, numbers, hidden text or parts of the page, or to mute a page, set [change notifications](/change-notifications/#ignore-small-changes) for a schedule, a site or one page. The event then follows the same rules as the emails, and a capture is compared with the version that was reported last. The emails can stay off.

### `crawl.complete`

Fired once when a [crawl](/crawls/) ends, also when you cancelled it or WRL stopped it. `endReason` says why it ended. The event goes out after WRL has signed the [list of the captures](/crawls/#the-signed-list), so the links in it work. If WRL can't make the list, `manifestUrl` and `verificationUrl` are null. Each capture of the crawl sends its own `capture.complete` or `capture.failed`. The runs of a schedule with a list of pages don't send this event.

For the run of a schedule that [crawls a website](/schedules/#crawl-a-website), `compared` has the numbers of new, changed and gone pages since the run before, as in `GET /v1/crawls/{crawlId}`. It is `null` for all other crawls and when there is no run to compare with.

```json
{
  "id": "evt_f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1",
  "type": "crawl.complete",
  "createdAt": "2026-12-28T09:26:45.000Z",
  "data": {
    "crawlId": "crl_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
    "scheduleId": null,
    "status": "complete",
    "endReason": "all_pages_done",
    "startUrls": ["https://old.example.edu/"],
    "counts": { "found": 151, "captured": 104, "failed": 2, "leftOut": 45 },
    "compared": null,
    "crawlUrl": "https://api.webresourceledger.com/v1/crawls/crl_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
    "manifestUrl": "https://api.webresourceledger.com/v1/crawls/crl_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/manifest",
    "verificationUrl": "https://api.webresourceledger.com/v1/verify/crl_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6"
  }
}
```

`startUrls` has the first 100 addresses. `crawlUrl` needs your API key, the other two links don't.

### `site.check_complete`

Fired after each check of one of your [sites](/capture-on-publish/), whether a hook call, the daily check, the dashboard, `POST /v1/sites/{host}/check` or the MCP tool `check_site` asked for it. It says what the check read from the sitemap, how many pages had no capture (`newPages`) or a later `<lastmod>` than their latest capture (`changedPages`), how many captures it started and how many pages it left for the next check. Each capture it started sends its own `capture.complete` or `capture.failed` later. When the sitemap could not be read, `error` says why and the counts are 0.

```json
{
  "id": "evt_d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9",
  "type": "site.check_complete",
  "createdAt": "2026-11-29T06:01:12.000Z",
  "data": {
    "host": "example.com",
    "sitemapUrl": "https://example.com/sitemap.xml",
    "checkedAt": "2026-11-29T06:01:00.000Z",
    "pagesRead": 312,
    "newPages": 2,
    "changedPages": 5,
    "captured": 7,
    "leftOutCount": 0,
    "error": null,
    "siteUrl": "https://api.webresourceledger.com/v1/sites/example.com"
  }
}
```

`POST /v1/webhooks/{id}/redeliver` resends `capture.complete`, `capture.failed` and `capture.quarantined` only.

---

## Verifying signatures

WRL signs every event payload so you can confirm requests originate from WRL and have not been tampered with. **Always verify the signature before processing a payload.**

### Headers

Every webhook request includes these headers:

| Header | Description |
|--------|-------------|
| `X-WRL-Signature-256` | HMAC-SHA256 signature in the format `t={timestamp},v1={hex_signature}` |
| `X-WRL-Timestamp` | Unix timestamp (seconds) when the event was dispatched |
| `X-WRL-Event` | The event type, such as `capture.complete`, or `ping` for a test delivery |
| `X-WRL-Delivery` | The event's `id` (`evt_...`), the same as `id` in the body and the same on every retry |
| `User-Agent` | `WRL-Webhook/1.0` |
| `Content-Type` | `application/json` |

The API reference describes the same request, headers and body under [Event delivery to your endpoint](/api-reference/#deliverWebhookEvent), from the `webhooks` section of `openapi.yaml`, so client generators can produce a type for it.

### Signing scheme

WRL constructs the signed payload as:

```
signed_payload = "{timestamp}.{raw_request_body}"
signature = HMAC-SHA256(hex_decoded_secret, signed_payload)
```

The `secret` from registration is `wrlsec_` followed by 64 hex characters representing 32 raw bytes. You must hex-decode the portion after `wrlsec_` to get the binary HMAC key.

### Node.js

```js
const crypto = require('crypto');

function verifyWebhookSignature(req, secret) {
  // Parse header: t=1711108800,v1=abc123...
  const header = req.headers['x-wrl-signature-256'];
  if (!header) return false;

  const parts = Object.fromEntries(
    header.split(',').map(part => part.split('=', 2))
  );
  const timestamp = parts['t'];
  const signature = parts['v1'];
  if (!timestamp || !signature) return false;

  // Reject stale events (replay attack prevention)
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - parseInt(timestamp, 10)) > 300) return false;

  // Hex-decode the secret (strip wrlsec_ prefix)
  const keyBytes = Buffer.from(secret.replace('wrlsec_', ''), 'hex');

  // Reconstruct signed payload
  const rawBody = req.body; // must be the raw Buffer, not parsed JSON
  const signedPayload = `${timestamp}.${rawBody}`;

  // Compute expected signature
  const expected = crypto
    .createHmac('sha256', keyBytes)
    .update(signedPayload)
    .digest('hex');

  // Constant-time comparison to prevent timing attacks
  const expectedBuf = Buffer.from(expected, 'hex');
  const actualBuf = Buffer.from(signature, 'hex');
  if (expectedBuf.length !== actualBuf.length) return false;

  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}
```

> **Important:** Pass the raw request body as a `Buffer` or string before any JSON parsing. Parsing and re-serializing JSON changes whitespace and field order, which breaks the signature.

### Python

```python
import hashlib
import hmac
import time

def verify_webhook_signature(headers, raw_body: bytes, secret: str) -> bool:
    header = headers.get('X-WRL-Signature-256', '')
    if not header:
        return False

    # Parse header: t=1711108800,v1=abc123...
    parts = dict(part.split('=', 1) for part in header.split(',') if '=' in part)
    timestamp = parts.get('t')
    signature = parts.get('v1')
    if not timestamp or not signature:
        return False

    # Reject stale events (replay attack prevention)
    now = int(time.time())
    if abs(now - int(timestamp)) > 300:
        return False

    # Hex-decode the secret (strip wrlsec_ prefix)
    key_bytes = bytes.fromhex(secret.replace('wrlsec_', ''))

    # Reconstruct signed payload
    signed_payload = f'{timestamp}.'.encode() + raw_body

    # Compute expected signature
    expected = hmac.new(key_bytes, signed_payload, hashlib.sha256).hexdigest()

    # Constant-time comparison to prevent timing attacks
    return hmac.compare_digest(expected, signature)
```

> **Important:** Pass `raw_body` as `bytes` read directly from the request before any parsing. In Flask, use `request.get_data()`; in FastAPI, use `await request.body()`.

### Why the timestamp matters

The timestamp prefix prevents replay attacks. Without it, an attacker who captures a valid webhook request could re-send it later (to trigger a capture.complete notification again, for example). The 5-minute staleness check (`abs(now - timestamp) <= 300`) ensures stale replays are rejected even if the signature is valid.

---

## Retry behavior

If your endpoint does not return a 2xx response, WRL retries with a fixed schedule of increasing delays:

| Attempt | Delay after previous failure |
|---------|------------------------------|
| 1 (initial) | Immediate |
| 2 | 1 minute |
| 3 | 5 minutes |
| 4 (final) | 15 minutes |

After all retries are exhausted, the event is moved to the dead-letter queue and no further delivery is attempted. Once your endpoint is back, [send the event again](#send-an-event-again).

A retry sends the same event again, with the same `id` and `X-WRL-Delivery`. Your endpoint can receive an event more than once, for example when it processed a delivery but answered after the 10-second timeout, so skip events whose `id` you have already handled.

WRL waits 10 seconds for your endpoint to answer. A delivery that takes longer counts as failed and is retried, like a 5xx response or a connection error.

**Non-retryable responses:** 4xx responses other than 408 (Request Timeout) and 429 (Too Many Requests) are treated as permanent failures and are not retried. Your endpoint should return 200 immediately after receiving and queuing the payload; do not block on processing.

---

## Testing

Use the ping endpoint to verify your endpoint is reachable before relying on live events.

```bash
curl -X POST https://api.webresourceledger.com/v1/webhooks/whk_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/ping \
  -H "Authorization: Bearer YOUR_API_KEY"
```

```json
{
  "success": true,
  "httpStatus": 200,
  "latencyMs": 142,
  "signatureHeader": "t=1711108800,v1=a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a1b2c3d4e5f6a7b8c9d0e1f2a3b4",
  "timestampHeader": "1711108800",
  "sentPayload": "{\"id\":\"evt_00000000000000000000000000000000\",\"type\":\"ping\",\"createdAt\":\"2026-03-22T12:00:00.000Z\",\"data\":{\"webhookId\":\"whk_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6\"}}"
}
```

The ping sends a synthetic event with `type: "ping"` signed with your webhook secret. The response includes `signatureHeader`, `timestampHeader`, and `sentPayload` so you can verify your signature verification logic end-to-end: take `sentPayload` and `timestampHeader`, combine as `{timestampHeader}.{sentPayload}`, HMAC-SHA256 with your hex-decoded secret, and compare to the `v1=` value in `signatureHeader`. A ping failure (non-2xx response from your endpoint) does not affect webhook active status; it is informational only.

---

## Managing webhooks

### List

```bash
curl https://api.webresourceledger.com/v1/webhooks \
  -H "Authorization: Bearer YOUR_API_KEY"
```

```json
{
  "data": [
    {
      "id": "whk_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
      "url": "https://hooks.example.com/wrl-events",
      "events": ["capture.complete", "capture.failed", "capture.quarantined"],
      "name": "ci-notifier",
      "createdAt": "2026-03-22T12:00:00.000Z",
      "updatedAt": "2026-03-22T12:00:00.000Z",
      "active": true
    }
  ]
}
```

Secrets are never included in list responses.

A webhook is active when registered; `active: false` means it is [paused](#pause-resume-or-change).

### Pause, resume or change

`PATCH /v1/webhooks/{id}` changes any of `url`, `events`, `name` and `active`. Fields you leave out stay as they are, and the secret stays the same. A new `url` must use HTTPS and is checked like one at registration.

```bash
curl -X PATCH \
  https://api.webresourceledger.com/v1/webhooks/whk_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6 \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"active": false}'
```

The answer is the webhook as the list shows it. While a webhook is paused, WRL queues no events for it, and events that happen meanwhile are not sent once you set `active` back to `true`; deliveries already queued still go out. Pause a webhook while your endpoint is down for maintenance, then send the events you need again.

### Send an event again

`POST /v1/webhooks/{id}/redeliver` sends a finished capture's event to the webhook again, with the same retries as the first time. WRL builds the event from the capture's current state, so a capture that was quarantined since then gets `capture.quarantined`.

```bash
curl -X POST \
  https://api.webresourceledger.com/v1/webhooks/whk_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/redeliver \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"captureId": "cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6"}'
```

```json
{
  "webhookId": "whk_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
  "captureId": "cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
  "eventType": "capture.complete",
  "eventId": "evt_f1e2d3c4b5a6f7e8d9c0b1a2f3e4d5c6"
}
```

The event has a new `id`, because WRL doesn't keep the payloads it delivered: if you already handled the capture, recognize it by `data.captureId`. The call answers `409` when the webhook is paused, isn't subscribed to that event type, or the capture hasn't finished. To find the captures you missed, list them with [`GET /v1/captures`](/api-reference/#listCaptures).

### Delete

```bash
curl -X DELETE \
  https://api.webresourceledger.com/v1/webhooks/whk_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6 \
  -H "Authorization: Bearer YOUR_API_KEY"
```

```json
{
  "id": "whk_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
  "deleted": true
}
```

Deletion is immediate. Events that were already dispatched before deletion may still be delivered. The signing secret is discarded and cannot be recovered.

---

## Secret rotation

There is no in-place rotation. To change your webhook secret:

1. Register a new webhook for the same URL and events. Save the new secret.
2. Update your endpoint to accept signatures from both the old and new secrets during the transition window.
3. Delete the old webhook.

The brief gap between creating the new webhook and deleting the old one is safe: both are active simultaneously. If you cannot tolerate any gap, use the [captures list endpoint](/api-reference/#listCaptures) to detect missed completions by polling while you rotate.

---

## Troubleshooting

**My endpoint is receiving events but signature verification fails.**

Check that you are passing the raw request body to the HMAC function before any JSON parsing. Parsing and re-serializing JSON changes whitespace, which invalidates the signature.

Also confirm you are hex-decoding the secret. The `wrlsec_` prefix encodes 32 bytes as 64 hex characters. If you pass the raw `wrlsec_...` string as the HMAC key, the key length is wrong and the signature will never match.

**Events stopped arriving after a few failed attempts.**

After 4 total attempts (initial + 3 retries), delivery stops. Your endpoint must return a 2xx status to be considered successful. Check your server logs for the failed requests. Once you fix the endpoint, any new captures will trigger fresh deliveries; past failed events are not replayed.

**I'm getting 409 when trying to register a webhook.**

You have reached the 5-webhook limit. List your current webhooks (`GET /v1/webhooks`) and delete one before registering a new one.

**Ping succeeds but live events are not arriving.**

The ping uses the same delivery path as live events, so a successful ping means the endpoint is reachable. Verify your webhook is subscribed to the correct event types (`capture.complete` vs `capture.failed`). If you only subscribed to `capture.complete`, failed captures will not trigger a delivery.

**Ping succeeds but signature verification fails in my handler.**

Use the `signatureHeader`, `timestampHeader`, and `sentPayload` fields from the ping response to isolate the issue:

1. Check that `sentPayload` matches the raw body your endpoint received (byte-for-byte). If your framework parses and re-serializes JSON, the body will differ.
2. Verify `timestampHeader` matches the `t=` value in `signatureHeader`.
3. Reconstruct the signed payload as `{timestampHeader}.{sentPayload}` and HMAC-SHA256 it with your hex-decoded secret. The result should match the `v1=` value.

Note: The timestamp in the ping response is only valid within the 5-minute staleness window described in [Why the timestamp matters](#why-the-timestamp-matters). Do not save these values as permanent test fixtures.
