"""Build a self-contained desktop directory and archive on Linux or Windows.

On a Mac this makes the app's own files. packaging/installer.mjs puts them in a .app."""

import argparse
import hashlib
import importlib.metadata
import json
import os
import platform
import shutil
import subprocess
import sys
import tarfile
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

PACKAGE = json.loads(Path("package.json").read_text())
RELEASE = Path("release") / ("v" + PACKAGE["version"])
# The official build. It has the code for both kinds of Mac.
SDL_MAC = (
    "3.4.22",
    "9f5e89a9280b25ed82fc74f647d56fc75e5aac10da3e79851db43c9725365231",
)
MAC = sys.platform == "darwin"
MODULES = [
    "account",
    "aero",
    "ant",
    "calibration",
    "catalog",
    "coaching",
    "diagnostics",
    "htpc",
    "inputs",
    "sensors",
    "storage",
    "sync",
    "trainer",
]


def sdl_for_mac():
    """Gamepads need SDL, which macOS doesn't have."""
    version, checksum = SDL_MAC
    out = Path("build/sdl")
    image, library = out / f"SDL3-{version}.dmg", out / "libSDL3.dylib"
    out.mkdir(parents=True, exist_ok=True)
    url = "https://github.com/libsdl-org/SDL/releases/download/"
    url += f"release-{version}/{image.name}"
    if not image.is_file():
        subprocess.run(
            ["curl", "-fsSL", "--retry", "3", "-o", str(image), url], check=True
        )
    with image.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != checksum:
            raise SystemExit("Unexpected SDL checksum")
    with TemporaryDirectory() as mount:
        attach = ["hdiutil", "attach", "-quiet", "-nobrowse", "-readonly"]
        subprocess.run([*attach, "-mountpoint", mount, str(image)], check=True)
        try:
            framework = "SDL3.xcframework/macos-arm64_x86_64/SDL3.framework"
            shutil.copyfile(Path(mount) / framework / "Versions/A/SDL3", library)
        finally:
            subprocess.run(["hdiutil", "detach", "-quiet", mount], check=True)
    return library


def mac_programs(folder):
    """Every program and library in a folder, whatever its name, with the chips it runs on."""
    kinds = {bytes.fromhex(k) for k in ("cffaedfe", "cafebabe", "cafebabf")}
    for path in sorted(Path(folder).rglob("*")):
        if path.is_symlink() or not path.is_file():
            continue
        with path.open("rb") as f:
            if f.read(4) not in kinds:
                continue
        chips = subprocess.run(
            ["lipo", "-archs", str(path)], capture_output=True, text=True, check=True
        )
        yield path, chips.stdout.split()


def packages_for_both_chips():
    """The packages of requirements.txt, with every library for Intel and Apple chips.

    Python from python.org and SDL come with both. Some packages have one file for each chip.
    """
    intel, apple = Path("build/packages"), Path("build/packages-arm64")
    install = [sys.executable, "-m", "pip", "install", "--quiet", "--upgrade"]
    for folder in (intel, apple):
        shutil.rmtree(folder, ignore_errors=True)
    wheels = ["--only-binary", ":all:"]
    subprocess.run(
        [*install, *wheels, "--target", str(intel), "-r", "requirements.txt"],
        check=True,
    )
    same = [
        f"{d.name}=={d.version}"
        for d in importlib.metadata.distributions(path=[str(intel)])
    ]
    mac = ["--platform", "macosx_12_0_arm64", "--python-version"]
    mac.append(".".join(map(str, sys.version_info[:2])))
    subprocess.run(
        [*install, *wheels, *mac, "--no-deps", "--target", str(apple), *same],
        check=True,
    )
    for path, chips in mac_programs(intel):
        if "arm64" not in chips:
            other = apple / path.relative_to(intel)
            both = path.with_name(path.name + ".both")
            subprocess.run(
                ["lipo", "-create", str(path), str(other), "-output", str(both)],
                check=True,
            )
            both.replace(path)
    return intel


def copy_runtime(service, runtime, windows, apple_chip=False):
    if runtime:
        shutil.copytree(
            runtime,
            service,
            ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "bin"),
        )
        for name in MODULES:
            shutil.copy2(name + ".py", service)
        shutil.copytree("dist", service / "dist")
        return
    args = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--onedir",
        "--name",
        "AeroService",
        "--distpath",
        "build/service",
        "--workpath",
        "build/bundler",
        "--specpath",
        ".",
        "--add-data",
        "dist:dist",
        "--collect-submodules",
        "bleak",
        "--collect-submodules",
        "openant",
        "--collect-submodules",
        "usb",
        "--collect-all",
        "libusb_package",
        "--collect-submodules",
        "winrt" if windows else "CoreBluetooth" if MAC else "dbus_fast",
    ]
    env = dict(os.environ)
    if MAC:
        args.extend(["--add-binary", f"{sdl_for_mac().resolve()}:."])
        if apple_chip:
            # The service runs on both chips, so its test on an Intel Mac tests the same files.
            env["PYTHONPATH"] = str(packages_for_both_chips().resolve())
            args.extend(["--target-arch", "universal2"])
    elif not windows:
        args.extend(["--collect-submodules", "Xlib"])
        sdl = next(
            (
                p
                for p in (
                    Path("/usr/lib/libSDL3.so.0"),
                    Path("/usr/lib/x86_64-linux-gnu/libSDL3.so.0"),
                )
                if p.is_file()
            ),
            None,
        )
        if sdl:
            args.extend(["--add-binary", str(sdl) + ":."])
    subprocess.run([*args, "aero.py"], check=True, env=env)
    shutil.copytree("build/service/AeroService", service, symlinks=True)


