# redact

Redact PDFs offline in your browser. Mark repeated names and numbers with reusable rules, draw over signatures or images, then inspect the rebuilt pages and search text before saving.

The app runs from one HTML file, either downloaded or [hosted as a website](docs/hosting.md). It has no backend, analytics, cloud API or account requirement. Your document stays in the browser. No AI service is required.

## Try it

1. Download the versioned ZIP from [GitHub Releases](https://github.com/aaronkor/redact/releases) when available, or build it below.
2. Extract the ZIP into a local folder and open **redact.html** in current Edge or Chrome.
3. Choose **Try a sample**. Import [sample-rules.json](sample-rules.json) via **JSON** to see ten marks across two fictional pages.
4. Choose **Build review copy**. Check both the page image and the extracted text. Search for “Casey Reed” and “inspection notes”. Only the latter should remain.

Read the [Desktop quick start](START%20HERE.txt) before opening sensitive files.

## Save selected pages

Choose **Pages to include → Custom**. Enter original PDF page numbers, counting from 1. For example, `2, 5-7, 11-12` saves six pages. Ranges include both ends. Overlaps and repeated numbers appear once, in original document order. An empty, reversed or out-of-bounds selection blocks the build.

The editor shows the whole original. For scans, **Run English OCR → Selected pages still to recognise** processes just the included pages that need OCR. Add redactions as usual or explicitly confirm a copy without marks. Choose **Build review copy** and check the original page numbers before building. In review, navigation and search use the new numbering. The status bar also shows the original page. Review the images and searchable text before saving. Even a copy without marks is rebuilt from page images. Page selection resets when the file closes and stays separate from rules JSON.

## Scanned documents

Open your file, select **Run English OCR**, choose which pages to recognise and click **Run OCR**. The English model runs locally, one page at a time. Use **Check OCR text** to compare the recognition with the actual page. Enter terms or import rules, then draw boxes over any missed content. A match inside a recognised word marks the full word. The app recognises marked pages again after blackening the pixels, so their new search text comes from the redacted image.

Use printed English pages. OCR corrects uneven light and pages scanned sideways or upside down, and dotted boxes show words it was unsure of. Blur, low resolution, handwriting, tables and unusual layouts can produce incorrect words and coordinates. Large scans may need several minutes or exceed browser memory. Keep the tab open until you finish reviewing and saving. The OCR engine requires WebAssembly SIMD support.

## Keep something a rule found

Click a detected mark to keep that one spot visible. It gets a dashed outline, and other matches of the same text stay marked. The side panel counts what you kept, you confirm the list before building, and the final check allows only those spots. Click the spot again to redact it.

## Remember your work

Saving is off by default. **Turn on saving** asks for a passphrase and keeps your rules, boxes and page choices for each file in this browser, encrypted. The PDF and its name are never saved. Unlock the saved work and open the same PDF to continue. A forgotten passphrase cannot be recovered. **Forget everything** deletes it. See [security and privacy](SECURITY.md) for the limits.

## What it preserves

The app writes redactions into losslessly compressed page images and builds a new searchable text layer from eligible unmarked words. It checks the marked pixels in the output and searches the reconstructed text for outstanding rule matches. This preserves the visible layout of ordinary documents. Text selection, search coverage and print sharpness can change. Original links, bookmarks, annotations, attachments, tags and signatures do not carry over.

**Review every page before sharing.** This project is a prototype without independent security certification. Rules can miss text, particularly in scans, images, hidden layers and complex layouts. Check images manually, inspect the text layer and omit it on doubtful pages. Use an approved process for regulated disclosures. See [security and privacy](SECURITY.md) and [how the engine works](docs/architecture.md).

## Reusable rules

Use the checkboxes or enter terms locally. You can also give the [generic prompt](src/prompt.txt) and [JSON schema](rules.schema.json) to any AI assistant to generate a profile. Keep real documents, identifying details and private rules out of cloud chats.

```json
{
  "version": 1,
  "patterns": ["email", "phone"],
  "terms": ["Casey Reed"],
  "areas": [{"page": "all", "box": [0, 0.92, 1, 1]}]
}
```

This example marks common email addresses and phone numbers, a fictional name and the bottom 8% of each page. Coordinates use fractions of the displayed page measured from its top left. Loading JSON replaces current rules and boxes. Saved rules are plaintext.

## Build from source

Use Node.js 22 or newer and npm. Downloading dependencies requires registry access or a local cache. The built app runs offline.

```sh
npm ci --ignore-scripts
npm test
npm run build
```

Open `dist/redact.html` locally. To prepare a versioned ZIP and SHA-256 checksum, install Python 3.10+ and run `npm run package`. See [contributing](CONTRIBUTING.md) for the offline browser tests and [release instructions](docs/releases.md) for publishing a tested version with GitHub Actions.

## Licence

[GNU Affero General Public License v3.0 or later](LICENSE). The application uses MuPDF.js by Artifex Software, Inc. and Tesseract.js-core with bundled English data. See [third-party notices](THIRD_PARTY.md). See [dependency and source information](docs/architecture.md#source-and-licence). The npm package is marked private to avoid accidental registry publication. This setting has no bearing on the licence or GitHub visibility.
