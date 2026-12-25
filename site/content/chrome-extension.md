---
layout: layouts/doc.njk
title: Chrome Extension
description: Capture the page you are on, a link or all tabs of a window with WRL from Chrome, and copy the verification links. No API key needed.
---

# Chrome Extension

The WRL extension for Chrome captures the page you are on, a link, or all tabs of a window, and gives you the verification link for each. You sign in with your WRL account and don't need an API key.

The extension is not in the Chrome Web Store yet. Until it is, you load it from a ZIP file, which takes about two minutes.

---

## Install it from the ZIP file

You need Chrome 127 or later on a computer.

1. Download [wrl-chrome-extension.zip](https://docs.webresourceledger.com/wrl-chrome-extension.zip).
2. Unpack it into a folder that you keep, for example `Documents/wrl-chrome-extension`. Chrome reads the extension from this folder every time it starts, so don't move or delete it.
3. Type `chrome://extensions` in the address bar and press Enter.
4. Turn on **Developer mode** at the top right.
5. Click **Load unpacked** and select the folder. It is the one that has the file `manifest.json` in it.

The settings page of the extension opens. To keep the WRL button in view, click the puzzle piece next to the address bar and pin **Web Resource Ledger**.

An extension from a ZIP file does not update itself. For a new version, replace the files in the folder and click the round arrow on the extension's card in `chrome://extensions`.

## Sign in

1. On the settings page, click **Sign in to WRL**. The WRL page opens in a new tab.
2. Sign in with GitHub, or let WRL send a sign-in link to your email address. If you have no account yet, this creates one. 200 captures a month are free.
3. The settings page now says "Connected as" and your name. If it doesn't, go back to its tab.

The extension creates its own API key for your account, named "Chrome extension" and the date. Click **Disconnect** to delete the key from the browser and revoke it in WRL. WRL keeps the last key of an account, so if there is no other one, the key stays valid.

If you already have an API key that you want to use, open **Use an API key instead** and paste it. It needs the `capture` scope. See [Authentication](/authentication/).

## Capture one page

There are three ways:

- Click the WRL button next to the address bar, then **Capture this page**.
- Right-click the page or a link and choose **Capture this page with WRL** or **Capture this link with WRL**.
- Press Alt+Shift+W (Option+Shift+W on a Mac). You can change the shortcut in the settings of the extension.

A capture usually takes 20 to 60 seconds. You can close the popup and go on working. The number on the WRL button is the number of pages that are not finished. After that it shows a check mark, or an exclamation mark if a page was not captured.

Click the WRL button to see the results. For each capture you can copy the verification link, open the [verification page](/verification/) or open the capture in the dashboard. If a page was not captured, the reason is there, with a button to try again.

## Capture many tabs

1. Click the WRL button, then **Capture tabs of this window**. To capture only some tabs, first select them: hold Ctrl (Cmd on a Mac) and click each one. The button then says **Capture the selected tabs**.
2. The first time, click **Show my tabs**. Chrome asks whether the extension may "Read your browsing history". It needs this to see the addresses of the other tabs.
3. Check the list. The button shows how many pages will be captured, and below it is how many free captures you have left.
4. Click **Capture 23 pages** (with your number).

Some tabs are not ticked at first: pages you captured in the last day, a second tab with the same address, and addresses that look like a private link. You can tick them. Pages that WRL can't open are listed with the reason.

WRL takes 10 pages a minute for each account, so the extension sends them in groups. 100 pages take about 9 minutes to send. You can close the page and go on working, but keep Chrome open.

**Copy all links** copies one line for each page, with its address and its verification link. In a spreadsheet they become two columns.

## What is not captured

WRL opens each page itself, on its own servers. It doesn't use your browser, your logins or your cookies. This is what makes the record independent of you, and it has consequences:

- **Pages behind a login.** WRL sees what a visitor without an account sees, often a sign-in form.
- **What you changed on the page**, such as a filled-in form, an opened menu or a filter that is not in the address.
- **Pages in your own network** and on your computer, such as an intranet page, `localhost` or a file. The extension tells you before it sends anything.
- **Sites that block automated visitors.** The capture then fails with the reason. [Why captures fail](/limits/#why-captures-fail) has the details.

The page can also look different from the one in your browser, for example in another language or with a cookie notice.

### When a site refuses WRL

You have the page open already, so save it yourself: print it as a PDF or take a screenshot, and record the file under [Your files](https://api.webresourceledger.com/ui?from=docs#/records?page=) in the dashboard. The extension can't do that for you. WRL signs and timestamps the hash of the file, which shows that the file has not changed since. It doesn't show that the page looked like that, because WRL has not seen it. [What you can do instead](/limits/#what-you-can-do-instead) has the steps for a computer and a phone.

## Private links

Anyone who has the link to a capture can open it, and the capture contains the address of the page. Some addresses give access to something by themselves: a link to a shared file, a link that resets a password, or an address with a session token.

If an address looks like that, the extension names the part it noticed and asks before it sends anything. It can't recognize every private link, so look at the address yourself when a page is not meant for everyone.

## Qualified timestamps

In the settings of the extension you can choose whether captures get a qualified timestamp (eIDAS): as set in your WRL account, always, or never. The first 50 each month are free, then they cost €0.10 each. [Legal Evidence](/legal-evidence/) explains what a qualified timestamp adds.

## What the extension can see

| Permission | What it is for |
|---|---|
| The current tab, when you click the button, use the shortcut or right-click | The address of the page to capture |
| `api.webresourceledger.com` | Sending the addresses you capture, and signing in |
| The addresses of your tabs | Only for **Capture tabs of this window**. Chrome asks you the first time, and you can take it back in the settings of the extension. |

The extension never reads the content of a page. It has no analytics. Your key, your settings and the list of the last 200 captures stay in this browser and are not synced. **Clear this list** in the popup deletes the list, and your captures stay in your WRL account.

Chrome turns extensions off in Incognito windows. If you allow this one there, you can capture single pages and links, but not all tabs of the window. The pages you capture in Incognito are in the same list as the others.

## Remove it

Click **Disconnect** in the settings of the extension first, so that its key is revoked. Then click **Remove** on its card in `chrome://extensions` and delete the folder.
