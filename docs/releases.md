# Preparing a GitHub release

The build and test commands do not publish anything. A private repository restricts access to its releases. Changing repository visibility also exposes repository history. Review that history and any issues, workflows and drafts before making the project public.

1. Update the version in package.json and package-lock.json together. Use a clean checkout of the intended commit on main. Confirm that the release tag and assets do not already exist.
2. Run the [development and browser checks](../CONTRIBUTING.md). Smoke-test an extracted build from a local folder on Windows with current Edge. Verify both appearance and text with an independent PDF reader. Document any untested environments.
3. Run `npm run package`. This creates a ZIP and its SHA-256 checksum under `dist`. Inspect the contents, test the embedded sample offline and verify that all inputs are public-safe. Review AGPL source availability for the bundled dependency versions.
4. To prepare a draft with the GitHub CLI, run these commands in PowerShell with a GitHub account authorised to manage releases.

```powershell
$version = (Get-Content -Raw package.json | ConvertFrom-Json).version
$commit = git rev-parse HEAD
gh release create "v$version" "dist/redact-$version.zip" "dist/redact-$version.zip.sha256" --repo aaronkor/redact --target $commit --title "redact $version" --draft --generate-notes
```

For the first release, replace the generated notes if needed. Include installation instructions, known limitations, the tested platforms and a link to matching source. Review the draft in GitHub Releases and publish when ready. Publishing the draft and changing repository visibility are separate decisions.

Users can compare the checksum with the download using PowerShell.

```powershell
Get-FileHash .\redact-1.0.0.zip -Algorithm SHA256
```

Substitute the downloaded version. A matching checksum detects a damaged download. It does not authenticate the publisher.
