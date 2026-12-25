---
layout: layouts/doc.njk
title: Record a Chat Export
description: Sign and timestamp a chat export from Slack, Teams, WhatsApp and other apps, so anyone can check that it hasn't changed since. The file stays with you.
---

# Record a chat export

You have a chat you may need later, about a rent deposit, unpaid work or a threat. Most chat apps let you export it to a file. But a file on your computer can be changed at any time, so the other side can say you changed it.

With a file record you can show that the file hasn't changed since the day you recorded it. Your browser works out the SHA-256 hash of the export, a short fingerprint that changes when a single byte of the file does. It sends WRL the hash, and WRL signs it and has an independent timestamp authority confirm the time. The file and its name never leave your device.

## What a record shows

This is all a record says:

> An account holder gave WRL this SHA-256 hash. WRL signed it at this time, and an independent timestamp authority confirmed the time. A file that has this hash existed at that time and has not changed since.

It doesn't show who wrote the messages, where the file comes from, or whether the export is complete. It also doesn't show that nobody edited it before: someone can edit a chat export and then record it. The record is then a true record of a false file.

So export the chat and record the file on the same day, before there is a dispute if you can. Keep the phone or the account the chat came from, because that is where anyone who doubts the export will want to look.

## Export the chat

Each app has its own way, and each export leaves something out. The links go to the vendors' own instructions, which we last read on 24 December 2026.

### Slack

