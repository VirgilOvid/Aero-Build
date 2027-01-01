"""The computer's side of the rider's account: requests to the server (server/app.ts),
and the data that syncs. account.mjs decides when. The device's key never reaches the
screens. As mobile/account.ts on Android.

The key is in a private file next to the rides. It opens no more than what is in that
folder already, so it needs no keyring, and any other device can sign this one out.
"""

import asyncio
import json
import re
import socket
from contextlib import suppress

from aiohttp import ClientError, ClientSession, ClientTimeout

from catalog import LIBRARY
from storage import BASE, account_data, change_account_data, record
from sync import MAX_PACKED, Refused, good_ride, pack, text, unpack, write_private

OFFLINE = "Can’t reach the account. Check the internet connection."


class Account:
    def __init__(self, base=BASE):
        self.file = base / "account.json"
        self.session = None
        self.over = False
        self.saved = None
        with suppress(OSError, ValueError, TypeError, KeyError):
            saved = json.loads(self.file.read_text())
            if all(text(saved[k]) for k in ("server", "key", "email", "account")):
                self.saved = saved

    async def stop(self):
        """Also ends what still waits for the server."""
        self.over = True
        session, self.session = self.session, None
        if session:
            await session.close()

    def forget(self):
        self.saved = None
        self.file.unlink(missing_ok=True)

    async def ask(self, server, method, path, key="", body=None, data=None):
        """Returns the status and the body of the answer."""
        headers = {"Authorization": "Bearer " + key} if key else {}
        if data is not None:
            headers["Content-Type"] = "application/gzip"
        if self.over:
            raise ValueError(OFFLINE)
        if not self.session:
            self.session = ClientSession(timeout=ClientTimeout(total=60, connect=20))
        try:
            # Never follow a redirect with the key or a password.
            async with self.session.request(
                method, server + path, headers=headers, json=body, data=data, allow_redirects=False
            ) as response:
                return response.status, await response.read()
        except (ClientError, TimeoutError) as error:
            raise ValueError(OFFLINE) from error

    @staticmethod
    def refusal(data):
        try:
            return ValueError(str(json.loads(data)["error"])[:200])
        except (ValueError, TypeError, KeyError):
            return ValueError("The account isn’t available. Try again later.")

    async def request(self, method, path, body=None, data=None, missing=False):
        """With the key of this computer. The account may not know it any more."""
        saved = self.saved
        if not saved:
            raise ValueError("Sign in first")
        status, answer = await self.ask(saved["server"], method, path, saved["key"], body, data)
        if status == 200:
            return answer
        if status == 404 and missing:
            return None
        if status == 401 and saved is self.saved:
            self.forget()
        raise self.refusal(answer)

    @staticmethod
    def check(server):
        """The address goes to no other server than an encrypted one."""
        if not re.fullmatch(r"https://[\w.-]+(:\d+)?|http://127\.0\.0\.1:\d+", server):
            raise ValueError("Unknown server")
        return server

    async def sign_in(self, body, path):
        server = self.check(body["server"])
        sent = {k: body.get(k) for k in ("email", "password", "code", "agreed")}
        sent["device"] = {"name": socket.gethostname()[:60], "platform": "desktop"}
        status, answer = await self.ask(server, "POST", path, body=sent)
        if status != 200:
            raise self.refusal(answer)
        reply = json.loads(answer)
        # What another account had is of no use for this one.
        if reply["account"] != body.get("keep"):
            await asyncio.to_thread(change_account_data, {}, {}, None, forget=True)
        saved = {"server": server, "email": body["email"], "key": reply["key"], "account": reply["account"]}
        write_private(self.file, json.dumps(saved).encode())
        self.saved = saved
        return {"email": saved["email"], "account": saved["account"]}

    async def send(self, ride_id):
        data = await asyncio.to_thread(record, {"action": "get", "id": ride_id})
        if not data:
            raise ValueError("A ride is missing on this computer")
        recording = {"samples": data.get("samples"), "workout": data.get("workout")}
        packed = await asyncio.to_thread(pack, recording)
        await self.request("PUT", "/v1/recordings/" + ride_id, data=packed)

    async def add(self, ride_id, log):
        """Whether the ride is here now. One that can't be read is left out."""
        packed = await self.request("GET", "/v1/recordings/" + ride_id, missing=True)
        # It was deleted meanwhile.
        if packed is None or len(packed) > MAX_PACKED:
            return False

        def save():
            try:
                data = {**unpack(packed), "log": log}
            except Refused:
                return False
            if not good_ride(ride_id, data):
                return False
            data = {k: data.get(k) for k in ("samples", "workout", "log")}
            record({"action": "add", "id": ride_id, "data": data})
            return True

        return await asyncio.to_thread(save)

    async def command(self, body):
        action = body.get("action")
        if action == "status":
            return {k: self.saved and self.saved[k] for k in ("email", "account")}
        if action == "create":
            return await self.sign_in(body, "/v1/accounts")
        if action == "sign-in":
            return await self.sign_in(body, "/v1/devices")
        if action == "recover":
            return await self.sign_in(body, "/v1/password")
        if action == "code":
            server = self.check(body["server"])
            sent = {"email": body["email"], "for": body["for"]}
            status, answer = await self.ask(server, "POST", "/v1/codes", body=sent)
            if status != 200:
                raise self.refusal(answer)
            return {}
        if action == "report":
            # Without the key: nobody has to know whose error it was.
            status, answer = await self.ask(self.check(body["server"]), "POST", "/v1/faults", body=body["fault"])
            if status != 200:
                raise self.refusal(answer)
            return {}
        if action == "overview":
            return json.loads(await self.request("GET", "/v1/account"))
        if action == "remove":
            await self.request("DELETE", "/v1/devices/" + body["device"])
        elif action == "password":
            sent = {"current": body["current"], "password": body["password"]}
            await self.request("PUT", "/v1/account/password", sent)
        elif action in ("sign-out", "delete"):
            if action == "delete":
                await self.request("POST", "/v1/account/delete", {"password": body["password"]})
            else:
                # Without a connection the key stays valid, but this computer forgets it.
                with suppress(ValueError):
                    await self.request("DELETE", "/v1/devices/this")
            self.forget()
            await asyncio.to_thread(change_account_data, {}, {}, None, forget=True)
        elif action == "local":
            return await asyncio.to_thread(account_data)
        elif action == "apply":
            await asyncio.to_thread(self.apply, body)
        elif action == "sync":
            sent = {"since": body["since"], "changes": body["changes"]}
            return json.loads(await self.request("POST", "/v1/sync", sent))
        elif action == "login":
            sent = {k: body[k] for k in ("since", "login", "age") if k in body}
            answer = await self.request("POST", "/v1/logins/" + body["service"], sent, missing=True)
            # Without an answer this server can't keep it, so it stays on the computer.
            return json.loads(answer) if answer else {}
        elif action == "send":
            await self.send(body["id"])
        elif action == "add":
            return {"added": await self.add(body["id"], body["log"])}
        else:
            raise ValueError("Unknown action")
        return {}

    @staticmethod
    def apply(body):
        # A phone or the rider can change the imported workouts too.
        with LIBRARY:
            change_account_data(body.get("workouts") or {}, body.get("rides") or {}, body.get("state"))
