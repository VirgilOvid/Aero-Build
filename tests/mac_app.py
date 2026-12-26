"""Check a packaged Mac app for a chip that this Mac may not have, without starting it."""

import argparse
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from package_app import mac_programs

# README.md promises macOS 12.
OLDEST = 12


def run(*command):
    done = subprocess.run(command, capture_output=True, text=True, check=False)
    return done.returncode, done.stdout + done.stderr


def problems(path, chips, chip):
    if chip not in chips:
        yield f"is only for {' and '.join(chips)}"
        return
    # Apple chips run nothing unsigned.
    code, text = run(
        "codesign", "--verify", "--strict", "--architecture", chip, str(path)
    )
    if code:
        yield "has no valid signature: " + text.strip()
    _, text = run("vtool", "-arch", chip, "-show-build", str(path))
    versions = re.findall(r"^\s*(?:minos|version) (\d+)", text, re.MULTILINE)
    if not versions or int(versions[0]) > OLDEST:
        yield f"needs macOS {versions}"
    # A library lists its own name first.
    _, own = run("otool", "-arch", chip, "-D", str(path))
    _, text = run("otool", "-arch", chip, "-L", str(path))
    for library in re.findall(r"^\t(\S+)", text, re.MULTILINE):
        if library in own.splitlines()[1:]:
            continue
        if not library.startswith(("@", "/usr/lib/", "/System/Library/")):
            yield "needs a library of the computer that made it: " + library


def check(app, chip):
    found, bad = 0, []
    for path, chips in mac_programs(app):
        found += 1
        bad.extend(f"{path.relative_to(app)} {p}" for p in problems(path, chips, chip))
    for name in ("Contents/MacOS/Aero", "Contents/Resources/app/service/AeroService"):
        if not (app / name).is_file():
            bad.append(name + " is missing")
    code, text = run("codesign", "--verify", "--deep", "--strict", str(app))
    if code:
        bad.append("The app's signature is not valid: " + text.strip())
    if found < 50:
        bad.append(f"Only {found} programs and libraries")
    if bad:
        raise SystemExit("\n".join(bad))
    print(
        f"{app.name}: {found} programs and libraries for {chip}, signed, for macOS {OLDEST}."
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("app", type=Path)
    parser.add_argument("chip", choices=["arm64", "x86_64"])
    args = parser.parse_args()
    check(args.app, args.chip)
