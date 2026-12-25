"""Copies rides and imported workouts between this computer and the rider's phone.

Off until the rider turns it on. Aero then also listens on the home network, over
TLS with a certificate of its own. A phone pairs with a code that works once, for
five minutes. From then on the phone accepts only this certificate, and this
computer only the key it gave that phone. The phone starts every sync.
"""

import asyncio
import hashlib
import hmac
import json
import math
import os
import re
import secrets
import socket
import ssl
import struct
import sys
import time
import zlib
from contextlib import suppress
from datetime import UTC, datetime, timedelta

from aiohttp import web

from catalog import LIBRARY
from storage import BASE, record

PORT = int(os.environ.get("AERO_SYNC_PORT", "18733"))
CODE_SECONDS = 300
# Without I, L, O and U, which are easy to misread. 12 letters are 60 bits.
LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
MAX_PACKED = 16_000_000
MAX_TEXT = 64_000_000
RIDE_ID = re.compile(r"[A-Za-z0-9_-]{1,100}")


class Refused(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def pack(value):
    return zlib.compress(json.dumps(value).encode(), wbits=31)


def unpack(data):
    try:
        reader = zlib.decompressobj(wbits=31)
        text = reader.decompress(data, MAX_TEXT)
        if not reader.eof:
            raise ValueError("Too large or cut off")
        value = json.loads(text)
        if not isinstance(value, dict):
            raise TypeError
        return value
    except (ValueError, TypeError, zlib.error, RecursionError) as error:
        raise Refused(400, "Unreadable request") from error


def number(value, low=-1e9, high=1e9):
    return type(value) in (int, float) and math.isfinite(value) and low <= value <= high


def text(value, longest=1000):
    return isinstance(value, str) and len(value) <= longest


def good_id(ride_id):
    return isinstance(ride_id, str) and bool(RIDE_ID.fullmatch(ride_id)) and ride_id not in ("pending", "custom")


def good_ride(ride_id, data):
    """The screens rely on these fields. shared/checks.ts checks the same."""
    if not good_id(ride_id) or not isinstance(data, dict):
        return False
    log, samples = data.get("log"), data.get("samples")
    if not isinstance(log, dict) or log.get("id") != ride_id:
        return False
    if not text(log.get("name")) or not number(log.get("seconds"), 0):
        return False
    if not number(log.get("start"), 946684800000, 4102444800000):
        return False
    if not re.fullmatch(r"\d{4}-\d\d-\d\d", str(log.get("dateLabel"))):
        return False
    if not isinstance(data.get("workout"), dict | None):
        return False
    if not isinstance(samples, list) or not 1 <= len(samples) <= 500_000:
        return False
    return all(
        isinstance(row, list)
        and 4 <= len(row) <= 20
        and number(row[0], 946684800000, 4102444800000)
        and all(v is None or number(v) for v in row[1:7])
        for row in samples
    )


def good_workout(row):
    if not isinstance(row, dict) or row.get("source") != "Local":
        return False
    if not re.fullmatch(r"Local:[0-9a-f]{32}", str(row.get("id"))):
        return False
    if not text(row.get("name")) or not text(row.get("description"), 5000):
        return False
    blocks = row.get("blocks")
    if not isinstance(blocks, list) or not 1 <= len(blocks) <= 1500:
        return False
    return all(
        isinstance(b, list)
        and len(b) == 4
        and text(b[0])
        and type(b[1]) is int
        and 1 <= b[1] <= 43200
        and number(b[2], 0.01, 400)
        and (b[3] is None or text(b[3]))
        for b in blocks
    )


def port_addresses():
    """The addresses of a Mac's Wi-Fi and Ethernet ports.

    Looking up this computer's own name instead can take a Mac 35 seconds, and the
    trainer would wait too.
    """
    import fcntl

    found = []
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        for _, name in socket.if_nameindex():
            if name.startswith("en"):
                with suppress(OSError):  # This port has no address
                    row = fcntl.ioctl(s, 0xC0206921, struct.pack("32s", name.encode()))
                    found.append(socket.inet_ntoa(row[20:24]))
    return found


def addresses():
    found = []
    with suppress(OSError), socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        # Sends nothing. It only asks which of our addresses leads to the network.
        s.connect(("192.0.2.1", 9))
        found.append(s.getsockname()[0])
    with suppress(OSError):
        if sys.platform == "darwin":
            found += port_addresses()
        else:
            found += [
                row[4][0]
                for row in socket.getaddrinfo(
                    socket.gethostname(), None, socket.AF_INET
                )
            ]
    return [a for a in dict.fromkeys(found) if not a.startswith(("127.", "169.254."))]


def write_private(path, data):
    path.parent.mkdir(exist_ok=True)
    temp = path.with_suffix(".tmp")
    temp.unlink(missing_ok=True)
    with os.fdopen(os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as f:
        f.write(data)
    temp.replace(path)


def make_certificate(path):
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "Aero")])
    now = datetime.now(UTC)
    certificate = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(days=1))
        .not_valid_after(now + timedelta(days=7300))
        .sign(key, hashes.SHA256())
    )
    write_private(
        path,
        key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
        + certificate.public_bytes(serialization.Encoding.PEM),
    )


