# Chrome Web Store listing

Everything to paste into the developer dashboard for the extension in
`packages/extension`. The headings follow the dashboard's tabs.

## What a person has to do first

1. Register a Chrome Web Store developer account and pay the one-time fee. The
   account's email address can't be changed later.
2. Verify the contact email address, and turn on 2-step verification for the
   Google account.
3. Declare the trader status. WRL sells captures, so "trader" applies. Google
   then checks and shows the name, the address and the contact details to users
   in the EU.
4. Verify `webresourceledger.com` in Google Search Console with the same Google
   account, so that it can be chosen as the official URL.
5. Decide on the sentence about the extension in the privacy policy (see
   Privacy below).
6. Create a WRL account for the reviewers and an API key with the `capture`
   scope for the test instructions.

## Package

```bash
npm ci
cd packages/extension
npm run build
```

This writes `packages/extension/dist/wrl-chrome-extension-1.0.0.zip`. For a new
version, raise `version` in `packages/extension/package.json` and
`packages/extension/extension/manifest.json`.

## Store listing

**Name** (from the package):

```text
Web Resource Ledger: Capture Web Pages
```

**Summary** (from the package):

```text
Capture web pages as signed, timestamped records that anyone can verify. One page, a link or all tabs of a window.
```

**Description**:

```text
Web Resource Ledger (WRL) keeps a public web page as it is now: a screenshot, the HTML and the HTTP headers in one signed and timestamped file. Each capture has a link where anyone can check that nothing was changed since.

With this extension you capture from the browser:
- The page you are on, with the toolbar button, a right-click or a keyboard shortcut
- A link, with a right-click, without opening it
- All tabs of a window, or the ones you selected, after you have checked the list

For each capture you can copy the verification link, or open the capture in the WRL dashboard. For many tabs you copy all links at once and paste them into a spreadsheet, with the address of each page beside its link. If a page was not captured, you see why.

WHO USES IT
Researchers and journalists who record many pages about one subject before they change or disappear, and lawyers who need a dated record of a page.

GOOD TO KNOW
- WRL opens each page on its own servers, without your logins. Pages that only you can see are not captured.
- Anyone who has the link to a capture can open it. The extension asks before it sends an address that looks like a private link.
- You need a free WRL account. You sign in with GitHub or with a link sent to your email address.

PRICE
200 captures a month are free. With a payment method in your WRL account you can capture more, and prices are on webresourceledger.com. Qualified timestamps under the EU's eIDAS regulation are optional: 50 a month are free, then EUR 0.10 each.

PRIVACY
The extension sees the address of a page when you ask it to capture that page. It asks for access to the addresses of your other tabs only when you want to capture tabs. It does not read the content of pages, has no analytics, and sends data only to WRL.
```

**Category**: Tools. **Language**: English.

**Images**, in this folder:

| Field | File |
|---|---|
| Store icon | `packages/extension/extension/icons/128.png` |
| Screenshot 1 | `1-popup.png` |
| Screenshot 2 | `2-tabs.png` |
| Screenshot 3 | `3-results.png` |
| Screenshot 4 | `4-private-link.png` |
| Screenshot 5 | `5-settings.png` |
| Small promo tile | `promo-tile.png` |

The screenshots are 1280 x 800 and show made-up pages.
`node packages/extension/scripts/screenshots.js` takes them again after a
change of the design.

**Official URL**: `https://webresourceledger.com`

**Homepage URL**: `https://docs.webresourceledger.com/chrome-extension/`

**Support URL**: `https://docs.webresourceledger.com/support/`

**Mature content**: No.

## Privacy

**Single purpose**:

```text
The extension sends the addresses of web pages the user chooses to the user's Web Resource Ledger (WRL) account, where the pages are captured, and shows the results.
```

**Permission justifications**:

`activeTab`

```text
Reads the address of the current tab when the user clicks the toolbar button or presses the shortcut, so that this page can be captured. The content of the page is not read.
```

`contextMenus`

```text
Adds "Capture this page with WRL" and "Capture this link with WRL" to the right-click menu.
```

`storage`

```text
Keeps the user's WRL key, the settings and the list of recent captures on this computer. Nothing is synced.
```

`alarms`

```text
WRL accepts a limited number of pages per minute. When the user captures many tabs, an alarm sends the next group when the limit allows it. It also asks WRL whether captures are finished.
```

`tabs` (optional permission)

```text
Asked for only when the user opens "Capture tabs of this window" for the first time. The extension then lists the open tabs of that window with title and address, so that the user can choose which to capture. Only the chosen addresses are sent. The user can take the permission back in the settings of the extension.
```

Host permission `https://api.webresourceledger.com/*`

```text
This is the WRL service the extension belongs to. The extension sends the chosen addresses there and asks for the results. When the user signs in, it uses the WRL session of the browser once to create a key for the extension.
```

**Remote code**: No, I am not using remote code.

**Data usage**, what the extension collects. Tick:

- **Personally identifiable information**: the name of the user's WRL account,
  which can be an email address. WRL sends it to the extension, which shows it
  in the settings.
- **Authentication information**: the extension's WRL key, stored in the browser
  and sent to WRL only.
- **Web history**: the addresses of the pages the user chooses to capture.

Leave the others empty: health, financial and payment information, personal
communications, location, user activity, website content.

Tick all three certifications. The data is not sold, is not used for anything
but the single purpose, and is not used to determine creditworthiness.

**Privacy policy URL**: `https://webresourceledger.com/privacy`

The policy covers the API, and so what the extension sends. It doesn't mention
the extension itself. This paragraph, after "API Keys" under "Data We Collect",
would close the gap. It is a legal text, so it is not part of this change:

```text
Chrome Extension
The WRL extension for Chrome sends us the addresses of the pages you choose to capture and an API key it created for your account when you signed in. The key, your settings and a list of your recent captures are stored in your browser only. The extension does not read the content of pages and has no analytics.
```

## Distribution

- **Payments**: the extension itself is free. WRL has paid features outside the
  store, so choose the answer about paid features if the dashboard asks.
- **Visibility**: Unlisted for the first version, so that a link is enough to
  test the store build, then Public.
- **Regions**: all.

## Test instructions

```text
The extension needs a WRL account. To test without signing in:
1. After installing, the settings page opens. Open "Use an API key instead".
2. Paste this key and click Connect: [KEY OF THE REVIEWER ACCOUNT]
3. Open https://example.com, click the WRL button and then "Capture this page". The result usually arrives within a minute.
4. For the optional "tabs" permission: open some more public pages, click the WRL button, then "Capture tabs of this window" and "Show my tabs".
```

## After the listing is live

- `site/content/chrome-extension.md` says the extension is not in the store yet.
  Replace the part about the ZIP file with a link to the listing.
