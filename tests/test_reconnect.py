"""Radio regression tests. No real dongle, trainer or elapsed 20 minute wait."""

import asyncio
import time
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, call, patch

from openant.base.driver import AdvancedOptions
from openant.base.message import Message

from aero import api
from ant import AntLink, Radio, TransferError, fec
from trainer import SETUP_WINDOW, Trainer


class RadioTests(unittest.IsolatedAsyncioTestCase):
    def test_scan_and_tracking_channels_never_trade_assignments(self):
        r = Radio()
        r.node = node = MagicMock()
        node.advanced_options = {AdvancedOptions.LowPrioritySearchNEnabled}
        scan, tracking = MagicMock(id=0), MagicMock(id=1)
        node.new_channel.side_effect = [scan, tracking]
        for _ in range(3):
            a = r.allocate(0, 0, lambda frame: None)
            r.release(a)
            b = r.allocate(17, 123, lambda frame: None)
            self.assertIs(b, tracking)
            self.assertIsNot(a, b)
            r.release(b)
        self.assertEqual(
            node.new_channel.call_args_list, [call(0x40, 0, 1), call(0, 0, None)]
        )
        tracking.set_id.assert_called_with(123, 17, 0)
        tracking.set_search_timeout.assert_called_with(0)
        sent = node.ant.write_message.call_args.args[0]
        self.assertEqual(sent._id, Message.ID.LOW_PRIORITY_CHANNEL_SEARCH_TIMEOUT)
        self.assertEqual(bytes(sent._data), b"\x01\xff")

    def link(self):
        r = Radio()
        r.present = True
        r.node = object()
        link = r.links["trainer"] = AntLink(r, "trainer", "ant:17:123")
        link.last = time.monotonic()
        return link

    async def test_only_a_definitively_lost_frame_is_retried_once(self):
        link = self.link()
        link._transfer = AsyncMock(side_effect=[TransferError(), None])
        await link.send("erg", 50)
        self.assertEqual(
            link._transfer.await_args_list, [call(list(fec("erg", 50)))] * 2
        )
        link._transfer = AsyncMock(side_effect=TransferError())
        with self.assertRaises(TransferError):
            await link.send("erg", 50)
        self.assertEqual(link._transfer.await_count, 2)
        link._transfer = AsyncMock(side_effect=TimeoutError())
        with self.assertRaises(TimeoutError):
            await link.send("erg", 50)
        self.assertEqual(link._transfer.await_count, 1)

    async def test_start_repeat_pause_restart_keeps_same_sensor(self):
        t = Trainer()
        link = t.clients["trainer"] = self.link()
        link._transfer = AsyncMock()
        t.radio = link.radio
        t.store("trainer", {"watts": 0, "rpm": 0})
        await t.control("rider", 50, start=True)
        await t.control("rider", 50)
        t.ant_time -= 3
        await t.control("rider", 50)
        await t.control("rider", None)
        self.assertIn("trainer", t.status()["devices"])
        await t.control("rider", 60, start=True)
        t.samples["watts"] = (0, time.monotonic() - 5)
        with self.assertRaisesRegex(ValueError, "No signal"):
            await t.control("rider", 60)
        self.assertIsNone(t.owner)
        self.assertEqual(
            [bytes(c.args[0]) for c in link._transfer.await_args_list],
            [
                fec("erg", 50),
                fec("erg", 50),
                fec("resistance", 0),
                fec("erg", 60),
                fec("resistance", 0),
            ],
        )
        self.assertIs(t.clients["trainer"], link)

    async def test_removed_receiver_and_replaced_link_cannot_send_commands(self):
        t = Trainer()
        link = t.clients["trainer"] = self.link()
        link._transfer = AsyncMock()
        t.radio = link.radio
        t.store("trainer", {"watts": 60})
        await t.control("ride", 60, start=True)
        t.radio.present = False
        with self.assertRaisesRegex(ValueError, "No FE-C"):
            await t.control("ride", 80)
        self.assertFalse(t.owner)
        self.assertTrue(t.status()["releaseUnconfirmed"])
        await t.control("ride", None)
        self.assertTrue(t.status()["releaseUnconfirmed"])
        t.radio.present = True
        t.radio.links["trainer"] = self.link()
        with self.assertRaisesRegex(ValueError, "No FE-C"):
            await link.send("erg", 50)
        link._transfer.assert_awaited_once_with(list(fec("erg", 60)))

    async def test_expiry_starts_on_signal_loss_and_resets_on_wake(self):
        self.assertEqual(SETUP_WINDOW, 1200)
        t = Trainer()
        t.radio.present = True
        link = t.clients["trainer"] = t.radio.links["trainer"] = SimpleNamespace(
            is_connected=False, address="ant:17:100", disconnect=AsyncMock()
        )
        t.wanted["trainer"] = link.address
        with patch("trainer.time") as clock:
            clock.monotonic.return_value = 100
            await t.maintain_links()
            clock.monotonic.return_value = 1299
            await t.maintain_links()
            self.assertEqual(t.status()["waiting"], {"trainer": 1})
            link.is_connected = True
            await t.maintain_links()
            self.assertFalse(t.status()["waiting"])
            clock.monotonic.return_value = 5000
            await t.maintain_links()
            self.assertIn("trainer", t.status()["devices"])
            link.is_connected = False
            await t.maintain_links()
            clock.monotonic.return_value = 6200
            await t.maintain_links()
            await t.maintain_links()
            link.disconnect.assert_awaited_once()
            self.assertNotIn("trainer", t.clients)
            self.assertIn("20 minutes", t.errors["trainer"])
            # It stays on the list. A scan that hears it brings it back.
            self.assertEqual(t.wanted, {"trainer": link.address})
            self.assertFalse(t.status()["waiting"])
            t.radio.links.clear()
            t.listing[link.address] = {"roles": ["trainer"]}
            t.radio.subscribe = AsyncMock(return_value=link)
            await t.maintain_links()
            t.radio.subscribe.assert_not_awaited()
            t.woke({link.address: {}})
            await t.maintain_links()
            t.radio.subscribe.assert_awaited_once()
            self.assertIn("trainer", t.clients)

    def test_a_stick_with_a_new_address_after_opening_stays_on_a_mac(self):
        for system, stays in (("darwin", True), ("linux", False)):
            radio = Trainer().radio
            stick = SimpleNamespace(idProduct=0x1008, bus=3, address=10)

            def reset(stick=stick):
                stick.address += 1
                return MagicMock(ant_version=1)

            with (
                patch("ant.libusb_package.find", return_value=stick),
                patch("ant.os.access", return_value=True),
                patch("ant.sys.platform", system),
                patch("openant.easy.node.Node", side_effect=reset),
            ):
                self.assertTrue(radio.detect())
                radio.start()
                self.assertEqual(radio.detect(), stays)

    async def test_usb_reinsert_before_cleanup_reopens_tracking_without_control(self):
        t = Trainer()
        radio = t.radio
        stick = SimpleNamespace(idProduct=0x1008, bus=3, address=10)
        with (
            patch("ant.libusb_package.find", return_value=stick) as find,
            patch("ant.os.access", return_value=True),
        ):
            self.assertTrue(radio.detect())
            node = radio.node = MagicMock()
            old = AntLink(radio, "trainer", "ant:17:123")
            old.last = time.monotonic()
            old._transfer = AsyncMock()
            t.clients["trainer"] = radio.links["trainer"] = old
            t.wanted["trainer"] = old.address
            t.listing[old.address] = {"roles": ["trainer"]}
            t.store("trainer", {"watts": 75})
            await t.control("ride", 80, start=True)
            find.return_value = None
            self.assertFalse(radio.detect())
            find.return_value = stick
            self.assertFalse(
                radio.detect(),
                "An old node must stay offline even at the same USB address",
            )
            with self.assertRaisesRegex(ValueError, "No FE-C"):
                await t.control("ride", 80)
            self.assertFalse(t.owner)
            await radio.shutdown()
            node.stop.assert_called_once()
            self.assertTrue(radio.detect())
            with patch.object(radio, "allocate", return_value=object()) as allocate:
                await t.maintain_links()
            allocate.assert_called_once()
            link = t.clients["trainer"]
            self.assertIsNot(link, old)
            self.assertNotIn("watts", t.status())
            self.assertIn("Release not confirmed", t.status()["alert"])
            link.last = time.monotonic()
            t.store("trainer", {"watts": 78})
            self.assertEqual(t.status()["watts"], 78)
            with self.assertRaisesRegex(ValueError, "Press Play"):
                await t.control("ride", 80)
            old._transfer.assert_awaited_once()
            radio.node = MagicMock()
            stick.address += 1
            self.assertFalse(
                radio.detect(),
                "A replacement on a new USB address must reopen its channels",
            )

    async def test_the_saved_mode_goes_in_while_a_sensor_connects(self):
        t = Trainer()
        entered = asyncio.Event()

        async def connecting():
            async with t.setup_lock:
                entered.set()
                await asyncio.sleep(60)

        t.ble_retry = asyncio.create_task(connecting())
        await entered.wait()
        route = {"mode": "match", "watts": "power"}
        req = MagicMock(method="POST", match_info={"op": "route"}, json=AsyncMock(return_value=route))
        with patch("aero.trainer", t):
            res = await api(req)
        self.assertEqual(res.status, 200)
        self.assertEqual((t.route["mode"], t.route["watts"]), ("match", "power"))

    async def test_the_saved_mode_waits_for_an_ant_stick_that_is_opening(self):
        t = Trainer()
        opening = asyncio.Event()

        async def open_stick():
            async with t.setup_lock:
                opening.set()
                await asyncio.sleep(0.2)

        job = asyncio.create_task(open_stick())  # Not a child that foreground() can stop
        await opening.wait()
        route = {"mode": "free", "wheel": 2200}
        req = MagicMock(method="POST", match_info={"op": "route"}, json=AsyncMock(return_value=route))
        with patch("aero.trainer", t):
            res = await api(req)
        await job
        self.assertEqual(res.status, 200)
        self.assertEqual((t.route["mode"], t.route["wheel"]), ("free", 2200))
        # One that never opens doesn't hold up the rider for good.
        async with t.setup_lock:
            with patch("aero.trainer", t), patch("trainer.SETUP_WAIT", 0.05):
                res = await api(req)
        self.assertEqual(res.status, 400)

    async def test_a_trainer_that_comes_back_is_released_again(self):
        t = Trainer()
        sent = []

        def bike():
            link = SimpleNamespace(address="kickr", is_connected=True)

            async def write(char, data, response):
                if not link.is_connected:
                    raise OSError("gone")
                sent.append(bytes(data))
                t.response(None, bytes([128, data[0], 1]))

            link.write_gatt_char = write
            return link

        t.wanted["trainer"] = "kickr"
        first = t.clients["trainer"] = bike()
        t.store("trainer", {"watts": 200, "rpm": 90})
        await t.control("ride", 300, start=True)
        first.is_connected = False
        with self.assertRaises(OSError):
            await t.control("ride", None)
        self.assertTrue(t.release_unconfirmed)
        # It reconnected by itself, and may still hold 300 W.
        t.clients["trainer"] = bike()
        sent.clear()
        await t.maintain_links()
        self.assertEqual(sent, [b"\x00", b"\x08\x01"])
        self.assertFalse(t.release_unconfirmed)
        await t.maintain_links()
        self.assertEqual(len(sent), 2)
        # A ride that has started again keeps its trainer.
        t.release_unconfirmed, t.owner, t.next_release = True, "ride", 0
        await t.maintain_links()
        self.assertEqual(len(sent), 2)

    async def test_sleeping_ble_sensor_does_not_occupy_workout_lock(self):
        t = Trainer()
        t.wanted["power"] = "meter"
        entered = asyncio.Event()
        done = asyncio.Event()

        async def find(address, timeout):
            entered.set()
            await done.wait()
            return object()

        with patch("trainer.BleakScanner.find_device_by_address", find):
            job = asyncio.create_task(t.maintain_links())
            await entered.wait()
            self.assertFalse(t.lock.locked())
            await t.connect("power", "")
            done.set()
            await job
            self.assertFalse(t.wanted)
            self.assertFalse(t.clients)

    async def test_a_lost_strap_returns_during_a_ride_and_the_trainer_does_not(self):
        t = Trainer()
        t.features = {"erg": True}
        t.command = AsyncMock()
        for kind in ("trainer", "belt"):
            t.wanted[kind] = kind + "-1"
            t.clients[kind] = SimpleNamespace(is_connected=True, address=kind + "-1")
        t.store("trainer", {"watts": 200})
        await t.control("ride", 200, start=True)
        t.clients["belt"].is_connected = False
        searching, heard = asyncio.Event(), asyncio.Event()

        async def find(address, timeout):
            self.assertEqual(address, "belt-1")
            searching.set()
            await heard.wait()
            return object()

        strap = MagicMock(address="belt-1", is_connected=True)
        strap.connect, strap.start_notify = AsyncMock(), AsyncMock()
        with (
            patch("trainer.BleakScanner.find_device_by_address", find),
            patch("trainer.BleakClient", return_value=strap),
        ):
            job = asyncio.create_task(t.maintain_links())
            await searching.wait()
            # The ride and its targets go on while Aero looks for the strap.
            await asyncio.wait_for(t.control("ride", 210), 1)
            self.assertEqual((t.owner, t.target), ("ride", 210))
            heard.set()
            await job
            self.assertIs(t.clients["belt"], strap)
            self.assertEqual(t.owner, "ride")

            # Nothing but a pause may touch the trainer. The rider's own choices wait too.
            trainer = t.clients["trainer"]
            trainer.is_connected = False
            t.next_retry.clear()
            await t.maintain_links()
            self.assertIs(t.clients["trainer"], trainer)
            for kind in ("trainer", "belt"):
                with self.assertRaisesRegex(ValueError, "Wait for pause"):
                    await t.connect(kind, "other")
            with self.assertRaisesRegex(ValueError, "Wait for pause"):
                await t.connect("trainer", "trainer-1", True)

    async def test_ble_timeout_keeps_assignment_and_retries_when_advertising(self):
        t = Trainer()
        t.devices["meter"] = object()
        t.listing["meter"] = {"source": "OS connected"}
        fake = MagicMock(address="meter", maker="", is_connected=True)
        fake.connect = AsyncMock(side_effect=[TimeoutError(), None])
        fake.disconnect = AsyncMock()
        fake.start_notify = AsyncMock()
        with (
            patch("trainer.BleakClient", return_value=fake),
            patch(
                "trainer.BleakScanner.find_device_by_address",
                AsyncMock(return_value=object()),
            ),
        ):
            await t.connect("power", "meter")
            self.assertIn("power", t.status()["waiting"])
            self.assertNotIn("power", t.status()["devices"])
            t.next_retry.clear()
            await t.maintain_links()
            self.assertIn("power", t.status()["devices"])
            self.assertFalse(t.status()["waiting"])
            self.assertFalse(t.errors)
            self.assertEqual(fake.connect.await_count, 2)

    async def test_optional_reconnect_never_blocks_ready_trainer_or_release(self):
        t = Trainer()
        started, done = asyncio.Event(), asyncio.Event()
        t.clients["trainer"] = SimpleNamespace(is_connected=True, address="indoor")
        t.store("trainer", {"watts": 0, "rpm": 0})
        t.command = AsyncMock()
        t.devices["strap"] = object()
        t.listing["strap"] = {"source": "OS connected"}

        async def connect():
            started.set()
            await done.wait()

        fake = MagicMock(address="strap", maker="", is_connected=True)
        fake.connect = connect
        fake.start_notify = AsyncMock()
        with patch("trainer.BleakClient", return_value=fake):
            task = asyncio.create_task(t.connect("belt", "strap", True))
            await started.wait()
            self.assertTrue(t.setup_lock.locked())
            self.assertFalse(t.lock.locked())
            await asyncio.wait_for(t.control("owner", 80, start=True), 0.5)
            await asyncio.wait_for(t.control("owner", None), 0.5)
            self.assertEqual(t.command.await_args_list[-1], call(8, b"\x01"))
            done.set()
            await task
            self.assertEqual(t.status()["devices"]["belt"], "strap")

    async def test_optional_capability_timeout_does_not_break_erg(self):
        t = Trainer()
        link = t.clients["trainer"] = self.link()
        t.radio = link.radio
        t.wanted["trainer"] = link.address
        t.store("trainer", {"watts": 0})
        link.request_page = AsyncMock(
            side_effect=ValueError("No capabilities returned")
        )
        link._transfer = AsyncMock()
        for _ in range(3):
            await t.maintain_links()
        link.request_page.assert_awaited_once_with(54)
        self.assertFalse(t.errors)
        link._transfer.assert_not_awaited()
        await t.control("owner", 80, start=True)
        self.assertTrue(t.status()["owner"])
        await t.control("owner", None)
        self.assertEqual(link._transfer.await_count, 2)
