"""Build portable, self-contained release zips with only the listed notices and docs."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist" / "packages"
VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
TARGETS = [
    f"{system}-{arch}"
    for system in ("darwin", "linux", "windows")
    for arch in ("amd64", "arm64")
]
FILES = [
    "LICENSE",
    "README.md",
    "README.zh-CN.md",
    "THIRD_PARTY.md",
    "CONTRIBUTING.md",
    "docs/release.md",
    "demo/orbit.webm",
    "docs/studio.png",
    "docs/operations.md",
    "notices/bbolt.txt",
    "notices/go.txt",
    "notices/go-patents.txt",
    "notices/x-sys.txt",
    "demo/FRAMEGLINT-LICENSE.txt",
    "demo/SOURCE.md",
]


def package(target):
    system, arch = target.split("-")
    env = dict(os.environ, GOOS=system, GOARCH=arch, CGO_ENABLED="0")
    name = "frameparley" + (".exe" if system == "windows" else "")
    prefix = f"frameparley-{VERSION}-{target}"
    dest = DIST / f"{prefix}.zip"
    with tempfile.TemporaryDirectory() as temp:
        binary = Path(temp) / name
        subprocess.run(
            ["go", "build", "-mod=readonly", "-buildvcs=false", "-trimpath",
             "-ldflags=-s -w", "-o", binary, "."],
            env=env, cwd=ROOT, check=True,
        )
        with zipfile.ZipFile(dest, "w") as archive:
            for path in [name, *FILES]:
                entry = zipfile.ZipInfo(f"{prefix}/{path}")
                entry.create_system = 3
                entry.external_attr = (0o100755 if path == name else 0o100644) << 16
                content = binary if path == name else ROOT / path
                archive.writestr(entry, content.read_bytes(), zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(dest) as archive:
        if archive.testzip():
            raise RuntimeError(f"Invalid archive {dest}")
    return f"{hashlib.sha256(dest.read_bytes()).hexdigest()}  {dest.name}"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", choices=TARGETS, help="default: all six targets")
    selected = parser.parse_args().target
    DIST.mkdir(parents=True, exist_ok=True)
    lines = [package(t) for t in ([selected] if selected else TARGETS)]
    print(*lines, sep="\n")
    if not selected:
        (DIST / "SHA256SUMS").write_bytes(("\n".join(lines) + "\n").encode("ascii"))
