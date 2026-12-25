---
layout: layouts/doc.njk
title: Cite a Web Page
description: How an AI agent or a person captures a web page, checks that a quote is in it, and cites it with a link that shows the quoted words to anyone.
---

# Cite a web page

A link to a web page shows what the page says today. A link to a WRL capture shows what it said when you cited it, and with a quote in the link it shows that the words were there:

```
https://api.webresourceledger.com/v1/verify/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6?quote=This%20domain%20is%20for%20use%20in%20documentation%20examples
```

Whoever opens it reads "This text is in the captured page", with the quoted words marked and some of the page around them, above the checks of the capture's signature and time. They need no account.

## Get the link in the browser

1. Capture the page in the [dashboard](https://api.webresourceledger.com/ui?from=docs) and open its verification page.
2. Open **Check a quote** at the bottom, paste the words you want to cite and click **Check**.
3. Click **Copy link with quote**, or copy the address of the page.

In a [case](/cases/) you can put the words in quotation marks into the note of a capture. The note then has the link **Check the quote**.

## Copy the citation

**Cite** on the verification page, and on the page of a capture in the dashboard, has a citation to copy: the title of the page, its address, when WRL captured it, the link to check that, and the SHA-256 of the signed file.

```
"Example Domain". https://example.com/ (captured 25 December 2026, 13:51:07 UTC by Web Resource Ledger). https://api.webresourceledger.com/v1/verify/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6 (SHA-256 of the signed file: 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08)
```

**Download BibTeX** and **Download RIS** save the same for LaTeX, Zotero, EndNote and other programs that keep sources. The time is always in UTC. WRL doesn't know who wrote the page or when, so add the author and the date yourself. A page without a title is cited by its address.

Save the signed file with your work: **Download the file (WACZ)** at the top of the verification page. If the link stops working, a reader can still compare your copy with the hash.

## For an agent with MCP

With the [MCP server](/mcp/) connected, three calls do it:

1. `capture_url` with `wait_seconds: 50` captures the page and waits for it. With `reuse_within: 3600` you get the capture of the last hour if there is one, so citing a page twice doesn't capture it twice.
2. `get_capture_text` gives the words of the page, so the agent quotes what is there.
3. `check_quote` says whether the quote is in the page, and gives the link to cite as `citeUrl`.

This works as an instruction for a model:

```
When you cite a web page, capture it with capture_url, take the quote from
get_capture_text, and confirm it with check_quote. Cite the citeUrl it returns.
If check_quote says "Not found", correct the quote. Don't cite it as it is.
```

## For an agent with the REST API

This script needs Node.js 18 or later and an [API key](/authentication/) with the `capture` and `read` scopes in `WRL_API_KEY`. It captures a page, checks a quote and prints a citation:

```js
// node cite.mjs https://example.com/ "This domain is for use in documentation examples"
const [url, quote] = process.argv.slice(2);
const api = 'https://api.webresourceledger.com';
const headers = { Authorization: `Bearer ${process.env.WRL_API_KEY}`, 'Content-Type': 'application/json' };

async function get(address, options) {
  const res = await fetch(address, options);
  const body = await res.json();
  if (!res.ok) throw new Error(body.detail ?? `HTTP ${res.status}`);
  return body;
}

// 1. Capture the page as it is now
const { id, statusUrl } = await get(`${api}/v1/captures`, {
  method: 'POST', headers, body: JSON.stringify({ url }),
});

// 2. Wait for it. Most captures take 20 to 60 seconds
let capture;
do {
  await new Promise((resolve) => setTimeout(resolve, 5000));
  capture = await get(statusUrl, { headers });
} while (capture.status === 'pending');
if (capture.status === 'failed') throw new Error(`Capture failed: ${capture.error}`);

// 3. Is the quote in it?
const link = `${api}/v1/verify/${id}?quote=${encodeURIComponent(quote)}`;
const check = await get(link, { headers: { Accept: 'application/json' } });
if (!check.verified) throw new Error('The capture did not pass verification');

if (check.quote.found) {
  // 4. Cite the words of the page, not your copy of them
  const { completedAt } = check.capture;
  const day = new Date(completedAt).toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'UTC' });
  const time = completedAt.slice(11, 19);
  console.log(`"${check.quote.match}" ${url} (captured ${day}, ${time} UTC by Web Resource Ledger). ${link}`);
} else {
  // 5. Not there: read what the page says and correct the quote
  const text = await (await fetch(`${api}/v1/captures/${id}/artifacts/text`)).text();
  console.error(`Not in the page. It says: ${text.slice(0, 500)}`);
  process.exitCode = 1;
}
```

## What counts as the same text

WRL compares the quote with the text of the page, which is at `/v1/captures/{id}/artifacts/text`. White space, line breaks, invisible characters, quotation marks and apostrophes are ignored, because they change when text is copied. Everything else has to be the same, upper and lower case too. A quote starts and ends between words: "legal" isn't found in "illegal".

- A quote can have up to 1,000 characters. Check a longer one in parts, and the same for a quote with words left out.
- Words in pictures aren't part of the text, and neither are the words of a PDF or another file.
- The text is all the text in the HTML of the page. That includes words the page keeps folded away or hidden, so look at the screenshot when it matters that a reader saw them.
- "Not found" says that the words aren't in this capture. The page may have had them on another day.

The answer to a link with a quote is worked out each time and never cached. It stops working when the capture is deleted.
