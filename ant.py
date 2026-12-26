"""Shared ANT+ radio. Only an explicitly assigned FE-C link can send control pages."""

import asyncio
import os
import struct
import sys
import threading
import time
from array import array
from contextlib import suppress

import libusb_package

from diagnostics import report
from sensors import sensor_profile

TYPES = {
    17: "trainer",
    11: "power",
    120: "belt",
    121: "combined",
    122: "cadence",
    123: "speed",
}
PERIOD = {17: 8192, 11: 8182, 120: 8070, 121: 8086, 122: 8102, 123: 8118, 0: 8070}
LABEL = {
    17: "FE-C trainer",
    11: "Power",
    120: "Heart rate",
    121: "Speed + cadence",
    122: "Cadence",
    123: "Speed",
}


def manufacturer(code):
    from fit_tool.profile.profile_type import Manufacturer

    try:
        name = Manufacturer(code).name
    except ValueError:
        return ""
    return (
        name.replace("N4IIIIS", "4IIII")
        .replace("_", " ")
        .title()
        .replace("4Iiii", "4iiii")
    )


class AntData:
    """Use consecutive event counters, as the first packet is a lifetime total."""

    def __init__(self, typ):
        self.typ = typ
        self.previous = {}

    def parse(self, packet, wheel, now):
        d = bytes(packet)
        if len(d) < 8:
            return {}
        values = {}
        if self.typ == 17:
            if d[0] == 25:
                watts = int.from_bytes(d[5:7], "little") & 4095
                if watts != 4095:
                    values["watts"] = watts
                if d[2] != 255:
                    values["rpm"] = d[2]
            if d[0] == 16:
                speed = int.from_bytes(d[4:6], "little")
                if speed != 65535:
                    values["kph"] = round(speed * 0.0036, 1)
                if 0 < d[6] < 255:
                    values["hr"] = d[6]
        if self.typ == 120 and 0 < d[7] < 255:
            values["hr"] = d[7]
        if self.typ == 11 and d[0] == 16:
            watts = int.from_bytes(d[6:8], "little")
            if watts != 65535:
                values["watts"] = watts
            if d[3] != 255:
                values["rpm"] = d[3]
        if self.typ in (121, 122, 123):
            pairs = {
                121: [("rpm", 0), ("kph", 4)],
                122: [("rpm", 4)],
                123: [("kph", 4)],
            }
            for metric, i in pairs[self.typ]:
                event, total = struct.unpack_from("<HH", d, i)
                prev = self.previous.get(metric)
                if prev and now - prev[2] < 60:
                    ticks = (event - prev[0]) & 65535
                    if not ticks:
                        if now - prev[2] >= 3:
                            values[metric] = 0
                        continue
                    delta = (total - prev[1]) & 65535
                    rate = (
                        delta * 1024 / ticks * (60 if metric == "rpm" else wheel * 3.6)
                    )
                    if rate <= (260 if metric == "rpm" else 160):
                        values[metric] = (
                            round(rate) if metric == "rpm" else round(rate, 1)
                        )
                self.previous[metric] = (event, total, now)
        return values


def calibration_page(kind, request):
    """Page 1. An FE-C trainer reads a temperature and a zero where a meter has no field."""
    return bytes([1, request, 0 if kind == "trainer" else 255, *[255] * 5])


def fec(mode, value):
    if mode == "erg" and 1 <= value <= 2000:
        return bytes([49, 255, 255, 255, 255, 255]) + struct.pack(
            "<H", round(value * 4)
        )
    if mode == "grade" and -10 <= value <= 15:
        return (
            bytes([51, 255, 255, 255, 255])
            + struct.pack("<H", round((value + 200) * 100))
            + bytes([255])
        )
    if mode == "resistance" and 0 <= value <= 100:
        return bytes([48, 255, 255, 255, 255, 255, 255, round(value * 2)])
    raise ValueError("Unsupported ANT+ target")


