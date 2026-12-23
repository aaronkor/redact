# Hosting redact as a website

The website is the same single HTML file as the download. A visitor's browser fetches it once and then does all the work locally. The page's content security policy blocks background requests, and no analytics, service worker or server code is included.

The host still delivers the page, so it can see each visitor's IP address and request time. It never receives the PDF, rules or search terms. A visitor must also trust the site on every visit, because whoever controls the hosting or the repository can change the page. Recommend the downloaded release for highly sensitive files.

## Vercel

1. In Vercel, import the GitHub repository. `vercel.json` sets the build, the output folder and the security headers, so keep the detected settings. The `Connection-Allowlist` header stops the page from contacting or opening any address except this project on GitHub. It works from Chrome 152. If you host a fork, change its addresses.
2. Add no environment variables. Leave Web Analytics, Speed Insights and the Vercel Toolbar off.
3. Deploy, then run the check below against the live address.

Vercel publishes each push to `main`, before the GitHub checks finish. Merge only pull requests whose checks have passed. The home screen shows the version and commit, and its source link opens that exact commit.

## Check a deployment

Run `python tests/web_test.py https://your-address` after installing the test tools in [CONTRIBUTING.md](../CONTRIBUTING.md). It loads the page, cuts the network, then runs the sample through OCR, redaction and saving. It fails if the page makes any other request, can be framed by another site or lacks the expected headers. Without an address it tests `dist/web` locally with the headers from `vercel.json`.
