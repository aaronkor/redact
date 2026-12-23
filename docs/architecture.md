# How redact works

## Components

- `src/rules.js` validates a closed JSON format. It matches literal terms and a small list of built-in patterns. It accepts no arbitrary regex or code. The UI rejects duplicate keys. The schema and agent prompt in the distribution describe the contract.
- `src/ui.js` uses a dedicated worker and handles page display, marking, private JSON, review and saving. No network APIs are needed for processing. The page prohibits outgoing fetches with a content security policy. No service worker, external resources, storage APIs or upload endpoints are used. Browser and OS facilities remain outside this boundary.
- `src/worker.js` opens a PDF with document JavaScript disabled. It indexes the displayed page contents without annotation appearances and uses the same glyph positions for matching and preview. Unapplied redactions, forms and encryption are grounds for stopping. It cannot recognise every special or malformed PDF.
- For output the app creates a new PDF. It blackens the RGB pixels in the approved rectangles before lossless compression. It never grafts the original pages, fonts, images, metadata or PDF objects into the new document. A text-only display list identifies painted glyphs. The app then renders the page twice with the text in opposite colours. A pixel that changes belongs to the text painted there last, so a glyph under a later box, image or label owns no pixels. A glyph is kept if at least 60% of its ink is visible and contrasts with the page rendered without text. Words that fail are omitted and the review names their pages. Heavily overlapping text that cannot be checked is also omitted. Whole words with boxes touching marks are omitted. Text uses a generated metric font, text rendering mode 3 and a Unicode map populated from eligible words.
- The app reopens the saved bytes, verifies page count and the black areas in the decoded image streams, and reapplies the text and pattern rules to the extracted search layer. A user can keep single detected spots visible. A spot is a stretch of overlapping matches, identified by its page, text position and exact text, so the choice lapses if the rules or the recognised text change it. The worker refuses to build until the number of kept spots is confirmed. In the check, a match passes only if every letter sits where a kept letter was written. The same text anywhere else still stops the build. The displayed final review uses these bytes. No report containing the original values is created.

## Page selection

Both the UI and worker parse the custom page list with the same validator. Only the explicit all-pages mode uses a null range. The worker builds the unique, sorted source indices directly into a fresh document. Excluded pages contribute no image streams, text or font mappings. Rule areas, OCR and search omissions use source indices. The worker returns the mapping to the UI so review uses sequential output positions and can return to the correct original page. Extracts with zero marks require custom selection and a separate confirmation. Opening and rule matching still process the full source locally.

## Offline English OCR

The build embeds Tesseract.js-core 6.1.2 and compressed English trained data. The dedicated PDF worker initialises OCR on request. It renders each selected page as grayscale, up to 252 dpi and eight million pixels. Tesseract returns word boxes, confidence estimates and reading order. The app converts the coordinates to PDF points and maps each character to its full word box. When the light across a page varies by more than a quarter, the app also reads a version divided by the local brightness and keeps the reading with more confident words. If at most half of the words are confident, it tries the page in quarter turns. A reading from a turned page keeps its direction, and its boxes are converted back to the page. Words scoring below 75 contribute to a warning and are outlined in the editor. Higher scores do not guarantee accuracy.

After masking, an OCR page with marks is recognised again in the same direction using its redacted RGB image converted to grayscale. The search layer omits any word touching a padded mark. Unmarked OCR pages reuse their initial recognition. Opting out of the search layer skips the second pass and removes all selectable text for that page. No browser storage, remote language downloads or external OCR service are used.

## Limitations

Heuristics can overmatch and miss items. Matching depends on the source text encoding and extraction order. An incorrect Unicode map, complex clipping, layers, white text, previously covered content or glyphs overprinted in the same colour can mislead visibility tests. Searchable text is data disclosed to the recipient even when invisible. Inspect it, omit it on doubtful pages or use a dedicated approved tool. A visual inspection of all pages is essential, including scans and signatures. OCR is for upright printed English only. There is no semantic detection. Manual boxes remove only the pixels they cover. Original annotations are omitted and can change appearances. There is no guarantee of complete sanitisation. Use the application only on trusted files. A managed endpoint and appropriate handling of browser caches, memory and downloaded files are the user's responsibility.

## Source and licence

This application is distributed under the GNU Affero General Public License, version 3 or later, without warranty. See LICENSE. MuPDF and MuPDF.js are copyright Artifex Software, Inc. The package lock specifies the exact upstream npm distribution including its integrity value. Build-time integration in build.mjs preserves non-BMP text code points, retains shade callback references and uses an embedded WebAssembly binary in a classic worker. The WebAssembly binary is the unmodified file provided by the upstream mupdf package. The PDF engine is under AGPL v3 or later with alternative commercial licensing from Artifex.

- [Upstream JavaScript package and distribution](https://www.npmjs.com/package/mupdf/v/1.28.6)
- [Corresponding MuPDF C sources and WebAssembly build scripts](https://github.com/ArtifexSoftware/mupdf/tree/1.28.6)
- [MuPDF release archives](https://mupdf.com/releases)
- [Artifex licensing](https://artifex.com/licensing/)

The project source, build scripts, generated assets, test code and dependency notices accompany the HTML. Keep them together for redistribution and meet the applicable source obligations.