On the Free and Pro plans, workspace owners and admins can export the messages of public channels. On Business+, workspace owners can apply for an export with private channels and direct messages. [Export your workspace data](https://slack.com/help/articles/201658943-Export-your-workspace-data) has the steps for each plan.

You get a ZIP of JSON files. It has links to the files people shared, not the files themselves, and a link stops working when the file is deleted in Slack. Download the ones that matter and add them to the record. Edited and deleted messages are in the export only if your workspace's retention policy keeps them ([How to read Slack data exports](https://slack.com/help/articles/220556107-How-to-read-Slack-data-exports)).

### Microsoft Teams

At work, someone with eDiscovery permissions in Microsoft Purview [exports the search results](https://learn.microsoft.com/en-us/purview/edisc-search-export). Microsoft deletes a search export 14 days after it was made. Earlier versions of an edited message are preserved if the person was on hold ([Finding content in Microsoft Teams](https://learn.microsoft.com/en-us/purview/edisc-search-teams)).

In Teams for personal use, you can [export your chat history and media](https://support.microsoft.com/en-us/teams/personal/files-search/export-or-delete-your-data-in-microsoft-teams-personal) yourself. A community you were removed from can't be exported.

### Google Chat

With a personal account, you can [download your Google Chat data](https://support.google.com/chat/answer/10126829?hl=en): your messages and attachments from direct messages, group messages and spaces.

Messages from a work or school account are not in that export; ask your admin. An admin with Google Vault gets a ZIP with a PST or mbox file, and details for each message such as when the sender edited or deleted it ([Vault export contents](https://knowledge.workspace.google.com/vault/exports/vault-export-contents)).

### Zoom

For Team Chat, an account owner or admin runs the [Chat history report](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0061552). It needs a Pro, Business, Education or Enterprise account that stores messages in Zoom's cloud, with advanced chat encryption turned off.

The CSV report has text only. The HTML report comes with attachments, but leaves out files over 50 MB and stops adding files after 1 GB. "Download All" gives you a ZIP with a password. Record the ZIP as it is and keep the password with it. Zoom deletes the report after 30 days.

### Discord

You can [request your data](https://support.discord.com/hc/en-us/articles/360004027692-Requesting-a-Copy-of-your-Data) in User Settings under Data & Privacy. Discord sends a download link by email within 30 days, and the link works for 30 days.

The package has the messages you sent. What other people wrote is not in it, and neither are deleted messages. Stay away from programs that export whole chats with your own login: Discord [forbids automating a normal account](https://support.discord.com/hc/en-us/articles/115002192352-Automated-User-Accounts-Self-Bots) and can close it.

### WhatsApp

Open the chat and use Export chat. [WhatsApp's instructions](https://faq.whatsapp.com/1180414079177245/) have a tab for each phone and computer.

- **Android**: choose Include media or Without media. Include media adds the most recent media only.
- **iPhone and Mac**: choose all media, selected media or none. View once messages are left out.
- **WhatsApp Web**: media, view once messages and disappearing messages are left out.

The export is a text file. Anyone can change it in a text editor, so record it right away.

### Telegram

In Telegram Desktop, open a chat's "..." menu and choose Export chat history, or export everything under Settings, Export Telegram data. You get JSON or HTML files, with photos and other media if you want them ([Telegram's announcement](https://telegram.org/blog/export-and-more), from 2018).

An export is a folder. Pack it into a ZIP, and record the ZIP.

### SMS

On Android, the app SMS Backup & Restore writes your SMS and MMS to an XML file: phone numbers, times, text, and the attachments of an MMS unless you turned off media backup ([what is in the file](https://www.synctech.com.au/sms-backup-restore/fields-in-xml-backup-files/)). We have no instructions for the iPhone yet.

### Email

Save the message itself, as an `.eml` file, and not a PDF or a printout, which leaves out the message's headers. In Gmail, open the message and choose [Download message](https://support.google.com/mail/answer/9261412?hl=en) from the More menu. In the new Outlook, [Save as](https://support.microsoft.com/en-us/outlook/mail/save-an-outlook-message-as-a-eml-file-a-pdf-file-or-as-a-draft) is under More actions.

### Any other app

A record takes any file, so screenshots work too. Choose "Other" as the app. That also goes for an export from Workplace from Meta, which [closed in May 2026](https://www.meta.com/en-gb/workplace/).

## Create a record

### In the dashboard

1. Open [Chat exports](https://api.webresourceledger.com/ui?from=docs#/records) in the dashboard.
2. Choose the app and the export files: up to 20 files, 500 MB together.
3. Add a note if you like, such as "Rent dispute, flat 12". Only your account sees it, and it is not part of the signed record.
4. Click Create record, then Download record (ZIP).

The ZIP has your files, WRL's signature and the timestamp. Keep it somewhere safe, and keep the original export unchanged. WRL has no copy of your files and can't give them back.

WRL gets the hash, the size and the type of each file, the app and your note. The files in the ZIP are called `file-1.zip`, `file-2.html` and so on, because a file name can hold someone's name.

A record counts as one capture, whatever the number of files, so the free plan covers it ([Limits & Quotas](/limits/#file-records-and-quotas)). For a timestamp that EU law presumes to be accurate, set [Qualified Timestamps (eIDAS)](/legal-evidence/#eidas-qualified-electronic-timestamps) to Always.

### From the command line

You need an [API key](/authentication/) with the `capture` scope. This records one file:

```bash
FILE=slack-export.zip
curl -s https://api.webresourceledger.com/v1/records \
  -H "Authorization: Bearer $WRL_API_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"tool\": \"slack\", \"files\": [{
        \"sha256\": \"$(shasum -a 256 "$FILE" | cut -d' ' -f1)\",
        \"bytes\": $(wc -c < "$FILE" | tr -d ' '),
        \"extension\": \"zip\"}]}"
```

The answer has the record's `id`. With it, get the signature files and add your file to them:

```bash
ID=rec_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6
curl -s -o record.zip -H "Authorization: Bearer $WRL_API_KEY" \
  https://api.webresourceledger.com/v1/records/$ID/bundle
mkdir -p original
cp "$FILE" original/file-1.zip
zip -0 record.zip original/file-1.zip
```

The [API reference](/api-reference/#createFileRecord) has all fields. AI agents can do the same with the [`create_file_record`](/mcp/#create-file-record) tool.

## Check a record

Anyone who has the ZIP can check it on their own computer, without an account. It takes Node.js 20 or later:

```bash
npx @w-r-l/verify@latest record.zip --origin https://api.webresourceledger.com
```

```
Verified  record.zip

  File integrity        pass
  Bundle integrity      pass
  Digital signature     pass
  Time verification     pass
  Timestamp chain       pass

  App       Telegram (stated by the account holder)
  File      original/file-1.zip (232 bytes)
  Signed    2026-12-24T14:48:26.423Z
  TSA       DigiCert SHA256 RSA4096 Timestamp Responder 2026 1 at 2026-12-24T14:48:26.000Z
  Key       ab487612 (from api.webresourceledger.com)
  Hash      sha256:2c1d9f87932f0001...

Verdict: All 5 checks passed. These files have not changed since WRL signed their hashes on 2026-12-24. WRL did not receive the files and did not check where they come from.
```

If one byte of a file is different, "File integrity" fails. [Verification](/verification/) explains the other checks.

## What to give to whom

Give the whole ZIP to someone who may read the chat, such as your lawyer. It has your files in it, so whoever gets it can read the messages.

If someone only needs to know the date, or shouldn't see the messages yet, send them the signature files. In the dashboard they are next to each record under Your records. They show the time, the app, and the size and hash of each file, but no messages, no file names and not your note. The check needs one more option, and says in its output that the files were not checked:

```bash
npx @w-r-l/verify@latest signature-files.zip --without-files --origin https://api.webresourceledger.com
```

When they get the export later, they put it into that ZIP as `original/file-1.zip`, or whatever path the output shows, and leave out `--without-files`.

US courts have a rule for copies that are identified by their hash, [Rule 902(14)](https://www.law.cornell.edu/rules/fre/rule_902) of the Federal Rules of Evidence. A hash record can support such a certification. It does not replace the qualified person who signs one. This is general information, not legal advice.

## Other people's data

Chats contain other people's personal data. Make sure you are allowed to export and keep them. At work, ask your data protection officer, and in Germany also the works council.

You can delete a record from WRL at any time. A ZIP you downloaded before can still be checked.

## Tell us what is missing

Do you need WRL to fetch messages from Slack or Teams? Write to [hello@webresourceledger.com](mailto:hello@webresourceledger.com) and tell us which tool and why.
