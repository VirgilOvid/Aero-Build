import asyncio
import re
import unittest
from pathlib import Path
from unittest.mock import patch

from aiohttp import ClientSession, web

import coros


HOSTS = coros.HOSTS


class CorosTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        """A COROS of its own."""
        self.asked = []
        self.answer = web.Response(text="{}", content_type="application/json")

        async def reply(req):
            self.asked.append((req.method, req.path, dict(req.headers), await req.text()))
            return self.answer

        app = web.Application()
        app.router.add_route("*", "/{path:.*}", reply)
        self.runner = web.AppRunner(app)
        await self.runner.setup()
        await web.TCPSite(self.runner, "127.0.0.1", 0).start()
        self.base = f"http://127.0.0.1:{self.runner.addresses[0][1]}/"
        patcher = patch.object(coros, "HOSTS", (self.base,))
        patcher.start()
        self.addCleanup(patcher.stop)
        self.browser = ClientSession()

    async def asyncTearDown(self):
        await coros.command({"action": "cancel"})
        await self.browser.close()
        await self.runner.cleanup()

    def send(self, path="mcp", **more):
        return coros.command({"action": "send", "url": self.base + path, "method": "POST", "body": "{}", **more})

    async def visit(self, url, **params):
        async with self.browser.get(url, params=params) as response:
            return response.status, await response.text()

    async def test_request(self):
        self.answer = web.Response(
            status=307,
            text="data: “é”\n\n",
            headers={"Content-Type": "text/event-stream; charset=utf-8", "Location": "https://mcpeu.coros.com/mcp", "Mcp-Session-Id": "s1", "Set-Cookie": "a=b"},
        )
        reply = await self.send(body='{"a":"é"}', headers={"Authorization": "Bearer t", "Content-Type": "application/json", "Host": "example.com", "X-Other": "1"})
        self.assertEqual(reply, {"status": 307, "type": "text/event-stream; charset=utf-8", "location": "https://mcpeu.coros.com/mcp", "session": "s1", "text": "data: “é”\n\n"})
        ((method, path, headers, body),) = self.asked
        self.assertEqual((method, path, body), ("POST", "/mcp", '{"a":"é"}'))
        self.assertEqual((headers["Authorization"], headers["Content-Type"]), ("Bearer t", "application/json"))
        self.assertNotIn("X-Other", headers)
        self.assertNotEqual(headers["Host"], "example.com")
        self.answer = web.Response(text="ok")
        self.assertEqual((await self.send("page", method="GET", body=None))["status"], 200)
        self.assertEqual(self.asked[1][0], "GET")

    async def test_only_coros(self):
        for more in ({"url": "https://example.com/mcp"}, {"url": "http://mcp.coros.com/mcp"}, {"url": self.base[:-1] + ".example.com/"}, {"method": "DELETE"}):
            with self.assertRaisesRegex(ValueError, "Unknown address"):
                await self.send(**more)
        self.assertEqual(self.asked, [])

    async def test_same_hosts_as_the_page(self):
        text = (Path(__file__).parent.parent / "shared" / "coros.ts").read_text()
        names = re.findall(r'"(mcp\w*)"', text)
        self.assertEqual(HOSTS, tuple(f"https://{name}.coros.com/" for name in names))

    async def test_no_connection_and_too_large(self):
        with patch.object(coros, "MOST", 10):
            self.answer = web.Response(text="x" * 11)
            with self.assertRaisesRegex(ValueError, "too large"):
                await self.send()
        await self.runner.cleanup()
        with self.assertRaisesRegex(ValueError, "Could not reach COROS"):
            await self.send()

    async def test_way_back(self):
        back = (await coros.command({"action": "start", "state": "s"}))["back"]
        self.assertRegex(back, r"^http://127\.0\.0\.1:\d+/coros$")
        waiting = asyncio.create_task(coros.command({"action": "wait", "state": "s"}))
        for params in ({"code": "a"}, {"code": "a", "state": "x"}, {"error": "access_denied"}, {}):
            self.assertEqual((await self.visit(back, **params))[0], 403)
        async with self.browser.get(back, params={"code": "a", "state": "s"}, headers={"Host": "example.com"}) as response:
            self.assertEqual(response.status, 403)
        status, page = await self.visit(back, code="a b&c", state="s")
        self.assertEqual((status, "Back to Aero" in page, "a b" in page), (200, True, False))
        self.assertEqual(await waiting, {"code": "a b&c"})
        # Only once, and the page is gone.
        self.assertEqual(await coros.command({"action": "wait", "state": "s"}), {})
        with self.assertRaises(OSError):
            await self.visit(back)

    async def test_no_cancel_and_another_one(self):
        back = (await coros.command({"action": "start", "state": "s"}))["back"]
        await self.visit(back, error="access_denied", state="s")
        self.assertEqual(await coros.command({"action": "wait", "state": "s"}), {})
        await coros.command({"action": "start", "state": "s"})
        waiting = asyncio.create_task(coros.command({"action": "wait", "state": "s"}))
        await asyncio.sleep(0)
        await coros.command({"action": "start", "state": "t"})
        self.assertEqual(await waiting, {})
        self.assertEqual(await coros.command({"action": "wait", "state": "s"}), {})
        waiting = asyncio.create_task(coros.command({"action": "wait", "state": "t"}))
        await asyncio.sleep(0)
        await coros.command({"action": "cancel"})
        self.assertEqual(await waiting, {})
        with patch.object(coros, "LONGEST", 0.05):
            await coros.command({"action": "start", "state": "u"})
            self.assertEqual(await coros.command({"action": "wait", "state": "u"}), {})


if __name__ == "__main__":
    unittest.main()
