import asyncio
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import aero
import storage
from trainer import Trainer

ANN = "0123456789ab"


async def ask(op, **body):
    req = MagicMock(method="POST", match_info={"op": op}, json=AsyncMock(return_value=body))
    res = await aero.api(req)
    return res.status, json.loads(res.body)


class RiderTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        home = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.home = home
        for name, value in {
            "storage.BASE": home,
            "storage.DB": home / "rides.sqlite3",
            "storage.FITS": "",
            "aero.rider": "",
            "aero.trainer": Trainer(),
            "aero.account": aero.Account(home),
            "aero.phones": aero.PhoneSync(home),
        }.items():
            self.enterContext(patch(name, value))
        self.enterContext(patch.dict("os.environ", {"AERO_TEST": "1"}))

    async def test_each_rider_has_own_rides_account_and_folder(self):
        ride = {"log": {"id": "mine", "start": 1710000000000}, "samples": []}
        await ask("record", action="finish", id="mine", data=ride)
        (self.home / "account.json").write_text(
            json.dumps({"server": "https://example.com", "key": "k", "email": "a@example.com", "account": "A"})
        )
        aero.account = aero.Account(self.home)
        status, state = await ask("rider", id=ANN, name="Ann: 1/2")
        self.assertEqual((status, state["fitDir"]), (200, str(self.home / "rides" / "Ann 1 2")))
        self.assertEqual((await ask("record", action="logs"))[1], [])
        self.assertIsNone((await ask("account", action="status"))[1]["email"])
        await ask("record", action="finish", id="hers", data={**ride, "log": {"id": "hers", "start": 1}})
        # A new name only moves the folder.
        self.assertEqual((await ask("rider", id=ANN, name="con"))[1]["fitDir"], str(self.home / "rides" / "Rider 0123"))
        self.assertEqual([x["id"] for x in (await ask("record", action="logs"))[1]], ["hers"])
        await ask("rider", id="", name="Ben")
        self.assertEqual([x["id"] for x in (await ask("record", action="logs"))[1]], ["mine"])
        self.assertEqual((await ask("account", action="status"))[1]["email"], "a@example.com")
        self.assertEqual((await ask("status"))[1]["fitDir"], str(self.home / "rides"))

    async def test_only_known_ids_and_never_during_a_ride(self):
        for bad in ("../x", "ABC", None, ANN + "0", ANN + "\n"):
            self.assertEqual((await ask("rider", id=bad))[0], 400)
        aero.trainer.owner = "ride"
        status, body = await ask("rider", id=ANN)
        self.assertEqual(status, 400)
        self.assertIn("Finish the ride first", body["error"])
        self.assertEqual(storage.DB.parent, self.home)

    async def test_what_still_runs_ends_in_the_files_of_its_own_rider(self):
        async def slow(body):
            await asyncio.sleep(0.2)
            storage.record({"action": "finish", "id": "late", "data": {"log": {"id": "late", "start": 1}, "samples": []}})
            return {}

        with patch.object(aero.account, "command", slow):
            late = asyncio.create_task(ask("account"))
            await asyncio.sleep(0.05)
            await ask("rider", id=ANN)
            await late
        self.assertEqual((await ask("record", action="logs"))[1], [])
        await ask("rider", id="")
        self.assertEqual([x["id"] for x in (await ask("record", action="logs"))[1]], ["late"])

    async def test_the_belt_is_the_riders_and_the_trainer_is_everyones(self):
        t = aero.trainer
        shared = self.home / "sensors.json"
        row = lambda name, role: {"address": name, "name": name, "roles": [role]}
        shared.write_text(json.dumps({"trainer": row("KICKR", "trainer"), "belt": row("Ben belt", "belt")}))
        t.remember(shared)
        belt = MagicMock(is_connected=True, disconnect=AsyncMock())
        trainer = MagicMock(is_connected=True, disconnect=AsyncMock())
        t.clients.update(belt=belt, trainer=trainer)
        await ask("rider", id=ANN)
        belt.disconnect.assert_awaited_once()
        trainer.disconnect.assert_not_called()
        self.assertEqual(t.wanted, {"trainer": "KICKR"})
        # Ann's belt, and a new power meter for everyone.
        t.listing.update({"Ann belt": row("Ann belt", "belt"), "Pedals": row("Pedals", "power")})
        t.wanted.update(belt="Ann belt", power="Pedals")
        t.save_sensors()
        self.assertEqual(json.loads(shared.read_text())["belt"]["address"], "Ben belt")
        await ask("rider", id="")
        self.assertEqual(t.wanted, {"trainer": "KICKR", "belt": "Ben belt", "power": "Pedals"})
        await ask("rider", id=ANN)
        self.assertEqual(t.wanted, {"trainer": "KICKR", "belt": "Ann belt", "power": "Pedals"})
