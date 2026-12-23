"""Create a portable build and checksum. Never scan user directories for files."""
# SPDX-License-Identifier: AGPL-3.0-or-later
import hashlib
import json
from pathlib import Path
import re
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parents[1]
version = json.loads((root / "package.json").read_text(encoding="utf-8"))["version"]
if not re.fullmatch(r"\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?", version):
    raise ValueError("Expected a release version in package.json")
app = root / "dist/redact.html"
if f"redact {version} · AGPL" not in app.read_text(encoding="utf-8"):
    raise ValueError("Build the current version before packaging")

# Include only reviewed inputs, even when untracked documents are present.
files = {
    "redact.html": app,
    "START HERE.txt": root / "START HERE.txt",
    "Agent prompt.txt": root / "src/prompt.txt",
    "sample-rules.json": root / "sample-rules.json",
    "rules.schema.json": root / "rules.schema.json",
    "LICENSE": root / "LICENSE",
}
for path in """
README.md CONTRIBUTING.md SECURITY.md THIRD_PARTY.md LICENSE package.json package-lock.json
build.mjs scripts/package_release.py docs/architecture.md docs/releases.md docs/hosting.md vercel.json
src/font.js src/ocr.js src/index.html src/prompt.txt src/rules.js src/sample.pdf
src/style.css src/ui.js src/vault.js src/worker.js tests/requirements.txt tests/font.py
tests/sample.py tests/browser_test.py tests/verify.py tests/rules.test.mjs
tests/worker.test.mjs tests/visibility.test.mjs tests/wrapped.test.mjs tests/kept.test.mjs tests/vault.test.mjs tests/ocr.test.mjs tests/check_archive.py tests/web_test.py
rules.schema.json sample-rules.json
""".split() + ["START HERE.txt"]:
    files["source/" + path] = root / path
for path in ["LICENSE", "package.json", "dist/mupdf.js", "dist/mupdf-wasm.js"]:
    files["source/upstream/mupdf/" + path] = root / "node_modules/mupdf" / path
files["source/upstream/tesseract-core-LICENSE"] = root / "node_modules/tesseract.js-core/LICENSE"
files["source/upstream/english-package.json"] = root / "node_modules/@tesseract.js-data/eng/package.json"
files["source/upstream/esbuild-LICENSE.md"] = root / "node_modules/esbuild/LICENSE.md"

archive = app.with_name(f"redact-{version}.zip")
with ZipFile(archive, "w") as z:
    for name, path in sorted(files.items()):
        if path.is_symlink() or not path.resolve().is_relative_to(root):
            raise ValueError(f"Unexpected input path for {name}")
        info = ZipInfo(name)
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        z.writestr(info, path.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)

with ZipFile(archive) as z:
    if z.testzip() or z.read("redact.html") != app.read_bytes():
        raise ValueError("Release verification failed")
digest = hashlib.sha256(archive.read_bytes()).hexdigest()
archive.with_suffix(".zip.sha256").write_bytes(f"{digest}  {archive.name}\n".encode())
print(archive.name, digest)
