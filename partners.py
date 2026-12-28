"""Read-only desktop partner connections. Credentials never enter the renderer."""
import asyncio
import hashlib
import base64
import os
import secrets
import time
import webbrowser
from datetime import date
from urllib.parse import urlencode

from aiohttp import ClientSession, ClientTimeout, web

PROVIDERS = {
    "Wahoo": ("https://api.wahooligan.com/oauth/authorize", "https://api.wahooligan.com/oauth/token",
              "https://api.wahooligan.com/v1/workouts", "workouts_read"),
    "TrainingPeaks": ("https://oauth.trainingpeaks.com/OAuth/Authorize", "https://oauth.trainingpeaks.com/oauth/token",
                      "https://api.trainingpeaks.com/v2/workouts", "workouts:read"),
}
_sessions = {}
_pending = {}


def config(provider):
    prefix = "AERO_" + provider.upper() + "_"
    return tuple(os.environ.get(prefix + k, "") for k in ("CLIENT_ID", "CLIENT_SECRET"))


async def request(session, method, url, **kw):
    for n in range(3):
        async with session.request(method, url, allow_redirects=False, **kw) as r:
            if r.status in (429, 502, 503, 504) and n < 2 and method == "GET":
                await asyncio.sleep(2 ** n)
                continue
            if r.status != 200:
                raise ValueError(f"Provider returned HTTP {r.status}. Check authorization.")
            return await r.json()


async def authorize(key):
    provider = key[1]
    auth, token, _, scope = PROVIDERS[provider]
    client, secret = config(provider)
    if not client or (provider != "Wahoo" and not secret):
        raise ValueError("Partner approval and server credentials required")
    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    consent = {"code_challenge": challenge, "code_challenge_method": "S256"} if provider == "Wahoo" else {}
    exchange = {"code_verifier": verifier} if consent else {"client_secret": secret}
    redirect = "http://127.0.0.1:18739/callback"
    done = asyncio.get_running_loop().create_future()

    async def callback(req):
        if done.done() or req.host != "127.0.0.1:18739" or req.query.get("state") != state:
            raise web.HTTPForbidden()
        done.set_result(req.query.get("code"))
        return web.Response(text="Return to Aero to check connection status.", headers={"Cache-Control": "no-store"})

    app = web.Application()
    app.router.add_get("/callback", callback)
    runner = web.AppRunner(app, access_log=None)
    await runner.setup()
    try:
        await web.TCPSite(runner, "127.0.0.1", 18739).start()
        url = auth + "?" + urlencode(dict(client_id=client, response_type="code", scope=scope,
                                        redirect_uri=redirect, state=state, **consent))
        await asyncio.to_thread(webbrowser.open, url)
        code = await asyncio.wait_for(done, 180)
        if not code:
            raise ValueError("Authorization declined")
        async with ClientSession(timeout=ClientTimeout(total=25)) as session:
            data = await request(session, "POST", token, data=dict(client_id=client, **exchange,
                                 code=code, redirect_uri=redirect, grant_type="authorization_code"))
            _sessions[key] = (data["access_token"], time.time() + int(data.get("expires_in", 3600)))
    finally:
        await runner.cleanup()


def normalize(provider, row):
    if provider == "Wahoo":
        s = row.get("workout_summary") or {}
        if row.get("workout_type_id") not in (0, 11, 12, 13, 14, 15, 16, 49, 61, 68, 70):
            return None
        result = dict(start=row.get("starts"), seconds=float(s.get("duration_active_accum") or 0),
                      meters=float(s.get("distance_accum") or 0), avgWatts=float(s.get("power_avg") or 0) or None,
                      tss=float(s.get("power_bike_tss_last") or 0) or None)
    else:
        if str(row.get("WorkoutType", "")).lower() not in ("bike", "cycling", "mtb"):
            return None
        result = dict(start=row.get("StartTime") or row.get("WorkoutDay"), seconds=float(row.get("TotalTime") or 0)*3600,
                      meters=row.get("Distance"), avgWatts=row.get("PowerAverage"), tss=row.get("TssActual"))
    if not result["start"] or not result["seconds"] or len(result["start"]) < 16:
        return None
    result.update(name=row.get("name") or row.get("Title") or provider, externalId=str(row.get("id") or row["Id"]))
    return result


async def partner(body, rider):
    provider = body["provider"]
    if provider not in PROVIDERS:
        raise ValueError("Unknown provider")
    key = (rider, provider)
    action = body["action"]
    task = _pending.get(key)
    if action == "disconnect":
        if task:
            task.cancel()
        _pending.pop(key, None)
        _sessions.pop(key, None)
        return {}
    if action == "connect":
        if any(not t.done() for t in _pending.values()):
            raise ValueError("Finish the current authorization first")
        _pending[key] = asyncio.create_task(authorize(key))
        return {}
    if task and task.done():
        _pending.pop(key)
        await task
    token, expiry = _sessions.get(key, ("", 0))
    if action == "status":
        return dict(configured=bool(config(provider)[0]) if provider=="Wahoo" else all(config(provider)), connected=expiry>time.time(), pending=bool(task and not task.done()))
    if action != "read" or time.time() >= expiry:
        raise ValueError("Connect again to read workouts")
    start, end = (date.fromisoformat(body[k]) for k in ("from", "day"))
    if not 0 <= (end-start).days <= 30:
        raise ValueError("Use a range up to 31 days")
    url = PROVIDERS[provider][2]
    headers = {"Authorization": "Bearer " + token}
    rows = []
    async with ClientSession(timeout=ClientTimeout(total=25)) as session:
        if provider == "TrainingPeaks":
            rows = await request(session, "GET", f"{url}/{start}/{end}", headers=headers)
        else:
            for page in range(1, 101):
                data = await request(session, "GET", url, headers=headers, params={"page":page, "per_page":100})
                items = data["workouts"]
                rows.extend(items)
                if not items or page * int(data.get("per_page", 100)) >= int(data.get("total", 1000000)) or all((r.get("starts") or "9999")[:10]<str(start) for r in items):
                    break
            else:
                raise ValueError("Wahoo pagination limit reached")
    return [a for row in rows if (a:=normalize(provider,row)) and str(start)<=a["start"][:10]<=str(end)]
