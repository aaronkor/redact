# Contributing to redact

Please use synthetic examples for all reports, tests and screenshots. Do not upload real documents or private rules, even to a private fork. Report disclosure risks using [SECURITY.md](SECURITY.md).

## Development

Work from the repository root with Node.js 24 (the CI version) or a recent Node.js 22 release. Run `npm ci --ignore-scripts`, `npm test` and `npm run build`. The demo PDF and search font are tracked inputs. Generated downloads and test files belong in ignored directories. The test fixture generator leaves the embedded demo unchanged.

## Offline browser and PDF tests

Use Python 3.12 in a virtual environment. On Linux, install Poppler so that `pdftotext` is on your PATH. On Linux, Playwright may also require browser system libraries.

```sh
python -m pip install -r tests/requirements.txt
python -m playwright install chromium
npm run package
python tests/check_archive.py
python tests/sample.py
python tests/browser_test.py --package
python tests/verify.py
```

Set `CHROMIUM_PATH` to use an existing Chromium executable. Where managed policies prevent file navigation, pass `--memory` to the browser test to exercise the built HTML in memory. This does not test double-click launch. The test uses an offline browser context. It verifies the sample workflow, manual boxes, validation, excluded inputs and two synthetic 100-page documents (searchable and image-only). The independent checks use PDFium and pypdf on all platforms, plus Poppler on Linux to inspect text, page counts, image pixels and PDF structure. Test outputs are written to `tmp/pdfs`.

## Coverage and release checks

The Node suite measures the first-party rules, OCR and PDF worker modules with V8. It requires at least 95% line coverage, 90% function coverage and 80% branch coverage in aggregate. This metric excludes UI code, dependencies, test scripts and generated assets. The browser suite tests UI behaviour separately on three operating systems. It checks the actual release archive, JSON import and export, malformed input, manual and repeated areas, consent before saving, excluded search layers, network requests and cross-document state.

See [release instructions](docs/releases.md) for how the jobs gate publication.

## Changes

Keep runtime dependencies local and avoid logging document content. Test privacy-sensitive changes with examples covering both text that must disappear and text that should remain searchable. Include reproduction steps and the browsers you tested in your pull request. Contributions use the project's AGPL-3.0-or-later licence.
