"""Unit tests for Zwift Ride/Play/Click, Xbox left joystick, KICKR CORE cadence, FIT naming & 4K HTPC."""

import configparser
import struct
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import htpc
import storage
from inputs import (
    BUTTONS,
    XINPUT,
    ZWIFT_ASYNC_CHAR,
    ZWIFT_RIDE_SVC,
    ZWIFT_SYNC_RX_CHAR,
    ZWIFT_SYNC_TX_CHAR,
    Controllers,
    click_buttons,
    connect_play,
    play_buttons,
    ride_buttons,
    stick_directions,
)
from trainer import BIKE, CONTROL, CSC, POWER, SIGNAL_MAX_AGE, ZWIFT_COMPANY_ID, Trainer


def _encode_varint(n):
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def _ride_status_payload(pressed_mask):
    bitmap = (~pressed_mask) & 0xFFFFFFFF
    return b"\x08" + _encode_varint(bitmap)


class ZwiftRidePlayAndXboxTests(unittest.IsolatedAsyncioTestCase):
    def test_zwift_play_shifter_paddles_and_side_buttons(self):
        right_paddle = bytes(
            [
                0x08,
                0x00,
                0x10,
                0x01,
                0x18,
                0x01,
                0x20,
                0x01,
                0x28,
                0x01,
                0x30,
                0x01,
                0x38,
                0x00,
            ]
        )
        right_on = bytes(
            [
                0x08,
                0x00,
                0x10,
                0x01,
                0x18,
                0x01,
                0x20,
                0x01,
                0x28,
                0x01,
                0x30,
                0x00,
                0x38,
                0x01,
            ]
        )
        left_paddle = bytes(
            [
                0x08,
                0x01,
                0x10,
                0x01,
                0x18,
                0x01,
                0x20,
                0x01,
                0x28,
                0x01,
                0x30,
                0x01,
                0x38,
                0x00,
            ]
        )
        left_on = bytes(
            [
                0x08,
                0x01,
                0x10,
                0x01,
                0x18,
                0x01,
                0x20,
                0x01,
                0x28,
                0x01,
                0x30,
                0x00,
                0x38,
                0x01,
            ]
        )
        self.assertEqual(play_buttons(right_paddle), {"rb"})
        self.assertEqual(play_buttons(right_on), {"menu"})
        self.assertEqual(play_buttons(left_paddle), {"lb"})
        self.assertEqual(play_buttons(left_on), {"back"})

    def test_zwift_ride_0x23_button_map_both_sides(self):
        self.assertEqual(ride_buttons(_ride_status_payload(0)), set())
        self.assertEqual(ride_buttons(_ride_status_payload(0x00001)), {"left"})
        self.assertEqual(ride_buttons(_ride_status_payload(0x00002)), {"up"})
        self.assertEqual(ride_buttons(_ride_status_payload(0x00004)), {"right"})
        self.assertEqual(ride_buttons(_ride_status_payload(0x00008)), {"down"})
        self.assertEqual(ride_buttons(_ride_status_payload(0x00010)), {"a"})
        self.assertEqual(ride_buttons(_ride_status_payload(0x00020)), {"b"})
        self.assertEqual(ride_buttons(_ride_status_payload(0x00040)), {"y"})
        self.assertEqual(ride_buttons(_ride_status_payload(0x00100)), {"x"})
        self.assertEqual(
            ride_buttons(_ride_status_payload(0x00200 | 0x02000)), {"lb", "rb"}
        )
        self.assertEqual(
            ride_buttons(_ride_status_payload(0x00400 | 0x04000)), {"lb", "rb"}
        )
        self.assertEqual(ride_buttons(_ride_status_payload(0x01000)), {"back"})
        self.assertEqual(ride_buttons(_ride_status_payload(0x20000)), {"menu"})

    def test_zwift_click_0x37_buttons(self):
        self.assertEqual(click_buttons(bytes([0x08, 0x00, 0x10, 0x01])), {"rb"})
        self.assertEqual(click_buttons(bytes([0x08, 0x01, 0x10, 0x00])), {"lb"})

    async def test_zwift_ride_fc82_plaintext_handshake_and_0x23_packet(self):
        callbacks = {}
        client = MagicMock()

        async def start_notify(ch, cb):
            callbacks[ch.uuid] = cb

        client.start_notify = AsyncMock(side_effect=start_notify)
        async_ch = SimpleNamespace(uuid=ZWIFT_ASYNC_CHAR, properties=["notify"])
        rx_ch = SimpleNamespace(
            uuid=ZWIFT_SYNC_RX_CHAR, properties=["write-without-response"]
        )
        tx_ch = SimpleNamespace(uuid=ZWIFT_SYNC_TX_CHAR, properties=["indicate"])
        char_map = {c.uuid: c for c in (async_ch, rx_ch, tx_ch)}
        client.services.get_characteristic.side_effect = lambda u: char_map.get(u)
        client.services.get_service.side_effect = lambda u: (
            object() if u == ZWIFT_RIDE_SVC else None
        )

        sent_handshakes = []

        async def write_gatt(c, payload, response=False):
            sent_handshakes.append(payload)
            callbacks[ZWIFT_SYNC_TX_CHAR](None, b"RideOn")

        client.write_gatt_char = AsyncMock(side_effect=write_gatt)
        controllers = Controllers()
        await connect_play(client, "playLeft", controllers, zwift_kind="rideLeft")
        self.assertEqual(sent_handshakes, [b"RideOn"])
        self.assertEqual(controllers.names["playLeft"], "Zwift Ride (Left + Right)")

        callbacks[ZWIFT_ASYNC_CHAR](
            None, b"\x23" + _ride_status_payload(0x00200 | 0x02000)
        )
        self.assertEqual(controllers.states["playLeft"], {"lb", "rb"})

    def test_xbox_left_joystick_maps_to_dpad_directions(self):
        self.assertEqual(stick_directions(0, 0, y_up_positive=True), set())
        self.assertEqual(stick_directions(10000, -12000, y_up_positive=True), set())
        self.assertEqual(stick_directions(0, 22000, y_up_positive=True), {"up"})
        self.assertEqual(stick_directions(0, -22000, y_up_positive=True), {"down"})
        self.assertEqual(stick_directions(-22000, 0, y_up_positive=True), {"left"})
        self.assertEqual(stick_directions(22000, 0, y_up_positive=True), {"right"})
        self.assertEqual(stick_directions(0, -22000, y_up_positive=False), {"up"})
        self.assertEqual(stick_directions(0, 22000, y_up_positive=False), {"down"})
        self.assertEqual(
            stick_directions(-22000, 22000, y_up_positive=False), {"left", "down"}
        )

    def test_sdl3_and_xinput_tables_complete(self):
        self.assertEqual(BUTTONS[0], "a")
        self.assertEqual(BUTTONS[9], "lb")
        self.assertEqual(BUTTONS[10], "rb")
        self.assertEqual(XINPUT[256], "lb")
        self.assertEqual(XINPUT[512], "rb")
        self.assertEqual(XINPUT[4096], "a")


