"""Build the source archive from the committed release and hash its artifacts."""

import hashlib
import json
import subprocess
from pathlib import Path
from zipfile import ZipFile


def main():
    version = json.loads(Path("package.json").read_text(encoding="utf8"))["version"]
    root = Path("release") / ("v" + version)
    root.mkdir(parents=True, exist_ok=True)
    if subprocess.run(
        ["git", "diff", "--quiet", "HEAD", "--", "."], check=False
    ).returncode:
        raise SystemExit("Commit the release before exporting the source archive.")
    dest = root / "Aero-source.zip"
    subprocess.run(
        [
            "git",
            "archive",
            "--format=zip",
            "--prefix=Aero/",
            "-o",
            str(dest),
            "HEAD",
            "--",
            ".",
        ],
        check=True,
    )
    with ZipFile(dest) as archive:
        if damaged := archive.testzip():
            raise SystemExit(f"Invalid ZIP entry: {damaged}")
    artifacts = (
        "Aero-Linux-x64.tar.gz",
        "Aero-Linux-x64.deb",
        "Aero-Windows-x64.zip",
        "Aero-Setup-x64.exe",
        *(f"Aero-Mac-{arch}.{kind}" for arch in ("arm64", "x64") for kind in ("dmg", "zip")),
        dest.name,
        f"Aero-v{version}.bundle",
    )
    with (root / "SHA256SUMS").open("w", encoding="ascii", newline="\n") as output:
        for name in artifacts:
            path = root / name
            if path.is_file():
                with path.open("rb") as source:
                    print(
                        hashlib.file_digest(source, "sha256").hexdigest(),
                        name,
                        sep="  ",
                        file=output,
                    )
    print(dest)


if __name__ == "__main__":
    main()
