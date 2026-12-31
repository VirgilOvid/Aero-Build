"""Exercise a packaged service in isolation using only the standard library."""

import argparse
import base64
import json
import os
import platform
import re
import secrets
import socket
import subprocess
import sys
import tempfile
import time
from http.client import HTTPConnection
from pathlib import Path


def exercise(port, secret):
    def request(path, data=None, expected=200, authenticated=True):
        headers = {"Content-Type": "application/json", "X-Aero": "1"}
        if authenticated:
            headers["X-Aero-Session"] = secret
        conn = HTTPConnection("127.0.0.1", port, timeout=6)
        try:
            if data is None:
                conn.request("GET", path, headers=headers)
            else:
                conn.request("POST", path, json.dumps(data).encode(), headers)
            response = conn.getresponse()
            payload = response.read()
            assert response.status == expected, (path, response.status)
            if expected == 200:
                assert response.getheader("Cache-Control") == "no-store"
            return payload if data is None else json.loads(payload)
        finally:
            conn.close()

    request("/", expected=403, authenticated=False)
    html = request("/").decode()
    assert '<div id="root">' in html
    assets = re.findall(r'(?:href|src)="(/assets/[^"]+)"', html)
    assert any(p.endswith(".js") for p in assets)
    assert any(p.endswith(".css") for p in assets)
    for path in assets:
        assert request(path)
    status = request("/api/status", {})
    assert not status["owner"] and not status["devices"] and not status["ant"]
    if sys.platform == "darwin":
        # The libraries for gamepads and ANT+ sticks came along.
        time.sleep(2)
        status = request("/api/status", {})
        assert not status["inputError"] and not status["antError"], status
    denied = request("/api/control", {"owner": "test", "start": True, "watts": 50}, 400)
    assert "No signal" in denied["error"]
    # Makes a certificate and listens, which needs more of the bundled libraries.
    phones = request("/api/sync", {})
    assert not phones["on"]
    assert request("/api/sync", {"action": "on"})["on"]
    assert len(request("/api/sync", {"action": "code"})["code"]) == 14
    assert not request("/api/sync", {"action": "off"})["on"]
    ride = {"samples": [[1710000000000, 99, None, 78, 15.32]], "ftp": 215}
    assert request("/api/record", {"id": "pending", "action": "put", "data": ride})
    assert request("/api/record", {"id": "pending", "action": "get"}) == ride
    ride["log"] = {"id": "test", "start": 1710000000000, "ftp": 215}
    assert request("/api/record", {"id": "test", "action": "finish", "data": ride})
    assert request("/api/record", {"id": "pending", "action": "get"}) is None
    log, = request("/api/record", {"action": "logs"})
    assert all(log.get(k) == v for k, v in ride["log"].items())
    assert log["fitFilename"].endswith(".fit")
    data = base64.b64decode(request("/api/fit", {"id": "test"})["fit"])
    assert Path(log["fitFilename"]).name == log["fitFilename"]
    assert data[8:12] == b".FIT" and len(data) > 100
    return log["fitFilename"], data


def check(folder, wine):
    service = folder.resolve() / "resources/app/service"
    if wine:
        command = ["wine", "python.exe", "-u", "-B", "aero.py"]
    else:
        exe = "AeroService.exe" if sys.platform == "win32" else "AeroService"
        command = [str(service / exe)]
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        with socket.socket() as other:
            other.bind(("", 0))
            sync_port = other.getsockname()[1]
    with tempfile.TemporaryDirectory() as profile:
        secret = secrets.token_hex(32)
        data = "Z:" + profile.replace("/", "\\") if wine else profile
        env = {
            **os.environ,
            "AERO_TEST": data,
            "AERO_DATA": data,
            "AERO_FIT_DIR": "",
            "AERO_PORT": str(port),
            "AERO_SYNC_PORT": str(sync_port),
            "AERO_SECRET": secret,
        }
        with subprocess.Popen(
            command, cwd=service, stdin=subprocess.PIPE, env=env
        ) as proc:
            try:
                deadline = time.monotonic() + 45
                while True:
                    if proc.poll() is not None:
                        raise RuntimeError(
                            f"Service exited with code {proc.returncode}"
                        )
                    try:
                        with socket.create_connection(("127.0.0.1", port), timeout=1):
                            break
                    except OSError:
                        if time.monotonic() > deadline:
                            raise TimeoutError("Service startup timed out") from None
                        time.sleep(0.15)
                filename, fit = exercise(port, secret)
                assert (Path(profile) / "rides" / filename).read_bytes() == fit
                assert (Path(profile) / "rides.sqlite3").is_file()
            finally:
                try:
                    if proc.poll() is None:
                        proc.stdin.write(b"\n")
                        proc.stdin.flush()
                        proc.wait(timeout=15)
                finally:
                    if proc.poll() is None:
                        proc.kill()
                        proc.wait()
            if proc.returncode:
                raise RuntimeError(
                    f"Service failed to shut down cleanly ({proc.returncode})"
                )
    print(
        folder.name,
        "service passed authentication, assets, missing sensors, storage, FIT and shutdown.",
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", nargs="?", type=Path)
    parser.add_argument(
        "--wine",
        action="store_true",
        help="Use an embedded Windows Python build on Linux",
    )
    args = parser.parse_args()
    version = json.loads(Path("package.json").read_text(encoding="utf8"))["version"]
    label = "Windows-x64" if args.wine or sys.platform == "win32" else "Linux-x64"
    if sys.platform == "darwin":
        label = "Mac-" + ("arm64" if platform.machine() == "arm64" else "x64")
    check(args.directory or Path("release") / ("v" + version) / label, args.wine)
