"""Sign in to Intervals.icu in the rider's browser, without a secret in Aero (OAuth with PKCE).

The browser comes back to a page that only this computer has, for as long as the sign-in takes.
"""
import asyncio
import base64
import hashlib
import secrets
from contextlib import suppress
from urllib.parse import urlencode

from aiohttp import ClientError, ClientSession, ClientTimeout, encode_basic_auth, web

TOKEN = "https://intervals.icu/api/oauth/token"
DISCONNECT = "https://intervals.icu/api/v1/disconnect-app"
SIGNED = "oauth:"  # As in shared/icu.ts
LONGEST = 15 * 60
PAGE = """<!doctype html><html lang="en"><meta charset="utf-8"><title>Aero</title>
<body style="background:#000;color:#fff;font:20px/1.5 system-ui,sans-serif;text-align:center;padding-top:30vh">
<p>Back to Aero</p></body></html>"""

_running = None


def authorization(key):
    """For a request: what came from a sign-in, or the rider's own API key."""
    if key.startswith(SIGNED):
        return "Bearer " + key[len(SIGNED) :]
    return encode_basic_auth("API_KEY", key)


async def _disconnect(key):
    """Aero leaves the list of apps there. Without a connection, the rider can do it there."""
    with suppress(ClientError, TimeoutError):
        async with ClientSession(timeout=ClientTimeout(total=15)) as session, session.delete(
            DISCONNECT, headers={"Authorization": authorization(key)}, allow_redirects=False
        ):
            pass


async def _sign_in(app, state, verifier, ready):
    back = asyncio.get_running_loop().create_future()

    async def callback(req):
        query = req.query
        code = query.get("code")
        # A "no" can come back without the state.
        ours = secrets.compare_digest(query.get("state", "").encode(), state.encode())
        if req.host != host or not (ours or (not code and "error" in query and "state" not in query)):
            raise web.HTTPForbidden()
        if not back.done():
            back.set_result(code)
        return web.Response(text=PAGE, content_type="text/html", headers={"Cache-Control": "no-store"})

    server = web.Application()
    server.router.add_get("/intervals", callback)
    runner = web.AppRunner(server, access_log=None, shutdown_timeout=2)
    await runner.setup()
    try:
        await web.TCPSite(runner, "127.0.0.1", 0).start()
        host = f"127.0.0.1:{runner.addresses[0][1]}"
        ready.set_result(f"http://{host}/intervals")
        code = await asyncio.wait_for(back, LONGEST)
    except TimeoutError:
        return {}
    finally:
        # The page is on its way.
        await runner.cleanup()
    if not code:
        return {}
    form = {
        "grant_type": "authorization_code",
        "client_id": app,
        "code": code,
        "code_verifier": verifier,
        "redirect_uri": ready.result(),
    }
    try:
        async with ClientSession(timeout=ClientTimeout(total=30)) as session, session.post(
            TOKEN, data=form, allow_redirects=False
        ) as response:
            reply = await response.json(content_type=None) if response.status == 200 else None
    except (ClientError, TimeoutError):
        raise ValueError("Could not reach Intervals.icu. Check the internet connection.") from None
    token = reply.get("access_token") if isinstance(reply, dict) else None
    if not token or not isinstance(token, str):
        raise ValueError(f"Intervals.icu didn’t accept the sign-in (HTTP {response.status}). Try again.")
    return {"key": SIGNED + token}


async def _stop():
    global _running
    task, _running = _running, None
    if task and not task.done():
        task.cancel()
        await asyncio.wait([task])


async def command(body):
    global _running
    action = body["action"]
    if action == "start":
        await _stop()
        state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
        ready = asyncio.get_running_loop().create_future()
        task = _running = asyncio.create_task(_sign_in(str(body["app"]), state, verifier, ready))
        await asyncio.wait([task, ready], return_when=asyncio.FIRST_COMPLETED)
        if not ready.done():
            await task  # No free port
        challenge = hashlib.sha256(verifier.encode()).digest()
        query = {
            "response_type": "code",
            "client_id": str(body["app"]),
            "redirect_uri": ready.result(),
            "scope": str(body["scope"]),
            "state": state,
            "code_challenge": base64.urlsafe_b64encode(challenge).decode().rstrip("="),
            "code_challenge_method": "S256",
        }
        return {"url": str(body["authorize"]) + "?" + urlencode(query)}
    if action == "cancel":
        await _stop()
        return {}
    if action == "disconnect":
        if body["key"].startswith(SIGNED):
            await _disconnect(body["key"])
        return {}
    task = _running
    if not task:
        return {}
    await asyncio.wait([task])
    if task is _running:
        _running = None
    return {} if task.cancelled() else task.result()
