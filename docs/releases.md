# Publishing a tested release

Open **Actions → Test and release → Run workflow**. Choose **main** and enter the exact version from package.json, for example `1.0.0`. Leaving the version blank only runs checks. A successful release creates a matching tag and publishes a GitHub Release visible to everyone with access to the repository. The workflow never changes repository visibility.

Alternatively, push a new version tag such as `v1.0.0` at the intended commit. The tag must match the package version. Use one method per version. Never move a published tag. For future versions update package.json and package-lock.json together, for example with `npm version patch --no-git-tag-version`, and commit the change first.

## What the workflow enforces

1. A read-only job checks versions, installs locked npm dependencies, runs the rules and worker tests with minimum coverage thresholds and builds a portable ZIP. It checks the archive contents against the source and records the SHA-256 digest.
2. Two separate jobs download that exact artifact on Windows and Linux. The macOS job is [paused](https://github.com/aaronkor/redact/issues/3) because GitHub often assigns it no runner. They verify the checksum and open the extracted local HTML in offline Chromium. The tests include two synthetic 100-page PDFs covering searchable pages and English scans and independent verification of the saved documents.
3. Only a matching tag push or an explicit manual release can enter the publishing job. Only that job receives write permission. It verifies the tested artifact against the original digest and publishes the ZIP and checksum without rebuilding. It also signs an attestation that links the ZIP to the source commit and workflow. Normal pushes to main and pull requests only test.

If any check fails, inspect the failed job and fix the cause. Rerun the workflow for a transient failure. For changed source use a new commit and, if a tag already exists, a new version. If publication fails after a draft was created, inspect the draft and its assets before retrying.

## Before making the repository public

Review repository history, workflow logs, issues, release notes and any existing assets for sensitive content. Check source availability and required notices for every bundled dependency, especially the matching MuPDF engine source. Test representative synthetic documents manually in supported browsers. Continuous integration cannot certify the application for confidential disclosures.

To build locally, follow [CONTRIBUTING.md](../CONTRIBUTING.md). To check a downloaded file in PowerShell, run `Get-FileHash .\\redact-1.0.0.zip -Algorithm SHA256` and compare the result with the adjacent checksum. Substitute the downloaded version. The checksum detects damage but does not authenticate the publisher. For releases after 1.3.0, `gh attestation verify redact-1.3.1.zip --repo aaronkor/redact` checks that this repository's workflow built the file.