class KickrCadenceAndFitFileTests(unittest.TestCase):
    def test_fit_filename_sanitization_and_collision_suffix(self):
        self.assertEqual(
            storage.fit_filename("2026-12-19", "Sweet Spot 3x12 Builder"),
            "2026-12-19_Sweet_Spot_3x12_Builder.fit",
        )
        self.assertEqual(
            storage.fit_filename("2026-12-19", "Over/Under: 4x10 (FTP)"),
            "2026-12-19_Over_Under_4x10_FTP.fit",
        )
        with (
            TemporaryDirectory() as tmp,
            patch("storage.fit_bytes", return_value=b"FITDATA"),
        ):
            first = storage.save_fit_file(
                [[1000, 200, 140, 88]], "2026-12-19", "Zone 2 Base", directory=tmp
            )
            second = storage.save_fit_file(
                [[1000, 200, 140, 88]], "2026-12-19", "Zone 2 Base", directory=tmp
            )
            self.assertEqual(first["filename"], "2026-12-19_Zone_2_Base.fit")
            self.assertEqual(second["filename"], "2026-12-19_Zone_2_Base_2.fit")
            self.assertEqual(Path(first["path"]).read_bytes(), b"FITDATA")


class FourKHTPCTests(unittest.TestCase):
    def test_seed_plex_ini_preserves_existing_sections_and_writes_4k(self):
        with TemporaryDirectory() as tmp:
            ini_dir = Path(tmp)
            ini_path = ini_dir / "plex.ini"
            ini_path.write_text(
                "[auth]\ntoken=keep-me\n[layout]\nwindowWidth=1920\nwindowHeight=1200\n",
                encoding="utf8",
            )
            htpc.seed_plex_ini(ini_dir, (3840, 2160))
            cfg = configparser.RawConfigParser()
            cfg.optionxform = str
            cfg.read(ini_path, encoding="utf8")
            self.assertEqual(cfg.get("auth", "token"), "keep-me")
            self.assertEqual(cfg.get("layout", "windowWidth"), "3840")
            self.assertEqual(cfg.get("layout", "windowHeight"), "2160")

    def test_linux_player_environment_disables_qt_hidpi_scaling(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            exe = root / "plex/bin/Plex"
            profile = root / "profile"
            with patch.object(sys, "platform", "linux"):
                env = htpc.player_environment(exe, profile, target_size=(3840, 2160))
            self.assertEqual(env["QT_AUTO_SCREEN_SCALE_FACTOR"], "0")
            self.assertEqual(env["QT_ENABLE_HIGHDPI_SCALING"], "0")
            self.assertEqual(env["QT_SCALE_FACTOR"], "1")
            ini = (profile / "data/plex.ini").read_text(encoding="utf8")
            self.assertIn("windowWidth=3840", ini)
            self.assertIn("windowHeight=2160", ini)


class HardwareRoutingTests(unittest.IsolatedAsyncioTestCase):
    async def test_kickr_cadence_fallback_and_expiry(self):
        t = Trainer()
        callbacks = {}
        client = MagicMock(address="trainer", is_connected=True, maker="")
        client.services.get_characteristic.side_effect = (
            BIKE,
            CONTROL,
            CSC,
            POWER,
        ).__contains__
        client.start_notify = AsyncMock(side_effect=callbacks.__setitem__)
        t.clients["trainer"] = client
        await t.subscribe("trainer", client)
        ftms = struct.pack("<HHHh", 68, 2100, 0, 175)
        with patch("trainer.time", monotonic=MagicMock(return_value=100)) as clock:
            callbacks[BIKE](None, ftms)
            self.assertEqual(t.status()["rpm"], 0)
            callbacks[CSC](None, struct.pack("<BHH", 2, 10, 100))
            callbacks[CSC](None, struct.pack("<BHH", 2, 13, 2148))
            callbacks[BIKE](None, ftms)
            status = t.status()
            self.assertEqual(
                (status["watts"], status["rpm"], status["kph"]), (175, 90, 21)
            )
            clock.monotonic.return_value += SIGNAL_MAX_AGE
            self.assertNotIn("rpm", t.status())
            callbacks[BIKE](None, ftms)
            self.assertEqual(t.status()["rpm"], 0)

    async def test_zwift_discovery_pairing_and_retry(self):
        t = Trainer()

        async def empty():
            for item in []:
                yield item

        def device(key, code):
            return (
                SimpleNamespace(name="Zwift SF2", address=key),
                SimpleNamespace(
                    service_uuids=[],
                    rssi=-60,
                    manufacturer_data={ZWIFT_COMPANY_ID: bytes([code])} if code else {},
                ),
            )

        async def connect(role, addr):
            t.wanted[role] = addr
            t.clients[role] = SimpleNamespace(is_connected=True)

        t.connect = AsyncMock(side_effect=connect)
        devices = {k: device(k, code) for k, code in zip("abcdef", [8, 7, 3, 2, 9, 0])}
        with (
            patch("trainer.known", empty),
            patch("trainer.BleakScanner.discover", AsyncMock(return_value=devices)),
        ):
            rows = await t.scan()
        self.assertEqual(rows["a"]["roles"], ["playLeft"])
        self.assertEqual(rows["f"]["zwiftKind"], "rideUnknown")
        await t.auto_link_zwift()
        self.assertEqual(t.wanted, {"playLeft": "a"})
        t.clients["playLeft"].is_connected = False
        self.assertIn("waiting", (await t.auto_link_zwift())[0])
        self.assertEqual(t.connect.await_count, 1)
        del t.listing["a"]
        await t.auto_link_zwift()
        self.assertEqual(t.wanted, {"playLeft": "c", "playRight": "d"})
        t.listing = {"f": rows["f"]}
        t.wanted.clear()
        await t.auto_link_zwift()
        self.assertEqual(t.wanted, {"playLeft": "f"})
