import asyncio
import hashlib
import json
import os
import shutil
import socket
import ssl
import stat
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from aiohttp import ClientSession, TCPConnector

import storage
import sync
from sync import PhoneSync, pack, proof, unpack

START = 1782000000000


def ride(ride_id, **log):
    return {
        "samples": [[START + s * 1000, 200, 140, 90, 30.5, None, 200] for s in range(3)],
        "workout": {"name": "Test"},
        "log": {"id": ride_id, "name": "Test", "dateLabel": "2026-06-21", "start": START, "seconds": 3, **log},
    }


def workout(n):
    return {
        "id": f"Local:{n:032x}",
        "source": "Local",
        "name": f"Workout {n}",
        "description": "",
        "blocks": [["Steady", 60, 75.5, None]],
    }


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@unittest.skipIf(sys.platform == "win32", "Reads the ports as a Mac does")
class MacAddressTests(unittest.TestCase):
    def test_no_name_lookup(self):
        def read(_, request, row):
            name = row.rstrip(b"\0").decode()
            if name == "en5":
                raise OSError("no address")
            address = {"en0": "192.168.1.20", "en7": "169.254.3.4"}[name]
            return row[:16] + b"\x10\x02\0\0" + socket.inet_aton(address) + bytes(8)

        ports = list(enumerate(["lo0", "en0", "en5", "en7", "utun3", "bridge100"], 1))
        with (
            patch.object(sync.sys, "platform", "darwin"),
            patch("socket.if_nameindex", return_value=ports),
            patch("socket.getaddrinfo", side_effect=AssertionError("looked up a name")),
            patch("socket.socket.connect", side_effect=OSError("offline")),
            patch("fcntl.ioctl", side_effect=read),
        ):
            self.assertEqual(sync.addresses(), ["192.168.1.20"])

    @unittest.skipUnless(sys.platform == "darwin", "Needs a Mac")
    def test_on_this_mac(self):
        found = sync.port_addresses()
        self.assertTrue(found)
        for address in found:
            socket.inet_aton(address)