def copy_extras(folder, windows):
    """What a rider finds beside the program."""
    for doc in ["README.md", "RESEARCH.md"]:
        shutil.copy2(doc, folder)
    (folder / "docs").mkdir()
    for doc in ["coach.png", "ride.png", "sensor-tests.md"]:
        shutil.copy2(Path("docs") / doc, folder / "docs")
    (folder / "workouts").mkdir()
    for workout in Path("workouts").glob("TEST-ERG-*.zwo"):
        shutil.copy2(workout, folder / "workouts")
    if not windows:
        for f in ["70-aero-ant.rules", "install-linux.sh", "install-plex-htpc.sh"]:
            shutil.copy2(Path("packaging") / f, folder)


def build(options):
    for f in [
        "dist/index.html",
        "shell/desktop/main.js",
        "shell/desktop/preload.cjs",
        "shell/package.json",
        "icon.png",
    ]:
        if not Path(f).is_file():
            raise SystemExit("Run npm ci and npm run build first")
    windows = sys.platform == "win32" or bool(options.windows_runtime)
    if bool(options.windows_runtime) != bool(options.windows_electron):
        raise SystemExit(
            "Cross-packaging needs both the embedded Windows runtime and the matching Electron ZIP"
        )
    label = "Windows-x64" if windows else "Linux-x64"
    apple_chip = MAC and (options.apple_chip or platform.machine() == "arm64")
    if options.apple_chip and not (MAC and platform.machine() == "x86_64"):
        raise SystemExit("--apple-chip is for an Intel Mac")
    if MAC:
        label = "Mac-" + ("arm64" if apple_chip else "x64")
    RELEASE.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=RELEASE) as tmp:
        folder = Path(tmp) / "Aero"
        if options.windows_electron:
            version = json.loads(
                Path("node_modules/electron/package.json").read_text()
            )["version"]
            checksum = json.loads(
                Path("node_modules/electron/checksums.json").read_text()
            )[f"electron-v{version}-win32-x64.zip"]
            digest = hashlib.file_digest(
                options.windows_electron.open("rb"), "sha256"
            ).hexdigest()
            if checksum != digest:
                raise SystemExit("Unexpected Electron checksum")
            with ZipFile(options.windows_electron) as archive:
                archive.extractall(folder)
        else:
            # Electron installs its runtime on first use. A clean build never launches it.
            subprocess.run(["node", "node_modules/electron/install.js"], check=True)
            if not MAC:
                shutil.copytree("node_modules/electron/dist", folder, symlinks=True)
        if not MAC:
            suffix = ".exe" if windows else ""
            (folder / ("electron" + suffix)).rename(folder / ("Aero" + suffix))
            (folder / "resources/default_app.asar").unlink(missing_ok=True)
        if windows:
            subprocess.run(
                ["node", "packaging/windows-exe.mjs", str(folder / "Aero.exe")], check=True
            )
        app = folder / "resources/app"
        app.mkdir(parents=True, exist_ok=True)
        meta = {key: PACKAGE[key] for key in ("name", "version", "main")}
        # Updates come from the repository that built this package. See desktop/updates.ts.
        if repo := os.environ.get("GITHUB_REPOSITORY"):
            meta["releases"] = repo
        if os.environ.get("GITHUB_REF_TYPE") == "tag":
            meta["release"] = os.environ["GITHUB_REF_NAME"]
        (app / "package.json").write_text(
            json.dumps(dict(**meta, productName="Aero Trainer")), encoding="utf8"
        )
        shutil.copytree("shell", app / "shell")
        shutil.copy2("icon.png", app)
        copy_runtime(
            app / "service", options.windows_runtime, windows, options.apple_chip
        )
        if not MAC:
            copy_extras(folder, windows)
        if not options.unpacked and not MAC:
            archive_name = "Aero-" + label + (".zip" if windows else ".tar.gz")
            out = Path(tmp) / archive_name
            if windows:
                with ZipFile(out, "w", ZIP_DEFLATED, compresslevel=6) as z:
                    for p in sorted(folder.rglob("*")):
                        if p.is_file():
                            z.write(p, p.relative_to(tmp))
                with ZipFile(out) as z:
                    assert z.testzip() is None
            else:
                with tarfile.open(out, "w:gz", compresslevel=6) as z:
                    z.add(folder, arcname="Aero")
            out.replace(RELEASE / archive_name)
            print(RELEASE / archive_name, flush=True)
        destination = RELEASE / label
        if destination.exists():
            destination.rename(Path(tmp) / "previous-build")
        folder.rename(destination)
        print(destination, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--windows-runtime", type=Path)
    parser.add_argument("--windows-electron", type=Path)
    parser.add_argument("--unpacked", action="store_true")
    parser.add_argument(
        "--apple-chip",
        action="store_true",
        help="Build for Macs with an Apple chip on one with an Intel chip",
    )
    build(parser.parse_args())
