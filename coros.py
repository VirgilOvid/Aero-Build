"""The computer's part of the connection to COROS (coros.mjs): requests that a page can't make by
itself, and the page that the browser comes back to, which only this computer has."""
import asyncio
import secrets
from contextlib import suppress

from aiohttp import ClientError, ClientSession, ClientTimeout, web

from icu_login import LONGEST, PAGE

# The only addresses that get a login of COROS, as in shared/coros.ts
HOSTS = tuple(f"https://{name}.coros.com/" for name in ("mcp", "mcpus", "mcpeu", "mcpcn"))
HEADERS = {"Accept", "Authorization", "Content-Type", "MCP-Protocol-Version", "Mcp-Session-Id"}
# The file of a long workout is a few megabytes.
MOST = 50_000_000

_running = None


async def _send(body):
    url, method = str(body["url"]), body["method"]
    if not url.startswith(HOSTS) or method not in ("GET", "POST"):
        raise ValueError("Unknown address")
    headers = {name: str(value) for name, value in (body.get("headers") or {}).items() if name in HEADERS}
    data = body.get("body")
    try:
        async with ClientSession(timeout=ClientTimeout(total=60)) as session, session.request(
            method, url, headers=headers, data=None if data is None else str(data).encode(), allow_redirects=False
        ) as response:
            text = bytearray()
            async for part in response.content.iter_chunked(65536):
                text += part
                if len(text) > MOST:
                    raise ValueError("The workout is too large")
            return {
                "status": response.status,
                "type": response.headers.get("Content-Type", ""),
                "location": response.headers.get("Location", ""),
                "session": response.headers.get("Mcp-Session-Id", ""),
                "text": text.decode(errors="replace"),
            }
    except (ClientError, TimeoutError):
        raise ValueError("Could not reach COROS. Check the internet connection.") from None


async def _wait(state, ready):
    """Until the browser is back with the answer to this sign-in."""
    back = asyncio.get_running_loop().create_future()

    async def callback(req):
        query = req.query
        ours = secrets.compare_digest(query.get("state", "").encode(), state.encode())
        if req.host != host or not ours:
            raise web.HTTPForbidden()
        if not back.done():
            back.set_result(query.get("code"))
        return web.Response(text=PAGE, content_type="text/html", headers={"Cache-Control": "no-store"})

    server = web.Application()
    server.router.add_get("/coros", callback)
    runner = web.AppRunner(server, access_log=None, shutdown_timeout=2)
    await runner.setup()
    try:
        await web.TCPSite(runner, "127.0.0.1", 0).start()
        host = f"127.0.0.1:{runner.addresses[0][1]}"
        ready.set_result(f"http://{host}/coros")
        code = await asyncio.wait_for(back, LONGEST)
        return {"code": code} if code else {}
    except TimeoutError:
        return {}
    finally:
        # The page is on its way.
        await runner.cleanup()


async def _stop():
    global _running
    (task, _), _running = _running or (None, ""), None
    if task and not task.done():
        task.cancel()
        with suppress(asyncio.CancelledError):
            await asyncio.wait([task])


async def command(body):
    global _running
    action = body["action"]
    if action == "send":
        return await _send(body)
    if action == "start":
        await _stop()
        ready = asyncio.get_running_loop().create_future()
        task = asyncio.create_task(_wait(str(body["state"]), ready))
        _running = task, body["state"]
        await asyncio.wait([task, ready], return_when=asyncio.FIRST_COMPLETED)
        if not ready.done():
            await task  # No free port
        return {"back": ready.result()}
    if action == "cancel":
        await _stop()
        return {}
    task, state = _running or (None, "")
    if not task or state != body.get("state"):
        return {}
    await asyncio.wait([task])
    if _running and task is _running[0]:
        _running = None
    return {} if task.cancelled() else task.result()
