"""account.py and storage.py for tests/account-device.mjs, without the web server in
between. Reads one JSON request per line and answers with one line."""

import asyncio
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from account import Account
from catalog import local_files
from storage import record


async def main():
    account = Account()

    async def answer(op, body):
        if op == "account":
            return await account.command(body)
        if op == "record":
            return record(body)
        return local_files(body)

    while line := await asyncio.to_thread(sys.stdin.readline):
        request = json.loads(line)
        try:
            reply = {"value": await answer(request["op"], request["body"])}
        except ValueError as error:
            reply = {"error": str(error)}
        print(json.dumps(reply), flush=True)
    await account.stop()


asyncio.run(main())