class Radio:
    def __init__(self):
        self.present = False
        self._receiver = None
        self._detached = False
        self.error = ""
        self.node = None
        self.links = {}
        self.free = {True: [], False: []}
        self.wheel = 2.105
        self.lock = asyncio.Lock()
        self.used = time.monotonic()

    @staticmethod
    def _find():
        return next(
            (
                device
                for p in (0x1008, 0x1009)
                if (device := libusb_package.find(idVendor=0x0FCF, idProduct=p))
                is not None
            ),
            None,
        )

    @staticmethod
    def _identity(found):
        return (
            None if found is None else (found.idProduct, found.bus, found.address)
        )

    def detect(self):
        try:
            self.error = ""
            found = self._find()
            receiver = self._identity(found)
            # A reinserted receiver has no open channels. Keep the old node
            # unavailable until the control loop has paused and closed it.
            if self.node and receiver != self._receiver:
                self._detached = True
            self._receiver = receiver
            self.present = found is not None and not self._detached
            if (
                self.present
                and sys.platform.startswith("linux")
                and not os.access(
                    f"/dev/bus/usb/{found.bus:03d}/{found.address:03d}",
                    os.R_OK | os.W_OK,
                )
            ):
                self.error = "Install the included 70-aero-ant.rules udev rule and reconnect the stick."
        except Exception as e:  # noqa: BLE001 - USB backend errors vary by OS and driver
            self.error = f"USB detection failed • {e}"
            self.present = False
            if self.node:
                self._detached = True
        return self.present

    def start(self):
        if self.node:
            return
        import usb.backend.libusb1

        usb.backend.libusb1.get_backend(find_library=libusb_package.find_library)
        from openant.devices import ANTPLUS_NETWORK_KEY
        from openant.easy.node import Node

        node = Node()
        # Let OpenANT finish its version/capability requests before configuring the network.
        try:
            until = time.monotonic() + 1.2
            while node.ant_version is None and time.monotonic() < until:
                time.sleep(0.02)
            node.set_network_key(0, ANTPLUS_NETWORK_KEY)
        except Exception:
            node.stop()
            raise
        if sys.platform == "darwin":
            # Opening resets the stick, and a Mac can then give it another address.
            self._receiver = self._identity(self._find())
        self.node = node
        threading.Thread(target=node.start, daemon=True).start()

    def allocate(self, typ, num, callback):
        from openant.easy.exception import AntException

        for attempt in range(2):
            try:
                self.used = time.monotonic()
                return self._open(typ, num, callback)
            except AntException:
                if attempt or self.links:
                    raise
                report(
                    "sensor-attach", role="receiver", transport="ant", action="retry"
                )
                if self.node:
                    with suppress(Exception):
                        self.node.stop()
                    self.node = None
                self.free = {True: [], False: []}
                time.sleep(0.25)

    def _open(self, typ, num, callback):
        # A node dispatches packets by list index. Reuse closed slots in place.
        self.start()
        # ANT AN11: background scanning (0x01) cannot send reverse-channel messages.
        # Reopening a scan slot with an FE-C device ID does not change its assignment.
        scanning = typ == 0
        pool = self.free[scanning]
        ch = (
            pool.pop()
            if pool
            else self.node.new_channel(
                0x40 if scanning else 0x00, 0, 1 if scanning else None
            )
        )
        ch.aero_scan = scanning
        ch.on_broadcast_data = ch.on_acknowledge_data = callback
        # Keep a sleeping optional sensor from starving live trainer traffic.
        # On USB2/USB-m sticks 0x63 can search indefinitely at low priority
        # while maintain_links enforces the per-assignment 20 minute deadline.
        from openant.base.driver import AdvancedOptions
        from openant.base.message import Message

        if AdvancedOptions.LowPrioritySearchNEnabled in (
            getattr(self.node, "advanced_options", None) or set()
        ):
            low = Message.ID.LOW_PRIORITY_CHANNEL_SEARCH_TIMEOUT
            self.node.ant.write_message(Message(low, array("B", [ch.id, 255])))
            ch.wait_for_response(low)
            ch.set_search_timeout(0)
        else:
            ch.set_search_timeout(255)
        ch.set_id(num, typ, 0)
        ch.enable_extended_messages(1)
        ch.set_period(PERIOD[typ])
        ch.set_rf_freq(57)
        ch.open()
        return ch

    def release(self, ch):
        ch.on_broadcast_data = ch.on_acknowledge_data = lambda data: None
        ch.close()
        self.free[ch.aero_scan].append(ch)
        self.used = time.monotonic()

    async def discover(self):
        async with self.lock:
            if not await asyncio.to_thread(self.detect) or self.error:
                raise ValueError(
                    self.error or "No ANT+ USB2 or USB-m receiver detected"
                )
            result = {}

            def found(d):
                if len(d) < 13 or not d[8] & 128:
                    return
                number = d[9] + (d[10] << 8)
                typ = d[11] & 127
                if typ in TYPES:
                    row = result.setdefault(
                        f"ant:{typ}:{number}",
                        {
                            "name": f"{LABEL[typ]} {number}",
                            "roles": [TYPES[typ]],
                            "source": "ANT+",
                        },
                    )
                    if d[0] == 80 and typ != 121:
                        maker = manufacturer(d[4] + 256 * d[5])
                        if maker:
                            row["name"] = f"{maker} • {LABEL[typ]} {number}"

            ch = await asyncio.to_thread(self.allocate, 0, 0, found)
            try:
                await asyncio.sleep(7)
            finally:
                await asyncio.to_thread(self.release, ch)
            return result.copy()

    async def subscribe(self, kind, address, receive):
        _, typ, num = address.split(":")
        typ, num = int(typ), int(num)
        if TYPES.get(typ) != sensor_profile(kind) or not 1 <= num <= 65535:
            raise ValueError("Select a matching ANT+ profile")
        link = AntLink(self, kind, address)
        loop = asyncio.get_running_loop()
        data = AntData(typ)

        def update(d):
            if len(d) < 8:
                return
            if (
                len(d) >= 13
                and d[8] & 128
                and (d[9] + 256 * d[10] != num or d[11] & 127 != typ)
            ):
                return
            link.last = time.monotonic()
            if d[0] == 80 and typ in (11, 17) and not link.maker:
                link.maker = manufacturer(d[4] + 256 * d[5])
            if typ == 17 and len(d) >= 8:
                if d[0] == 54:
                    link.capabilities = {
                        "resistance": bool(d[7] & 1),
                        "erg": bool(d[7] & 2),
                        "grade": bool(d[7] & 4),
                    }
                if d[0] == 71:
                    link.command_status = (d[1], d[2], d[3], link.last)
            if link.pages and d[0] in (1, 2) and typ in (11, 17):
                link.pages(bytes(d[:8]))
            values = data.parse(d, self.wheel, link.last)
            if values and not loop.is_closed():
                loop.call_soon_threadsafe(receive, link, values)

        async with self.lock:
            link.channel = await asyncio.to_thread(self.allocate, typ, num, update)
            self.links[kind] = link
            return link

    async def shutdown(self):
        async with self.lock:
            if self.node:
                with suppress(Exception):
                    await asyncio.to_thread(self.node.stop)
                self.node = None
            self.links.clear()
            self.free = {True: [], False: []}
            self._detached = False


