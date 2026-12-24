# Prompt

Delegated on 2026-12-24 by the session that works through the WRL backlog, for
[#250](https://github.com/benpeter/web-resource-ledger/issues/250). The brief,
without the environment details:

> Design and build a Chrome extension for Web Resource Ledger (WRL), a service
> that captures public web pages as signed, timestamped bundles anyone can
> verify.
>
> Users are mostly OSINT researchers who capture 20 to 100 pages about one
> subject in one sitting, from a browser full of tabs; also lawyers. Most are
> not developers, so pasting an API key must be easy and explained, or replaced
> by something better if the server already allows it. Do not change the server
> unless a small, clearly safe change is needed.
>
> USE CASE FIRST: write the use cases and the flow before code.
>
> FEATURES of version 1:
>
> - Capture the current page from the toolbar button, the right-click menu (page
>   and link) and a keyboard shortcut
> - Capture all tabs of the window, or the selected ones, with the number shown
>   before the start; it uses the batch endpoint and respects the rate limit
> - Progress and result: badge and popup, then the verification link with copy,
>   open in the dashboard, and the reason in plain words when a capture failed
> - Recent captures made from the extension
> - Say clearly that WRL loads the page itself from its own servers: what only
>   the signed-in user sees is not captured. Warn before capturing a page WRL
>   cannot reach (chrome://, file://, localhost, private addresses), and tell
>   the user when the URL carries what looks like a session token or private
>   link before it is sent.
> - Optional qualified eIDAS timestamp per capture: POST /v1/captures will take
>   `qualifiedTimestamp: true|false|null`. Put it in the options with the price:
>   first 50 a month free, then EUR 0.10 each.
> - Manifest V3, the fewest permissions possible (activeTab and optional ones
>   instead of tabs or <all_urls> where that works), no analytics, no remote
>   code, the key stored in chrome.storage.local, never synced, and never sent
>   anywhere but api.webresourceledger.com
> - Usable with keyboard and screen reader, light and dark, English strings
>   through _locales
>
> BUILD: packages/extension, plain JavaScript without a bundler unless you need
> one, an npm script that writes a reproducible ZIP for the store, icons from
> the existing favicon, unit tests for the logic and an end-to-end test that
> loads the unpacked extension in Chromium with Playwright against a stub API.
> Add the unit tests to CI only if it is simple and fast. Test for real against
> staging, at most 15 captures.
>
> Also write a docs page that says it is not in the Chrome Web Store yet and how
> to load it from a ZIP, and store-listing.md (not part of the site) with name,
> summary, description, permission justifications, privacy answers, and 1280x800
> screenshots, ready to paste.
