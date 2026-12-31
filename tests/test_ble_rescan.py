"""Repeat discovery and connection races without a physical radio."""

import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from bleak.uuids import normalize_uuid_16

from trainer import Trainer


async def no_cache():
    if False:
        yield None


def snapshot(*keys):
    return {
        key: (
            SimpleNamespace(address=key, name=key),
            SimpleNamespace(
                service_uuids=[
                    normalize_uuid_16(
                        {"kickr": 0x1826, "meter": 0x1818, "strap": 0x180D}[key]
                    )
                ],
                rssi=-60,
            ),
        )
        for key in keys
    }


def client(key):
    return SimpleNamespace(
        address=key,
        is_connected=True,
        connect=AsyncMock(),
        disconnect=AsyncMock(),
        start_notify=AsyncMock(),
        services=SimpleNamespace(get_characteristic=lambda c: True),
        read_gatt_char=AsyncMock(return_value=bytes(8)),
    )


class Discovery(unittest.IsolatedAsyncioTestCase):
    async def test_repeat_scans_retain_current_handles_and_prune_missing_only(self):
        t = Trainer()
        first = snapshot("kickr", "meter", "strap")
        again = snapshot("kickr", "meter")
        final = snapshot("kickr", "meter", "strap")
        t.listing["ant:11:12"] = {"roles": ["power"]}
        with (
            patch("trainer.known", no_cache),
            patch(
                "trainer.BleakScanner.discover",
                AsyncMock(side_effect=[first, again, final]),
            ),
        ):
            for scan in (first, again, final):
                self.assertEqual(set(await t.scan()), set(scan))
                self.assertEqual(set(t.devices), set(scan))
                self.assertEqual(set(t.last_seen), set(scan))
                self.assertIn("ant:11:12", t.listing)
                for key in scan:
                    self.assertIs(t.devices[key], scan[key][0])
        with patch(
            "trainer.BleakClient", side_effect=lambda d, **kw: client(d.address)
        ) as factory:
            for role, key in [
                ("trainer", "kickr"),
                ("power", "meter"),
                ("belt", "strap"),
            ]:
                await t.connect(role, key)
                self.assertIs(factory.call_args.args[0], final[key][0])
        self.assertEqual(set(t.status()["devices"]), {"trainer", "power", "belt"})

    async def test_manual_setup_preempts_a_background_strap_retry(self):
        t = Trainer()
        t.wanted["belt"] = "strap"
        t.devices["kickr"] = snapshot("kickr")["kickr"][0]
        started = asyncio.Event()

        async def hanging():
            started.set()
            await asyncio.Future()

        strap = client("strap")
        strap.connect = hanging
        with (
            patch(
                "trainer.BleakScanner.find_device_by_address",
                AsyncMock(return_value=snapshot("strap")["strap"][0]),
            ),
            patch("trainer.BleakClient", side_effect=[strap, client("kickr")]),
        ):
            retry = asyncio.create_task(t.maintain_links())
            await asyncio.wait_for(started.wait(), 1)
            await asyncio.wait_for(t.connect("trainer", "kickr"), 1)
            await retry
            self.assertIn("trainer", t.clients)
            self.assertNotIn("belt", t.clients)
            self.assertNotIn("belt", t.connecting)
            strap.disconnect.assert_awaited_once()
            await t.connect("belt", "")
            self.assertNotIn("belt", t.wanted)

    async def test_initial_timeout_retries_once_then_waits_for_manual_retry(self):
        t = Trainer()
        device = snapshot("strap")["strap"][0]
        t.devices["strap"] = device
        strap = client("strap")
        strap.connect = AsyncMock(side_effect=[TimeoutError(), TimeoutError(), None])
        with (
            patch(
                "trainer.BleakScanner.find_device_by_address",
                AsyncMock(return_value=device),
            ),
            patch("trainer.BleakClient", return_value=strap),
        ):
            await t.connect("belt", "strap")
            t.next_retry.clear()
            await t.maintain_links()
            await t.maintain_links()
            self.assertEqual(strap.connect.await_count, 2)
            self.assertEqual(t.status()["manualRetry"], ["belt"])
            await t.connect("belt", "strap")
            self.assertEqual(t.status()["manualRetry"], [])
            self.assertIn("belt", t.clients)