class ServerCase(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.base = Path(folder.name)
        db = patch.object(storage, "DB", self.base / "rides.sqlite3")
        db.start()
        self.addCleanup(db.stop)
        self.riding = False
        self.sync = PhoneSync(self.base, free_port(), lambda: self.riding)
        self.addAsyncCleanup(self.sync.stop)
        context = ssl.create_default_context()
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE
        self.http = ClientSession(connector=TCPConnector(ssl=context))
        self.addAsyncCleanup(self.http.close)

    async def ask(self, op, body=None, key="", raw=None):
        async with self.http.post(
            f"https://127.0.0.1:{self.sync.port}/{op}",
            data=pack(body or {}) if raw is None else raw,
            headers={"Authorization": "Bearer " + key},
        ) as response:
            return response.status, unpack(await response.read())

    async def pair(self, name="Pixel"):
        await self.sync.command({"action": "on"})
        code = (await self.sync.command({"action": "code"}))["code"].replace("-", "")
        sent = proof(code, "phone", self.sync.fingerprint, "a" * 64)
        status, reply = await self.ask("pair", {"name": name, "nonce": "a" * 64, "proof": sent})
        self.assertEqual(status, 200)
        self.assertEqual(reply["proof"], proof(code, "computer", self.sync.fingerprint, "a" * 64))
        return reply["key"]


class SyncTests(ServerCase):
    async def test_off_until_the_rider_turns_it_on(self):
        await self.sync.resume()
        self.assertFalse(self.sync.status()["on"])
        self.assertIsNone(self.sync.runner)
        with self.assertRaisesRegex(ValueError, "Turn on"):
            await self.sync.command({"action": "code"})
        await self.sync.command({"action": "on"})
        self.assertEqual((await self.ask("list"))[0], 401)
        await self.sync.command({"action": "off"})
        # Without the client: it can still hold the old connection, and hear late that it ended.
        with self.assertRaises(OSError):
            await asyncio.open_connection("127.0.0.1", self.sync.port)

    async def test_it_ends_after_what_a_phone_is_saving(self):
        key = await self.pair()
        begun, saved = threading.Event(), []

        def slow(body):
            begun.set()
            time.sleep(2.5)  # Longer than the server waits
            saved.append(1)
            return {}

        with patch.object(self.sync, "change_workouts", slow):
            asked = asyncio.create_task(self.ask("change-workouts", {}, key=key))
            await asyncio.to_thread(begun.wait, 5)
            await self.sync.stop()
        self.assertEqual(saved, [1])
        await asyncio.gather(asked, return_exceptions=True)

    async def test_the_certificate_is_the_one_a_phone_sees(self):
        await self.sync.command({"action": "on"})
        seen = await asyncio.to_thread(
            ssl.get_server_certificate, ("127.0.0.1", self.sync.port)
        )
        der = ssl.PEM_cert_to_DER_cert(seen)
        self.assertEqual(hashlib.sha256(der).hexdigest(), self.sync.fingerprint)
        if os.name == "posix":
            self.assertEqual(stat.S_IMODE(self.sync.pem.stat().st_mode), 0o600)
        # A second start keeps it. Paired phones accept no other.
        again = PhoneSync(self.base, free_port())
        self.addAsyncCleanup(again.stop)
        await again.resume()
        self.assertEqual(again.fingerprint, self.sync.fingerprint)

    async def test_a_code_works_once_and_not_for_long(self):
        key = await self.pair()
        self.assertEqual((await self.ask("list", key=key))[0], 200)
        self.assertEqual(self.sync.status()["code"], "")
        body = {"name": "Other", "nonce": "b" * 64, "proof": "c" * 64}
        self.assertEqual((await self.ask("pair", body))[0], 403)

        code = (await self.sync.command({"action": "code"}))["code"].replace("-", "")
        good = body | {"proof": proof(code, "phone", self.sync.fingerprint, "b" * 64)}
        with patch.object(sync.time, "monotonic", return_value=self.sync.until + 1):
            self.assertEqual((await self.ask("pair", good))[0], 403)
        self.assertEqual((await self.ask("pair", good))[0], 403, "an old code is gone")

    async def test_five_wrong_codes_end_pairing(self):
        await self.sync.command({"action": "on"})
        code = (await self.sync.command({"action": "code"}))["code"].replace("-", "")
        good = proof(code, "phone", self.sync.fingerprint, "b" * 64)
        for wrong in (
            "c" * 64,
            proof(code, "computer", self.sync.fingerprint, "b" * 64),
            proof(code, "phone", "0" * 64, "b" * 64),
            proof(code, "phone", self.sync.fingerprint, "a" * 64),
            "é",
        ):
            reply = await self.ask("pair", {"name": "x", "nonce": "b" * 64, "proof": wrong})
            self.assertEqual(reply, (403, {"error": "That code isn’t right"}))
        reply = await self.ask("pair", {"name": "x", "nonce": "b" * 64, "proof": good})
        self.assertEqual(reply, (403, {"error": "Get a new code on the computer"}))
        self.assertEqual(self.sync.phones, [])

    async def test_keys_are_not_kept_readable_and_can_be_revoked(self):
        first, second = await self.pair("A <b>"), await self.pair("B")
        self.assertNotIn(first, self.sync.file.read_text())
        self.assertEqual([p["name"] for p in self.sync.status()["phones"]], ["A b", "B"])
        self.assertNotIn("key", self.sync.status()["phones"][0])
        await self.sync.command({"action": "forget", "id": self.sync.phones[0]["id"]})
        self.assertEqual((await self.ask("list", key=first))[0], 401)
        again = PhoneSync(self.base, free_port())
        self.assertEqual((again.on, again.phones), (True, self.sync.phones))
        self.assertEqual((await self.ask("bye", key=second))[0], 200)
        self.assertEqual((await self.ask("list", key=second))[0], 401)

    async def test_rides_go_both_ways(self):
        storage.record({"action": "finish", "id": "here", "data": ride("here")})
        storage.record({"action": "put", "id": "pending", "data": ride("pending")})
        key = await self.pair()
        self.assertEqual(
            await self.ask("list", key=key), (200, {"rides": ["here"], "deleted": [], "workouts": []})
        )
        self.assertEqual((await self.ask("ride", {"id": "here"}, key)), (200, {"data": ride("here")}))
        new = {"id": "there", "data": ride("there")}
        self.assertEqual((await self.ask("add-ride", new, key))[1], {"added": True})
        self.assertEqual(self.sync.changes, 1)
        # One that is here already stays as it is.
        self.assertEqual(
            (await self.ask("add-ride", {"id": "there", "data": ride("there", name="Other")}, key))[1],
            {"added": False},
        )
        self.assertEqual(self.sync.changes, 1)
        self.assertEqual({log["name"] for log in storage.record({"action": "logs"})}, {"Test"})
        self.assertIsNotNone(storage.record({"action": "get", "id": "pending"}))

    async def test_deleted_rides(self):
        for ride_id in ("a", "b"):
            storage.record({"action": "finish", "id": ride_id, "data": ride(ride_id)})
        key = await self.pair()
        status, reply = await self.ask("list", {"deleted": ["a", "never-here"]}, key)
        self.assertEqual((status, reply["rides"]), (200, ["b"]))
        self.assertEqual(sorted(reply["deleted"]), ["a", "never-here"])
        self.assertEqual(self.sync.changes, 1)
        # A phone with an older Aero offers it again.
        again = await self.ask("add-ride", {"id": "a", "data": ride("a")}, key)
        self.assertEqual(again, (200, {"added": False}))
        self.assertIsNone(storage.record({"action": "get", "id": "a"}))
        for bad in ("a", ["pending"], ["custom"], ["../b"], [5]):
            self.assertEqual((await self.ask("list", {"deleted": bad}, key))[0], 400, bad)
        self.assertEqual(storage.record({"action": "ids"}), ["b"])

    async def test_damaged_rides_are_refused(self):
        key = await self.pair()
        good = ride("a")
        for change in (
            {"samples": []},
            {"samples": [[START, 1, 1]]},
            {"samples": [[START, "x", 1, 1]]},
            {"samples": [[START, float("inf"), 1, 1]]},
            {"samples": [[1, 1, 1, 1]]},
            {"workout": "x"},
            {"log": None},
            {"log": good["log"] | {"id": "b"}},
            {"log": good["log"] | {"start": "x"}},
            {"log": good["log"] | {"dateLabel": "x"}},
        ):
            self.assertEqual((await self.ask("add-ride", {"id": "a", "data": good | change}, key))[0], 422, change)
        for ride_id in ("pending", "custom", "../a", "", None, 5):
            self.assertEqual((await self.ask("add-ride", {"id": ride_id, "data": ride(ride_id)}, key))[0], 422)
        self.assertEqual((await self.ask("ride", {"id": "nothing"}, key))[0], 422)
        self.assertEqual(storage.record({"action": "ids"}), [])

    async def test_workouts(self):
        rows = {workout(n)["id"]: workout(n) for n in (1, 2)}
        storage.record({"action": "put", "id": "custom", "data": rows})
        key = await self.pair()
        self.assertEqual((await self.ask("list", key=key))[1]["workouts"], list(rows))
        wanted = {"ids": [workout(2)["id"], "Local:none"]}
        self.assertEqual((await self.ask("workouts", wanted, key))[1], {"rows": [workout(2)]})
        change = {"add": [workout(3)], "remove": [workout(1)["id"]]}
        self.assertEqual((await self.ask("change-workouts", change, key))[0], 200)
        left = storage.record({"action": "get", "id": "custom"})
        self.assertEqual(sorted(left), [workout(2)["id"], workout(3)["id"]])
        self.assertEqual(self.sync.changes, 1)
        for bad in ({"blocks": []}, {"blocks": [["x", 0, 50, None]]}, {"id": "Domestique:1"}, {"name": 5}):
            reply = await self.ask("change-workouts", {"add": [workout(4) | bad]}, key)
            self.assertEqual(reply[0], 422, bad)
        self.assertEqual(len(storage.record({"action": "get", "id": "custom"})), 2)

    async def test_a_ride_on_this_computer_comes_first(self):
        key = await self.pair()
        self.riding = True
        self.assertEqual((await self.ask("list", key=key))[0], 409)
        self.riding = False
        self.assertEqual((await self.ask("list", key=key))[0], 200)

    async def test_strange_requests(self):
        key = await self.pair()
        for raw in (b"", b"x", b"{}", pack([1]), pack({"a": 1})[:-6]):
            self.assertEqual(await self.ask("list", key=key, raw=raw), (400, {"error": "Unreadable request"}))
        with patch.object(sync, "MAX_TEXT", 100):
            self.assertEqual((await self.ask("list", {"a": "x" * 200}, key))[0], 400)
        self.assertEqual((await self.ask("pair", raw=b"x" * 5000))[0], 400)
        self.assertEqual((await self.ask("list", raw=b"x" * 5000))[0], 401)
        self.assertEqual((await self.ask("delete", key=key))[0], 404)
        self.assertEqual((await self.ask("", key=key))[0], 404)
        with patch.object(sync, "record", side_effect=RuntimeError("secret")):
            status, reply = await self.ask("list", key=key)
        self.assertEqual((status, "secret" in json.dumps(reply)), (500, False))

    async def test_a_port_in_use_is_reported(self):
        with socket.socket() as s:
            s.bind(("0.0.0.0", self.sync.port))  # noqa: S104
            s.listen()
            with self.assertRaisesRegex(ValueError, "in use"):
                await self.sync.command({"action": "on"})
            self.assertFalse(self.sync.on)
            self.sync.on = True
            await self.sync.resume()
            self.assertRegex(self.sync.status()["error"], "in use")


@unittest.skipUnless(shutil.which("node"), "needs Node")
class PhoneTests(ServerCase):
    """mobile/sync.ts against this server."""

    async def asyncSetUp(self):
        await super().asyncSetUp()
        self.phone = await asyncio.create_subprocess_exec(
            "node",
            "--disable-warning=ExperimentalWarning",
            str(Path(__file__).with_name("sync-phone.mjs")),
            str(self.sync.port),
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            limit=10_000_000,
        )
        self.addAsyncCleanup(self.phone.wait)
        self.addCleanup(self.phone.stdin.close)

    async def tell(self, op, **body):
        self.phone.stdin.write((json.dumps({"op": op, **body}) + "\n").encode())
        return json.loads(await asyncio.wait_for(self.phone.stdout.readline(), 20))

    async def meet(self):
        await self.sync.command({"action": "on"})
        code = (await self.sync.command({"action": "code"}))["code"]
        return await self.tell("pair", code=code.lower())

    async def on_phone(self, ride_id):
        data = ride(ride_id)
        await self.tell(
            "write",
            changes=[
                {"table": "rides", "key": ride_id, "value": data},
                {"table": "logs", "key": ride_id, "value": {"updated": 1, "log": data["log"]}},
            ],
        )

    async def workouts_on_phone(self, *numbers):
        rows = {workout(n)["id"]: workout(n) for n in numbers}
        await self.tell("write", changes=[{"table": "library", "key": "Local", "value": rows}])

    async def workouts(self):
        """The numbers of the workouts on each side."""
        phone = (await self.tell("get", table="library", key="Local"))["value"] or {}
        here = storage.record({"action": "get", "id": "custom"}) or {}
        return [sorted(int(key[6:], 16) for key in rows) for rows in (phone, here)]

    async def test_a_first_sync_and_a_second(self):
        storage.record({"action": "finish", "id": "here", "data": ride("here")})
        storage.record({"action": "finish", "id": "both", "data": ride("both")})
        storage.record({"action": "put", "id": "custom", "data": {workout(1)["id"]: workout(1)}})
        for ride_id in ("both", "there"):
            await self.on_phone(ride_id)
        await self.workouts_on_phone(2)
        paired = await self.meet()
        self.assertEqual(paired["value"]["host"], "127.0.0.1")
        self.assertEqual(self.sync.status()["phones"][0]["name"], "Test phone")
        self.assertEqual(
            await self.tell("run"),
            {"value": {"received": 1, "sent": 1, "workouts": 2, "skipped": 0}},
        )
        self.assertEqual((await self.tell("keys", table="logs"))["value"], ["both", "here", "there"])
        self.assertEqual((await self.tell("get", table="rides", key="here"))["value"], ride("here"))
        self.assertEqual(sorted(storage.record({"action": "ids"})), ["both", "here", "there"])
        self.assertEqual(storage.record({"action": "get", "id": "there"}), ride("there"))
        self.assertEqual(await self.workouts(), [[1, 2], [1, 2]])
        self.assertEqual(
            await self.tell("run"),
            {"value": {"received": 0, "sent": 0, "workouts": 0, "skipped": 0}},
        )
        self.assertIsNotNone(self.sync.status()["phones"][0]["last"])

    async def test_a_removed_workout_stays_removed(self):
        await self.workouts_on_phone(1, 2, 3, 4)
        await self.meet()
        await self.tell("run")
        await self.workouts_on_phone(1, 2, 4, 5)
        rows = storage.record({"action": "get", "id": "custom"})
        del rows[workout(4)["id"]]
        storage.record({"action": "put", "id": "custom", "data": rows | {workout(6)["id"]: workout(6)}})
        self.assertEqual((await self.tell("run"))["value"]["workouts"], 4)
        self.assertEqual(await self.workouts(), [[1, 2, 5, 6], [1, 2, 5, 6]])
        self.assertEqual((await self.tell("run"))["value"]["workouts"], 0)
        # A side that lost everything gets it back.
        storage.record({"action": "delete", "id": "custom"})
        await self.tell("run")
        self.assertEqual(await self.workouts(), [[1, 2, 5, 6], [1, 2, 5, 6]])
        await self.workouts_on_phone()
        await self.tell("run")
        self.assertEqual(await self.workouts(), [[1, 2, 5, 6], [1, 2, 5, 6]])

    async def test_a_deleted_ride_goes_from_both_and_stays_gone(self):
        for ride_id in ("one", "two", "three"):
            storage.record({"action": "finish", "id": ride_id, "data": ride(ride_id)})
        await self.meet()
        await self.tell("run")
        await self.tell("delete", id="one")
        storage.record({"action": "delete", "id": "two"})
        self.assertEqual(
            await self.tell("run"),
            {"value": {"received": 0, "sent": 0, "workouts": 0, "skipped": 0, "deleted": 1}},
        )
        self.assertEqual((await self.tell("keys", table="logs"))["value"], ["three"])
        self.assertEqual(storage.record({"action": "ids"}), ["three"])
        nothing = {"value": {"received": 0, "sent": 0, "workouts": 0, "skipped": 0}}
        self.assertEqual(await self.tell("run"), nothing)
        # One that a backup brought back to the phone stays there, and only there.
        await self.on_phone("two")
        self.assertEqual(await self.tell("run"), nothing)
        self.assertEqual((await self.tell("keys", table="logs"))["value"], ["three", "two"])
        self.assertEqual(storage.record({"action": "ids"}), ["three"])

    async def test_a_ride_that_cannot_be_copied_is_left_out(self):
        storage.record({"action": "finish", "id": "bad", "data": ride("bad", start=5)})
        storage.record({"action": "finish", "id": "good", "data": ride("good")})
        await self.on_phone("fine")
        await self.tell("write", changes=[{"table": "logs", "key": "empty", "value": {"updated": 1, "log": {}}}])
        await self.meet()
        self.assertEqual(
            await self.tell("run"),
            {"value": {"received": 1, "sent": 1, "workouts": 0, "skipped": 2}},
        )

    async def test_a_long_ride(self):
        data = ride("long")
        data["samples"] = [
            [START + s * 1000, 200 + s % 90, 140, 90, 30.5, None, 200, {"power": {"watts": 201}}]
            for s in range(4 * 3600)
        ]
        storage.record({"action": "finish", "id": "long", "data": data})
        await self.meet()
        self.assertEqual((await self.tell("run"))["value"]["received"], 1)
        self.assertEqual((await self.tell("get", table="rides", key="long"))["value"], data)

    async def test_what_the_rider_reads_when_it_fails(self):
        self.assertIn("Can’t reach", (await self.tell("pair", code="0" * 12))["error"])
        self.assertIn("12 letters", (await self.tell("pair", code="123"))["error"])
        self.assertIn("Pair with", (await self.tell("run"))["error"])
        await self.sync.command({"action": "on"})
        self.assertIn("Get a new code", (await self.tell("pair", code="0" * 12))["error"])
        await self.sync.command({"action": "code"})
        self.assertIn("isn’t right", (await self.tell("pair", code="0" * 12))["error"])
        await self.meet()
        self.riding = True
        self.assertIn("Pause the ride", (await self.tell("run"))["error"])
        self.riding = False
        # Another computer at the same address gets nothing.
        await self.sync.stop()
        self.sync.pem.unlink()
        await self.sync.start()
        self.assertIn("isn’t the paired computer", (await self.tell("run"))["error"])

    async def test_leaving_forgets_the_phone_on_both_sides(self):
        await self.meet()
        self.assertEqual(await self.tell("leave"), {"value": None})
        self.assertEqual(self.sync.phones, [])
        self.assertIn("Pair with", (await self.tell("run"))["error"])
        await self.meet()
        await self.sync.command({"action": "forget", "id": self.sync.phones[0]["id"]})
        self.assertIn("Pair this phone again", (await self.tell("run"))["error"])
        await self.sync.stop()
        self.assertEqual(await self.tell("leave"), {"value": None})


if __name__ == "__main__":
    unittest.main()
