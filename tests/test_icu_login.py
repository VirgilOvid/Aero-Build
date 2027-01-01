import asyncio
import base64
import hashlib
import json
import unittest
from unittest.mock import patch
from urllib.parse import parse_qsl, urlsplit

from aiohttp import ClientSession, web

import aero
import icu_login

START = {"action": "start", "app": "77", "scope": "ACTIVITY:WRITE,WELLNESS:READ", "authorize": "https://intervals.icu/oauth/authorize"}


class IcuLoginTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        """An Intervals.icu of its own."""
        self.asked = []
        self.answer = (200, {"access_token": "t0ken", "athlete": {"id": "1"}}, {})

        async def reply(req):
            self.asked.append((req.method, req.path, req.headers.get("Authorization"), dict(await req.post())))
            status, data, headers = self.answer
            return web.json_response(data, status=status, headers=headers)

        app = web.Application()
        app.router.add_route("*", "/{path:.*}", reply)
        self.runner = web.AppRunner(app)
        await self.runner.setup()
        await web.TCPSite(self.runner, "127.0.0.1", 0).start()
        self.base = f"http://127.0.0.1:{self.runner.addresses[0][1]}"
        for target, value in ((icu_login, {"TOKEN": "/token", "DISCONNECT": "/disconnect"}), (aero, {"ICU": "/athlete/0"})):
            for name, path in value.items():
                patcher = patch.object(target, name, self.base + path)
                patcher.start()
                self.addCleanup(patcher.stop)
        self.browser = ClientSession()
        aero.pauses.clear()

    async def asyncTearDown(self):
        await icu_login.command({"action": "cancel"})
        await self.browser.close()
        await self.runner.cleanup()

    async def start(self):
        url = (await icu_login.command(START))["url"]
        self.assertTrue(url.startswith("https://intervals.icu/oauth/authorize?"))
        return dict(parse_qsl(urlsplit(url).query))

    async def visit(self, url, **params):
        async with self.browser.get(url, params=params) as response:
            return response.status, await response.text()

    async def test_sign_in(self):
        asked = await self.start()
        self.assertRegex(asked["redirect_uri"], r"^http://127\.0\.0\.1:\d+/intervals$")
        self.assertEqual([asked[k] for k in ("response_type", "client_id", "scope", "code_challenge_method")], ["code", "77", START["scope"], "S256"])
        waiting = asyncio.create_task(icu_login.command({"action": "wait"}))
        status, page = await self.visit(asked["redirect_uri"], code="a b&c", state=asked["state"])
        self.assertEqual((status, "Back to Aero" in page, "a b" in page), (200, True, False))
        self.assertEqual(await waiting, {"key": "oauth:t0ken"})
        ((method, path, _, form),) = self.asked
        verifier = form.pop("code_verifier")
        self.assertEqual((method, path), ("POST", "/token"))
        self.assertEqual(form, {"grant_type": "authorization_code", "client_id": "77", "code": "a b&c", "redirect_uri": asked["redirect_uri"]})
        self.assertEqual(base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("="), asked["code_challenge"])
        # Only once, and the page is gone.
        self.assertEqual(await icu_login.command({"action": "wait"}), {})
        with self.assertRaises(OSError):
            await self.visit(asked["redirect_uri"])

    async def test_other_pages_cannot_answer(self):
        asked = await self.start()
        url = asked["redirect_uri"]
        for params in ({"code": "a"}, {"code": "a", "state": "x"}, {"state": "x", "error": "access_denied"}, {}):
            self.assertEqual((await self.visit(url, **params))[0], 403)
        async with self.browser.get(url, params={"code": "a", "state": asked["state"]}, headers={"Host": "example.com"}) as response:
            self.assertEqual(response.status, 403)
        self.assertEqual(self.asked, [])
        waiting = asyncio.create_task(icu_login.command({"action": "wait"}))
        await asyncio.sleep(0)
        await icu_login.command({"action": "cancel"})
        self.assertEqual(await waiting, {})

    async def test_no_and_refusal(self):
        asked = await self.start()
        await self.visit(asked["redirect_uri"], error="access_denied")
        self.assertEqual(await icu_login.command({"action": "wait"}), {})
        for answer in ((400, {"error": "secret"}, {}), (200, {}, {}), (200, [], {})):
            self.answer = answer
            asked = await self.start()
            await self.visit(asked["redirect_uri"], code="a", state=asked["state"])
            with self.assertRaisesRegex(ValueError, r"^Intervals\.icu didn’t accept the sign-in \(HTTP \d+\)\. Try again\.$"):
                await icu_login.command({"action": "wait"})

    async def test_disconnect(self):
        await icu_login.command({"action": "disconnect", "key": "a key"})
        self.assertEqual(self.asked, [])
        await icu_login.command({"action": "disconnect", "key": "oauth:t0ken"})
        self.assertEqual(self.asked[0][:3], ("DELETE", "/disconnect", "Bearer t0ken"))

    async def test_pause_and_refusal(self):
        async def athlete(key):
            headers = {"Authorization": icu_login.authorization(key)}
            return await aero.fetch(self.browser, "GET", aero.ICU, headers=headers)

        self.answer = (200, {"name": "Rider"}, {})
        self.assertEqual(await athlete("oauth:t0ken"), {"name": "Rider"})
        self.assertEqual(self.asked[-1][2], "Bearer t0ken")
        await athlete("k")
        self.assertEqual(self.asked[-1][2], "Basic " + base64.b64encode(b"API_KEY:k").decode())
        self.answer = (401, {}, {})
        with self.assertRaisesRegex(ValueError, "ended the connection"):
            await athlete("oauth:t0ken")
        with self.assertRaisesRegex(ValueError, "refused the API key"):
            await athlete("k")
        before = len(self.asked)
        for headers, minutes in (({"Retry-After": "90"}, 2), ({}, 15), ({"Retry-After": "999999"}, 360)):
            aero.pauses.clear()
            self.answer = (429, {}, headers)
            for _ in range(2):
                with self.assertRaisesRegex(ValueError, f"asks for a pause. Again in {minutes} min"):
                    await athlete("k")
        self.assertEqual(len(self.asked), before + 3)
        self.answer = (200, {}, {})
        await athlete("another")


if __name__ == "__main__":
    unittest.main()
