"""Updates library.dat, the free Domestique workouts that come with Aero.

Run `python workouts/update.py`, or give it an archive that you downloaded. It only
reads the workout files. It never extracts or runs anything from the archive.
"""

import gzip
import io
import json
import sys
import zipfile
from pathlib import Path, PurePosixPath
from urllib.request import urlopen
from xml.etree import ElementTree as ET

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from catalog import parse_zwo  # noqa: E402

ARCHIVE = "https://codeload.github.com/platypus45/domestique/zip/refs/heads/clean-main"
LIBRARY = Path(__file__).with_name("library.dat")


def read_archive(data):
    """The cycling workouts as [file, name, description, blocks], and how many aren't."""
    rows = []
    skipped = 0
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        for f in archive.infolist():
            path = PurePosixPath(f.filename)
            if path.suffix.lower() != ".zwo" or path.parts[1:3] != ("src", "workouts"):
                continue
            if f.file_size > 500000 or len(rows) + skipped >= 10000:
                raise ValueError("Archive exceeds limits")
            key = "/".join(path.parts[3:])
            try:
                row = parse_zwo(archive.read(f), key)
                rows.append([key, row["name"], row["description"], row["blocks"]])
            except (ET.ParseError, TypeError, ValueError, KeyError, OverflowError):
                skipped += 1
        if not rows:
            raise ValueError("No compatible cycling workouts")
        return rows, skipped, archive.comment.decode()[:12]


def merge(rows, before):
    """Keeps workouts that Domestique dropped, because plans may still hold them."""
    new = {row[0] for row in rows}
    kept = [row for row in before if row[0] not in new]
    return sorted(rows + kept), len(kept)


def pack(rows):
    text = json.dumps(rows, ensure_ascii=False, separators=(",", ":"))
    return gzip.compress(text.encode(), 9, mtime=0)


def unpack(data):
    return json.loads(gzip.decompress(data))


def main():
    if len(sys.argv) > 1:
        data = Path(sys.argv[1]).read_bytes()
    else:
        with urlopen(ARCHIVE, timeout=60) as response:
            data = response.read()
    rows, skipped, revision = read_archive(data)
    before = unpack(LIBRARY.read_bytes()) if LIBRARY.exists() else []
    rows, kept = merge(rows, before)
    LIBRARY.write_bytes(pack(rows))
    print(f"{len(rows)} workouts from {revision}, {skipped} skipped, {kept} kept from before")


if __name__ == "__main__":
    main()
