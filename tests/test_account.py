"""account.py against a small server of its own. server/tests has the real one."""

import asyncio
import json
import os
import stat
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from aiohttp import web

import storage
from account import Account
from sync import pack, unpack

START = 1782000000000
LOG = {"id": "r1", "name": "Söt", "dateLabel": "2026-06-21", "start": START, "seconds": 2}
SAMPLES = [[START, 200, 140, 90], [START + 1000, 201, None, 90]]
WORKOUT = {"id": "Local:" + "a" * 32, "source": "Local", "name": "Own", "description": "", "blocks": []}


class AccountTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.base = Path(folder.name) / "aero"
        patch = mock.patch.object(storage, "DB", self.base / "rides.sqlite3")
        patch.start()
        self.addCleanup(patch.stop)
        self.requests = []
        self.reply = lambda req: web.json_response({"key": "KEY", "device": "1", "account": "A"})
        app = web.Application()
        app.router.add_route("*", "/{path:.*}", self.answer)
        self.runner = web.AppRunner(app)
        await self.runner.setup()
        site = web.TCPSite(self.runner, "127.0.0.1", 0)
        await site.start()
        self.server = f"http://127.0.0.1:{self.runner.addresses[0][1]}"
        self.account = Account(self.base)

    async def asyncTearDown(self):
        await self.account.stop()
        await self.runner.cleanup()

    async def answer(self, req):
        self.requests.append((req.method, req.path, dict(req.headers), await req.read()))
        return self.reply(req)

    def sign_in(self, **changes):
        body = {"server": self.server, "email": "rider@example.com", "password": "correct horse"}
        return self.account.command({"action": "sign-in", **body, **changes})

    async def test_key_is_private_and_stays_after_a_restart(self):
        self.assertEqual(await self.account.command({"action": "status"}), {"email": None, "account": None})
        self.assertEqual(await self.sign_in(), {"email": "rider@example.com", "account": "A"})
        file = self.base / "account.json"
        if os.name == "posix":
            self.assertEqual(stat.S_IMODE(file.stat().st_mode), 0o600)
        self.assertNotIn("horse", file.read_text())
        again = Account(self.base)
        self.assertEqual(await again.command({"action": "status"}), {"email": "rider@example.com", "account": "A"})
        self.reply = lambda req: web.json_response({"devices": []})
        await again.command({"action": "overview"})
        await again.stop()
        self.assertNotIn("Authorization", self.requests[0][2])
        self.assertEqual(self.requests[1][2]["Authorization"], "Bearer KEY")
        file.write_text("{damaged")
        self.assertIsNone(Account(self.base).saved)

    async def test_login_goes_as_it_is_and_an_old_server_has_none(self):
        await self.sign_in()
        self.reply = lambda req: web.json_response({"version": 2, "login": "theirs"})
        ask = {"action": "login", "service": "intervals", "since": 1}
        self.assertEqual(await self.account.command(ask), {"version": 2, "login": "theirs"})
        await self.account.command({**ask, "login": None, "age": 5})
        sent = [(path, json.loads(body)) for _, path, _, body in self.requests[1:]]
        self.assertEqual(
            sent,
            [
                ("/v1/logins/intervals", {"since": 1}),
                ("/v1/logins/intervals", {"since": 1, "login": None, "age": 5}),
            ],
        )
        self.reply = lambda req: web.json_response({"error": "Update Aero"}, status=404)
        self.assertEqual(await self.account.command({**ask, "login": "mine"}), {})
        for file in self.base.iterdir():
            self.assertNotIn(b"theirs", file.read_bytes())

    async def test_what_is_known_stays_only_for_the_same_account(self):
        async def known():
            state = (await self.account.command({"action": "local"}))["state"]
            return state and state["version"]

        await self.sign_in()
        await self.account.command({"action": "apply", "state": {"version": 3, "known": {}}})
        await self.sign_in(keep="A")
        self.assertEqual(await known(), 3)
        self.reply = lambda req: web.json_response({"key": "KEY", "account": "B"})
        await self.sign_in(keep="A")
        self.assertIsNone(await known())

    async def test_only_an_encrypted_server(self):
        for server in ("http://aero.example", "https://a@b.example", "https://aero.example/x?", "aero"):
            for action in ("sign-in", "create", "recover", "code"):
                with self.assertRaisesRegex(ValueError, "Unknown server"):
                    await self.sign_in(action=action, server=server)
        self.assertEqual(self.requests, [])

    async def test_errors_and_a_refused_key(self):
        await self.sign_in()
        self.reply = lambda req: web.Response(status=502, text="<html>Bad gateway")
        with self.assertRaisesRegex(ValueError, "Try again later"):
            await self.account.command({"action": "overview"})
        # The key must not follow a redirect.
        self.reply = lambda req: web.Response(status=302, headers={"Location": self.server + "/elsewhere"})
        with self.assertRaises(ValueError):
            await self.account.command({"action": "overview"})
        self.assertNotIn("/elsewhere", [path for _, path, _, _ in self.requests])
        self.reply = lambda req: web.json_response({"error": "Sign in again"}, status=401)
        with self.assertRaisesRegex(ValueError, "^Sign in again$"):
            await self.account.command({"action": "overview"})
        self.assertEqual(await self.account.command({"action": "status"}), {"email": None, "account": None})
        self.assertFalse((self.base / "account.json").exists())

    async def test_signing_out_without_a_connection(self):
        await self.sign_in()
        await self.account.command({"action": "apply", "state": {"version": 3, "known": {}}})
        await self.runner.cleanup()
        with self.assertRaisesRegex(ValueError, "Can’t reach the account"):
            await self.account.command({"action": "overview"})
        await self.account.command({"action": "sign-out"})
        self.assertIsNone(self.account.saved)
        self.assertIsNone((await self.account.command({"action": "local"}))["state"])

    async def test_only_what_changed_is_written(self):
        other = {**WORKOUT, "id": "Local:" + "b" * 32}
        storage.record({"action": "put", "id": "custom", "data": {WORKOUT["id"]: WORKOUT}})
        ride = {"samples": SAMPLES, "workout": None, "log": {**LOG, "fitFile": "/x.fit"}}
        storage.record({"action": "put", "id": "r1", "data": ride})
        storage.record({"action": "put", "id": "pending", "data": {"samples": SAMPLES}})
        log = {**ride["log"], "uploaded": True}
        await self.account.command(
            {
                "action": "apply",
                "workouts": {WORKOUT["id"]: None, other["id"]: other},
                "rides": {"r1": log, "gone": LOG},
                "state": {"version": 1, "known": {}},
            }
        )
        data = await self.account.command({"action": "local"})
        self.assertEqual(data["workouts"], {other["id"]: other})
        self.assertEqual(data["rides"], {"r1": log})
        self.assertEqual(data["state"], {"version": 1, "known": {}})
        self.assertEqual(storage.record({"action": "get", "id": "r1"}), {**ride, "log": log})
        self.assertEqual([row["id"] for row in storage.record({"action": "logs"})], ["r1"])

    async def test_recordings(self):
        await self.sign_in()
        self.reply = lambda req: web.Response(body=pack({"samples": SAMPLES, "workout": None}))
        self.assertEqual(await self.account.command({"action": "add", "id": "r1", "log": LOG}), {"added": True})
        self.assertEqual(storage.record({"action": "get", "id": "r1"})["samples"], SAMPLES)
        bad = [pack({"samples": []}), pack({"samples": SAMPLES})[:-9], b"not gzip", b""]
        for body in bad:
            self.reply = lambda req, body=body: web.Response(body=body)
            added = await self.account.command({"action": "add", "id": "r2", "log": {**LOG, "id": "r2"}})
            self.assertEqual(added, {"added": False})
        self.reply = lambda req: web.json_response({"error": "Gone"}, status=404)
        added = await self.account.command({"action": "add", "id": "r2", "log": {**LOG, "id": "r2"}})
        self.assertEqual(added, {"added": False})
        self.reply = lambda req: web.json_response({})
        await self.account.command({"action": "send", "id": "r1"})
        method, path, headers, body = self.requests[-1]
        self.assertEqual((method, path), ("PUT", "/v1/recordings/r1"))
        self.assertEqual(headers["Content-Type"], "application/gzip")
        self.assertEqual(unpack(body), {"samples": SAMPLES, "workout": None})
        with self.assertRaisesRegex(ValueError, "missing"):
            await self.account.command({"action": "send", "id": "r9"})


if __name__ == "__main__":
    unittest.main()