class TransferError(ValueError):
    """The receiver explicitly reported a failed transmission."""


class AntLink:
    def __init__(self, radio, kind, address):
        self.radio = radio
        self.kind = kind
        self.address = address
        self.last = None
        self.maker = ""
        self.capabilities = None
        self.probed = False
        self.command_status = None
        # Gets the calibration pages while calibration.py waits for them.
        self.pages = None
        self.transfer_lock = asyncio.Lock()

    @property
    def is_connected(self):
        return (
            self.radio.present
            and self.radio.links.get(self.kind) is self
            and self.last is not None
            and time.monotonic() - self.last < 6
        )

    async def disconnect(self):
        async with self.transfer_lock, self.radio.lock:
            if self.radio.links.get(self.kind) is not self:
                return
            self.radio.links.pop(self.kind, None)
            if self.radio.node and self.radio.present:
                await asyncio.to_thread(self.radio.release, self.channel)

    async def send(self, mode, value):
        return await self._deliver("trainer", mode, lambda: fec(mode, value))

    async def calibrate(self, request):
        role = "trainer" if self.kind == "trainer" else "power"
        return await self._deliver(
            role, "calibrate", lambda: calibration_page(role, request)
        )

    async def _deliver(self, role, mode, page):
        async with self.transfer_lock:
            # Retry a failed radio frame once. Missing acknowledgements time out
            # instead of leaving a command to be retried when the bike wakes.
            for attempt in range(2):
                if (
                    sensor_profile(self.kind) != role
                    or not self.radio.node
                    or not self.radio.present
                    or self.radio.links.get(self.kind) is not self
                ):
                    device = "FE-C trainer" if role == "trainer" else "power meter"
                    raise ValueError(f"No {device} connected")
                try:
                    return await self._transfer(list(page()))
                except TransferError:
                    if attempt or not self.is_connected:
                        raise
                    report("ant-response", status="retry", mode=mode)
                    await asyncio.sleep(0.08)

    async def request_page(self, page):
        if page not in (54, 71, 80) or self.kind != "trainer" or not self.is_connected:
            raise ValueError("Unavailable FE-C information")
        async with self.transfer_lock:
            if not self.is_connected:
                raise ValueError("Trainer unavailable")
            await self._transfer([70, 255, 255, 255, 255, 1, page, 1])

    async def _transfer(self, payload):
        ch = self.channel
        node = self.radio.node

        def write():
            from openant.base.message import Message

            # OpenANT's convenience method retries recursively. Bound every command instead.
            good = Message.Code.EVENT_TRANSFER_TX_COMPLETED
            bad = Message.Code.EVENT_TRANSFER_TX_FAILED
            until = time.monotonic() + 2
            with node._event_cond:
                for event in list(node._events):
                    if event[0] == ch.id and event[2][0] in (good, bad):
                        node._events.remove(event)
                # Never leave a target queued for a future radio packet after a timeout.
                node.ant.write_message(
                    Message(Message.ID.ACKNOWLEDGED_DATA, array("B", [ch.id, *payload]))
                )
                while time.monotonic() < until:
                    for event in list(node._events):
                        if event[0] == ch.id and event[2][0] in (good, bad):
                            node._events.remove(event)
                            if event[2][0] == good:
                                return
                            raise TransferError(
                                "Lost the trainer. Move it closer to the ANT+ stick."
                            )
                    node._event_cond.wait(max(0, until - time.monotonic()))
            raise ValueError("FE-C command timed out")

        try:
            await asyncio.to_thread(write)
        except Exception as error:
            report(
                "ant-response",
                opcode=payload[0],
                status="failed",
                reason=type(error).__name__,
            )
            raise
        report("ant-response", opcode=payload[0], status="delivered")
