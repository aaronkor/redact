# Security and privacy

## Reporting a problem

If a mark fails to remove content, stop sharing the affected output. Use GitHub's private vulnerability reporting feature if enabled on this repository. Otherwise open an issue requesting a private contact channel without posting the vulnerability details. Never post private files, sensitive terms, identifying screenshots or real-world redaction failures. Use a minimal fictional reproduction.

## Before sharing a file

- Work on an authorised copy in a protected local folder. Check where the browser saves downloads. PDFs and rule exports are unencrypted.
- Use a trusted browser profile. Extensions, enhanced spellcheck, translation tools, cloud assistants, backups, the clipboard and sync clients can access data outside the application's control.
- Treat all selectable text as disclosed, including invisible text. Check each page visually, inspect its search layer and compare with the original. A successful check only covers the selected rules and boxes.
- Saving work is optional and off by default. The saved rules contain private terms, so they are encrypted with your passphrase in the browser's local storage. In Chromium, other local HTML files can read the storage of the downloaded app, and anyone with access to the browser profile can copy the encrypted record and try passphrases against it. Use a long one. **Forget everything** deletes the record, but the browser can leave encrypted traces on disk for a while. Do not turn on saving on a shared or untrusted device.
- On a hosted copy, whoever controls the site could change the page and read a passphrase typed into it.
- Inspect the saved file in a second local reader. If you suspect a missed item, adjust the rules and rebuild. For high-risk cases follow your organisation's approved review procedure.
- On a hosted copy, the website delivers the page on each visit. The host sees your IP address but not your PDF. Whoever controls the site could change the page, so use a downloaded release for highly sensitive files.
- Avoid processing untrusted files. The app parses PDFs using bundled WebAssembly. Browser isolation and dependency updates matter.

The project has not been independently audited. No automated check can decide which information a recipient is permitted to receive.
