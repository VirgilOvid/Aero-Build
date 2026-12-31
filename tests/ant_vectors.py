"""ANT+ vectors for test_vectors.py: sensor pages, control pages, and every byte
that ant.py and openant write to a USB stick in one session."""

import array
import asyncio
import queue
import random
import struct
import time
from unittest.mock import patch

from ant import AntData, Radio, fec, manufacturer


def pages(rng):
    """Page sequences per device type, with event and total counters that roll over."""
    runs = []
    for typ in (17, 11, 120, 121, 122, 123):
        for wheel in (2.105, 1.33, 0.5, 3.0):
            data = AntData(typ)
            now = 50.0
            clocks = [[rng.randrange(65536), rng.randrange(65536)] for _ in range(2)]
            steps = []
            for i in range(60):
                # A short or long gap now and then, as when a sensor falls asleep.
                now = round(now + rng.choice([0.25, 0.25, 0.25, 1, 3.2, 59.9, 60, 90]), 3)
                if typ in (121, 122, 123):
                    for clock in clocks:
                        if rng.random() < 0.75:
                            clock[0] = (clock[0] + rng.choice([1, 400, 900, 1024, 9000])) % 65536
                            clock[1] = (clock[1] + rng.choice([0, 1, 2, 3, 9])) % 65536
                    if i == 20:
                        clocks = [[65500, 65534], [65500, 65534]]
                    packet = struct.pack("<HHHH", *clocks[0], *clocks[1])
                else:
                    page = rng.choice([16, 16, 25, 25, 80, 54, rng.randrange(256)])
                    packet = bytes([page]) + bytes(
                        rng.choice([rng.randrange(256), rng.randrange(256), 0, 255])
                        for _ in range(7)
                    )
                if i % 9 == 8:
                    packet = packet[: rng.randrange(8)]
                elif i % 3 == 0:
                    packet += bytes([128, 1, 2, typ, 5])
                values = data.parse(packet, wheel, now)
                steps.append([packet.hex(), now, values])
            runs.append([typ, wheel, steps])
    return runs


def targets():
    rows = []
    for mode, values in {
        "erg": [0, 1, 25, 199, 250, 1234, 2000, 2001],
        "grade": [-10.5, -10, -1.5, -0.005, 0, 0.5, 2.345, 8.125, 15, 15.5],
        "resistance": [-1, 0, 0.25, 0.75, 2.5, 12.5, 33.3, 100, 100.5],
        "free": [1],
    }.items():
        for value in values:
            try:
                rows.append([mode, value, fec(mode, value).hex()])
            except ValueError:
                rows.append([mode, value, None])
    return rows


def frame(message, data):
    body = bytes([0xA4, len(data), message, *data])
    check = 0
    for byte in body:
        check ^= byte
    return body + bytes([check])


class FakeDriver:
    """A stick that accepts everything, behind openant's own USB driver seam."""

    def __init__(self, options):
        self.options = options
        self.written = []
        self.queue = queue.Queue()
        self.stopped = lambda: None

    def open(self):
        pass

    def close(self):
        self.stopped()

    def read(self):
        try:
            return array.array("B", self.queue.get(timeout=0.02))
        except queue.Empty:
            return array.array("B")

    def write(self, data):
        data = bytes(data)
        self.written.append(data.hex())
        message, body = data[2], data[3:-1]
        if message == 0x4A:
            answers = [frame(0x6F, [0])]
        elif message == 0x4D:
            answers = [
                frame(
                    body[1],
                    {0x54: [8, 8, 0, self.options, 54, 0], 0x61: [1, 2, 3, 4]}.get(
                        body[1], b"AJK1.04RAF\0"
                    ),
                )
            ]
        elif message == 0x4F:
            answers = [frame(0x40, [body[0], 1, 5])]
        else:
            answers = [frame(0x40, [body[0], message, 0])]
        if message == 0x4C:
            answers.append(frame(0x40, [body[0], 1, 7]))
        if message == 0x4B and body[0] == 0:
            for typ, number, page in [
                (17, 1234, [25, 1, 90, 0, 0, 200, 0, 32]),
                (17, 1234, [80, 255, 255, 1, 86, 0, 1, 0]),
                (120, 65535, [4, 0, 0, 0, 0, 0, 0, 120]),
                (11, 22, [80, 255, 255, 1, 7, 1, 1, 0]),
                (121, 9, [80, 0, 1, 0, 32, 0, 1, 0]),
                (99, 5, [80, 0, 1, 0, 32, 0, 1, 0]),
            ]:
                sender = [128, number & 255, number >> 8, typ, 5]
                answers.append(frame(0x4E, [0, *page, *sender]))
        for answer in answers:
            self.queue.put(answer)


async def session(options):
    """Scan, assign six sensors, control the trainer, and swap a sensor."""
    driver = FakeDriver(options)
    radio = Radio()
    pause = asyncio.sleep

    async def scan_time(_):
        # Seven seconds in real life. Here: until every broadcast was handled.
        while not (driver.queue.empty() and radio.node._datas.empty()):
            await pause(0.01)
        await pause(0.05)

    with (
        patch("openant.base.ant.find_driver", return_value=driver),
        patch("openant.base.ant.Ant._RESET_WAIT", 0),
        patch("usb.backend.libusb1.get_backend"),
        patch.object(radio, "detect", return_value=True),
        patch("ant.asyncio.sleep", scan_time),
    ):
        radio.present = True
        rows = await radio.discover()
        # Ends openant's one-second wait for an event at once.
        driver.stopped = lambda: radio.node.ant._events.put(("response", (None, 0, [0])))
        links = {}
        for kind, address in [
            ("trainer", "ant:17:1234"),
            ("belt", "ant:120:65535"),
            ("power", "ant:11:22"),
            ("combined", "ant:121:9"),
            ("cadence", "ant:122:300"),
            ("speed", "ant:123:301"),
        ]:
            links[kind] = await radio.subscribe(kind, address, lambda *_: None)
        trainer = links["trainer"]
        trainer.last = time.monotonic()
        await trainer.request_page(54)
        await trainer.send("erg", 250)
        await trainer.send("grade", -1.5)
        await trainer.send("resistance", 0)
        await links["belt"].disconnect()
        await radio.subscribe("belt", "ant:120:77", lambda *_: None)
        await radio.shutdown()
    return {"options": options, "rows": rows, "written": driver.written}


def ant_vectors():
    names = {code: manufacturer(code) for code in range(6000)}
    return {
        "pages": pages(random.Random(4047)),
        "targets": targets(),
        "makers": {str(code): name for code, name in names.items() if name},
        # With and without low priority search (bit 5 of the advanced options).
        "sessions": [asyncio.run(session(options)) for options in (0xBA, 0x9A)],
    }
