"""Validate the download before opening its exact HTML in browser tests."""
import hashlib
import json
from pathlib import Path
import re
from zipfile import ZipFile

def validate(folder, target):
    archives = list(folder.glob("*.zip"))
    if len(archives) != 1:
        raise ValueError("Expected one release ZIP")
    archive = archives[0]
    version = json.loads(Path("package.json").read_text(encoding="utf-8"))["version"]
    assert archive.name == f"redact-{version}.zip"
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    assert archive.with_suffix(".zip.sha256").read_bytes() == f"{digest}  {archive.name}\n".encode()
    with ZipFile(archive) as z:
        names = z.namelist()
        assert z.testzip() is None and len(set(names)) == len(names)
        public = {"redact.html","START HERE.txt","sample-rules.json","rules.schema.json","Agent prompt.txt","LICENSE"}
        assert {n for n in names if not n.startswith("source/")} == public
        for name in names:
            assert re.fullmatch(r"[a-zA-Z0-9_. /-]+", name) and ".." not in name
            if name.startswith("source/upstream/"):
                assert name in {
                    "source/upstream/esbuild-LICENSE.md","source/upstream/mupdf/LICENSE",
                    "source/upstream/mupdf/package.json","source/upstream/mupdf/dist/mupdf.js",
                    "source/upstream/mupdf/dist/mupdf-wasm.js"
                }
            elif name != "redact.html":
                original = name.removeprefix("source/")
                if name == "Agent prompt.txt":
                    original = "src/prompt.txt"
                assert z.read(name) == Path(original).read_bytes(), name
        assert [n for n in names if n.lower().endswith('.pdf')] == ["source/src/sample.pdf"]
        for path in [*Path("src").glob("*"),*Path("tests").glob("*.py"),
                     *Path("tests").glob("*.mjs"),Path("package-lock.json"),Path("build.mjs"),
                     Path("scripts/package_release.py"),Path("LICENSE")]:
            assert "source/" + path.as_posix() in names, path
        html = z.read("redact.html")
        assert f"redact {version} · AGPL".encode() in html
        assert b"connect-src 'none'" in html and b"%%ENGINE%%" not in html
        assert b'<script src=' not in html
        target.mkdir(parents=True,exist_ok=True)
        (target / "redact.html").write_bytes(html)
    print("Verified",archive.name,digest)

if __name__ == "__main__":
    validate(Path("dist"), Path("tmp/Release build"))