def proof(code, side, fingerprint, nonce):
    """Shows that this side knows the code, for this one certificate."""
    message = f"aero-sync-1|{side}|{fingerprint}|{nonce}"
    return hmac.new(code.encode(), message.encode(), hashlib.sha256).hexdigest()


class PhoneSync:
    def __init__(self, base=BASE, port=PORT, riding=lambda: False):
        self.file = base / "sync.json"
        self.pem = base / "sync.pem"
        self.port = port
        self.riding = riding
        self.on = False
        self.phones = []
        with suppress(OSError, ValueError, TypeError, KeyError):
            saved = json.loads(self.file.read_text())
            self.phones = [
                p for p in saved["phones"] if text(p["key"]) and text(p["id"])
            ]
            self.on = saved["on"] is True
        self.runner = None
        self.working = set()
        self.fingerprint = ""
        self.code = ""
        self.until = 0
        self.tries = 0
        self.error = ""
        # The screens load the rides again when this goes up.
        self.changes = 0

    def save(self):
        data = {"on": self.on, "phones": self.phones}
        write_private(self.file, json.dumps(data).encode())

    async def start(self):
        if self.runner:
            return
        if not self.pem.exists():
            await asyncio.to_thread(make_certificate, self.pem)
        context = ssl.create_default_context(ssl.Purpose.CLIENT_AUTH)
        context.load_cert_chain(self.pem)
        der = ssl.PEM_cert_to_DER_cert(
            "-----BEGIN CERTIFICATE-----"
            + self.pem.read_text().split("-----BEGIN CERTIFICATE-----")[1]
        )
        self.fingerprint = hashlib.sha256(der).hexdigest()
        app = web.Application(middlewares=[self.guard], client_max_size=MAX_PACKED)
        app.router.add_post("/{op}", self.answer)
        runner = web.AppRunner(app, access_log=None, shutdown_timeout=2)
        await runner.setup()
        try:
            await web.TCPSite(runner, "0.0.0.0", self.port, ssl_context=context).start()
        except OSError as error:
            await runner.cleanup()
            raise ValueError(f"Port {self.port} is in use. Close the other app, then try again.") from error
        self.runner = runner

    async def stop(self):
        runner, self.runner = self.runner, None
        if runner:
            await runner.cleanup()
        # Afterwards, another rider's files can take the place of these.
        if self.working:
            await asyncio.wait(self.working)

    async def resume(self):
        """When Aero starts. A problem here must not keep the app from opening."""
        if self.on:
            try:
                await self.start()
            except (OSError, ValueError) as error:
                self.error = str(error)

    def status(self):
        left = max(0, math.ceil(self.until - time.monotonic())) if self.code else 0
        code = self.code if left else ""
        return {
            "on": self.on,
            "error": self.error,
            "addresses": addresses() if self.on else [],
            "code": "-".join(code[i : i + 4] for i in range(0, len(code), 4)),
            "seconds": left,
            "phones": [{k: p.get(k) for k in ("id", "name", "last")} for p in self.phones],
        }

    async def command(self, body):
        """From this computer's own screens."""
        action = body.get("action")
        if action == "on":
            self.error = ""
            await self.start()
            self.on = True
            self.save()
        elif action == "off":
            self.on = False
            self.code = ""
            self.save()
            await self.stop()
        elif action == "code":
            if not self.runner:
                raise ValueError("Turn on phone sync first")
            self.code = "".join(secrets.choice(LETTERS) for _ in range(12))
            self.until = time.monotonic() + CODE_SECONDS
            self.tries = 0
        elif action == "forget":
            self.phones = [p for p in self.phones if p["id"] != body.get("id")]
            self.save()
        elif action is not None:
            raise ValueError("Unknown action")
        return self.status()

    # From here on, requests come from the network.

    @web.middleware
    async def guard(self, req, handler):
        try:
            op = req.match_info.get("op")
            if not op:
                raise Refused(404, "Not found")
            phone = None
            if op != "pair":
                phone = self.known(req)
            elif not req.content_length or req.content_length > 4096:
                raise Refused(400, "Unreadable request")
            status, reply = 200, await handler(req, phone)
        except Refused as error:
            status, reply = error.status, {"error": str(error)}
        except web.HTTPException as error:
            status, reply = error.status, {"error": error.reason}
        except Exception:  # noqa: BLE001 - say nothing about this computer
            status, reply = 500, {"error": "Something went wrong on the computer"}
        body = await asyncio.to_thread(pack, reply)
        return web.Response(status=status, body=body, headers={"Cache-Control": "no-store"})

    def known(self, req):
        sent = req.headers.get("Authorization", "").removeprefix("Bearer ")
        key = hashlib.sha256(sent.encode()).hexdigest()
        for phone in self.phones:
            if hmac.compare_digest(phone["key"], key):
                return phone
        raise Refused(401, "Pair this phone again")

    async def answer(self, req, phone):
        op = req.match_info["op"]
        body = await asyncio.to_thread(unpack, await req.read())
        if op == "pair":
            return self.pair(body)
        if op == "bye":
            return await self.bye(phone)
        # Reading a long ride takes a moment, and the trainer needs every one.
        if self.riding():
            raise Refused(409, "Pause the ride on the computer first")
        work = {
            "list": self.contents,
            "ride": self.ride,
            "add-ride": self.add_ride,
            "workouts": self.workouts,
            "change-workouts": self.change_workouts,
        }.get(op)
        if not work:
            raise Refused(404, "Update Aero on the computer")
        task = asyncio.create_task(asyncio.to_thread(work, body))
        self.working.add(task)
        task.add_done_callback(self.working.discard)
        reply = await asyncio.shield(task)
        if op == "list":
            phone["last"] = round(time.time() * 1000)
            self.save()
        self.changes += reply.pop("changed", 0)
        return reply

    def pair(self, body):
        name, nonce, sent = (body.get(k) for k in ("name", "nonce", "proof"))
        if not all(isinstance(v, str) for v in (name, nonce, sent)) or len(nonce) != 64:
            raise Refused(400, "Unreadable request")
        if not self.code or time.monotonic() > self.until:
            self.code = ""
            raise Refused(403, "Get a new code on the computer")
        expected = proof(self.code, "phone", self.fingerprint, nonce)
        if not hmac.compare_digest(expected.encode(), sent.encode()):
            self.tries += 1
            if self.tries >= 5:
                self.code = ""
            raise Refused(403, "That code isn’t right")
        reply = proof(self.code, "computer", self.fingerprint, nonce)
        self.code = ""
        key = secrets.token_urlsafe(32)
        self.phones.append(
            {
                "id": secrets.token_hex(8),
                "name": re.sub(r"[^\w .()+-]", "", name).strip()[:40] or "Phone",
                "key": hashlib.sha256(key.encode()).hexdigest(),
                "last": None,
            }
        )
        self.save()
        return {"proof": reply, "key": key, "name": socket.gethostname()[:60]}

    async def bye(self, phone):
        self.phones.remove(phone)
        self.save()
        return {}

    def contents(self, body):
        # What the rider deleted on the phone goes here too.
        gone = body.get("deleted") or []
        if not isinstance(gone, list) or not all(good_id(ride_id) for ride_id in gone):
            raise Refused(400, "Unreadable request")
        here = set(record({"action": "ids"}))
        for ride_id in gone:
            record({"action": "delete", "id": ride_id})
        rows = record({"action": "get", "id": "custom"}) or {}
        return {
            "rides": record({"action": "ids"}),
            "deleted": record({"action": "deleted"}),
            "workouts": list(rows),
            "changed": len(here.intersection(gone)),
        }

    def ride(self, body):
        data = record({"action": "get", "id": str(body.get("id"))})
        if not good_ride(body.get("id"), data):
            raise Refused(422, "This ride can’t be copied")
        # Where the FIT file is matters only on this computer.
        for key in ("fitFile", "fitFilename"):
            data["log"].pop(key, None)
        return {"data": data}

    def add_ride(self, body):
        if not good_ride(body.get("id"), body.get("data")):
            raise Refused(422, "This ride can’t be copied")
        # A phone with an older Aero offers what the rider deleted here.
        if body["id"] in record({"action": "deleted"}):
            return {"added": False}
        for key in ("fitFile", "fitFilename"):
            body["data"]["log"].pop(key, None)
        added = record({"action": "add", "id": body["id"], "data": body["data"]})
        return {"added": added, "changed": int(added)}

    def workouts(self, body):
        rows = record({"action": "get", "id": "custom"}) or {}
        wanted = set(map(str, body.get("ids") or []))
        return {"rows": [row for key, row in rows.items() if key in wanted]}

    def change_workouts(self, body):
        add, remove = body.get("add") or [], set(map(str, body.get("remove") or []))
        if not isinstance(add, list) or not all(good_workout(row) for row in add):
            raise Refused(422, "These workouts can’t be copied")
        with LIBRARY:
            rows = record({"action": "get", "id": "custom"}) or {}
            before = set(rows)
            rows = {k: v for k, v in rows.items() if k not in remove}
            rows = {row["id"]: row for row in add} | rows
            if len(rows) > 20_000:
                raise Refused(422, "Too many workouts")
            if set(rows) != before:
                record({"action": "put", "id": "custom", "data": rows})
        return {"changed": int(set(rows) != before)}
