"""Controller vectors for mobile/inputs.ts. test_vectors.py stores and checks them."""

import asyncio
import json
import random
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESCCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

import inputs
from inputs import (
    ZAP,
    ZWIFT_ASYNC_CHAR,
    ZWIFT_COMPANY_ID,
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
from trainer import ROLES, Trainer

real_wait_for = asyncio.wait_for


def varint(n):
    out = bytearray()
    while n > 127:
        out.append(n & 127 | 128)
        n >>= 7
    return bytes([*out, n])


def fields(*pairs):
    return b"".join(bytes([number << 3]) + varint(value) for number, value in pairs)


def message(rng, kind):
    if kind == 0x23:
        pressed = sum(1 << rng.randrange(18) for _ in range(rng.randrange(4)))
        return fields((1, ~pressed & 0xFFFFFFFF))
    count = 7 if kind == 0x07 else 2
    return fields(*((n, int(rng.random() < 0.7)) for n in range(1, count + 1)))


def decode_vectors(rng):
    decoders = {0x23: ride_buttons, 0x07: play_buttons, 0x37: click_buttons}
    rows = []
    for i in range(180):
        kind = [*decoders][i % 3]
        data = message(rng, kind)
        if i % 5 == 3:
            # Fields that Aero skips, in front of the ones that it reads.
            data = (
                rng.choice(
                    [b"\x52\x03abc", b"\x59" + bytes(8), b"\x5d" + bytes(4), b"\x50\xff\x01"]
                )
                + data
            )
        if i % 10 == 9:
            data = rng.choice([data[:-1], rng.randbytes(9), b"\x08" + b"\xff" * 12, b""])
        try:
            buttons = sorted(decoders[kind](data))
        except (ValueError, StopIteration, IndexError):
            buttons = None
        rows.append([kind, data.hex(), buttons])
    return rows


def stick_vectors(rng):
    edges = [-32768, -16001, -16000, -15999, 0, 15999, 16000, 32767]
    points = [(x, y) for x in edges for y in edges]
    points += [(rng.randint(-32768, 32767), rng.randint(-32768, 32767)) for _ in range(40)]
    return [[x, y, sorted(stick_directions(x, y, False))] for x, y in points]


def raw(key):
    return key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )[1:]


def characteristics(uuids, rx="write-without-response"):
    names = [["notify"], [rx], ["indicate"]]
    return [SimpleNamespace(uuid=u, properties=p) for u, p in zip(uuids, names)]


NAMED = (ZWIFT_ASYNC_CHAR, ZWIFT_SYNC_RX_CHAR, ZWIFT_SYNC_TX_CHAR)


async def session(rng, kind, zwift_kind, service, chars, replies, sent=()):
    """One controller: what it answers to each handshake, and what it sends then."""
    own, peer = (
        ec.derive_private_key(rng.getrandbits(200) + 1, ec.SECP256R1()) for _ in range(2)
    )
    secret = peer.exchange(ec.ECDH(), own.public_key())
    material = HKDF(hashes.SHA256(), 36, raw(peer) + raw(own), b"").derive(secret)
    cipher = AESCCM(material[:32], tag_length=4)
    counter = 0

    def packet(item):
        nonlocal counter
        if isinstance(item, bytes):
            return item.replace(b"<key>", raw(peer))
        head = counter.to_bytes(4, "little")
        counter += 1
        return head + cipher.encrypt(material[32:] + head, item["plain"], None)

    listeners, writes, log = {}, [], []
    replies = [[packet(p) for p in r] for r in replies]
    sent = [packet(p) for p in sent]

    async def write(ch, data, response):
        writes.append([ch.uuid, data.hex(), response])
        for data in replies[len(writes) - 1]:
            [*listeners.values()][-1](None, data)

    client = SimpleNamespace(
        services=SimpleNamespace(
            get_characteristic=lambda u: next((c for c in chars if c.uuid == u), None),
            get_service=lambda u: SimpleNamespace(characteristics=chars)
            if u == service
            else None,
        ),
        start_notify=AsyncMock(side_effect=lambda ch, cb: listeners.update({ch.uuid: cb})),
        write_gatt_char=write,
    )
    controllers = Controllers()
    refused = None
    with (
        patch.object(inputs, "report", log.append),
        patch.object(ec, "generate_private_key", lambda curve: own),
        patch("asyncio.wait_for", lambda work, _: real_wait_for(work, 0.01)),
    ):
        try:
            await connect_play(client, kind, controllers, zwift_kind)
        except (ValueError, TimeoutError) as e:
            refused = type(e).__name__
        for data in sent:
            [*listeners.values()][0](None, data)
    return {
        "kind": kind,
        "zwiftKind": zwift_kind,
        "service": service,
        "characteristics": [[c.uuid, c.properties] for c in chars],
        "private": own.private_bytes(
            serialization.Encoding.DER,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        ).hex(),
        "public": "04" + raw(own).hex(),
        "replies": [[p.hex() for p in r] for r in replies],
        "sent": [p.hex() for p in sent],
        "listeners": [*listeners],
        "writes": writes,
        "reports": [[p["id"], p["name"], p["buttons"]] for p in log],
        "refused": refused,
        "error": controllers.error,
    }


async def session_vectors(rng):
    def secret(kind, count):
        rows = [{"plain": bytes([kind]) + message(rng, kind)} for _ in range(count)]
        # The last one always changes something, so a test knows when it's done.
        held = {0x23: (1, 0), 0x07: (2, 0), 0x37: (1, 0)}[kind]
        return [*rows, {"plain": bytes([kind]) + fields(held)}]

    def plain(kind, count):
        return [p["plain"] for p in secret(kind, count)]

    named = characteristics(NAMED)
    keyed = [b"RideOn\x01\x03<key>"]
    noise = [
        {"plain": b""},
        {"plain": b"\x19\x10\x42"},
        {"plain": bytes([0x07]) + b"\x08" * 300},
    ]
    found = ["0000abc1-" + ZAP[9:], "0000abc2-" + ZAP[9:], "0000abc3-" + ZAP[9:]]
    cases = [
        ("playLeft", "playLeft", ZAP, named, [keyed], secret(0x07, 12)),
        ("playRight", "playRight", ZAP, characteristics(NAMED, "write"),
         [[b"RideOn\x01\x01<key>"]], secret(0x07, 12)),
        ("playLeft", "rideLeft", ZWIFT_RIDE_SVC, named, [[b"RideOn"]], plain(0x23, 12)),
        ("playLeft", "rideLeft", ZWIFT_RIDE_SVC, named, [keyed], secret(0x23, 12)),
        ("playRight", "rideRight", ZWIFT_RIDE_SVC, named, [[], keyed], secret(0x23, 5)),
        ("playRight", "click", ZAP, named, [plain(0x37, 0)], plain(0x37, 5)),
        ("playLeft", "", ZAP, named, [[], [b"RideOn"]], plain(0x07, 5)),
        ("playLeft", "rideUnknown", ZWIFT_RIDE_SVC, characteristics(found),
         [[b"RideOn\x02"]], plain(0x23, 5)),
        # Damaged, empty and unknown messages, and a second handshake.
        ("playLeft", "playLeft", ZAP, named, [keyed],
         [b"\x07\x08\x01", *noise, b"\x09" * 20, *secret(0x07, 1)]),
        ("playLeft", "playLeft", ZAP, named, [keyed],
         [*secret(0x07, 1), b"RideOn", b"\x23", b"\x44\x08\x01", *plain(0x07, 1)[:1],
          b"\x23" + fields((1, 0xFFFFFDFF))]),
        # No usable characteristic, no answer, and a key that is not on the curve.
        ("playLeft", "playLeft", ZAP, named[:1], []),
        ("playLeft", "playLeft", ZAP, named, [[], []]),
        ("playLeft", "playLeft", ZAP, named, [[b"RideOn\x01\x03" + bytes(range(64))], []]),
    ]
    return [await session(rng, *case) for case in cases]


async def nothing():
    for row in []:
        yield row


async def scan_vectors(rng):
    """What each advertisement becomes in the list of devices."""
    names = [None, "Zwift SF2", "Zwift Ride", "ZWIFT RIDE 2", "Zwift Play", "KICKR"]
    uuids = [ZAP, ZWIFT_RIDE_SVC, *(u for u, role in ROLES.items() if role in ("power", "trainer"))]
    adverts = []
    for i in range(120):
        data = {}
        if i % 3:
            code = rng.choice([[], [2], [3], [7], [8], [9], [1], [8, 4, 4]])
            data = {ZWIFT_COMPANY_ID: bytes(code)}
        if i % 7 == 0:
            data[76] = b"\x08"
        adverts.append(
            {
                "address": f"C{i // 10}:{i % 10}A:0{i % 7}",
                "name": rng.choice(names),
                "uuids": rng.sample(uuids, rng.randint(0, 2)),
                "rssi": -rng.randint(40, 90),
                "manufacturer": data,
            }
        )
    found = {
        a["address"]: (
            SimpleNamespace(address=a["address"], name=a["name"]),
            SimpleNamespace(
                service_uuids=a["uuids"], rssi=a["rssi"], manufacturer_data=a["manufacturer"]
            ),
        )
        for a in adverts
    }
    with (
        patch("trainer.known", nothing),
        patch("trainer.BleakScanner.discover", AsyncMock(return_value=found)),
    ):
        rows = await Trainer().scan()
    for a in adverts:
        a["manufacturer"] = {str(k): v.hex() for k, v in a["manufacturer"].items()}
    return {"adverts": adverts, "rows": rows}


async def link_vectors(rng):
    """Which controllers of a scan are connected, and in which role."""
    runs = []
    for _ in range(150):
        listing = {}
        for address in rng.sample(["a", "b", "c", "d", "ant:e"], rng.randint(0, 4)):
            zwift_kind = rng.choice(
                ["", "rideUnknown", "rideLeft", "rideRight", "playLeft", "playRight", "click"]
            )
            roles = [rng.choice(["play", "playLeft", "playRight", "power"])]
            listing[address] = {"roles": roles, **({"zwiftKind": zwift_kind} if zwift_kind else {})}
        wanted = {r: rng.choice("abcz") for r in ("playLeft", "playRight") if rng.random() < 0.3}
        asleep = rng.choice("abcd")
        t = Trainer()
        t.listing, t.wanted = listing, dict(wanted)
        calls = []

        async def connect(role, address):
            calls.append([role, address])
            t.wanted[role] = address
            t.clients[role] = SimpleNamespace(is_connected=address != asleep)

        t.connect = connect
        try:
            linked = await t.auto_link_zwift()
        except ValueError as e:
            linked = str(e)
        runs.append([listing, wanted, asleep, calls, linked])
    return runs


async def collect():
    rng = random.Random(82)
    return {
        "decode": decode_vectors(rng),
        "sticks": stick_vectors(rng),
        "sessions": await session_vectors(rng),
        "scan": await scan_vectors(rng),
        "link": await link_vectors(rng),
    }


def build():
    with patch("trainer.report", lambda event, **_: None):
        # The tuples and byte keys become what a JSON reader sees.
        return json.loads(json.dumps(asyncio.run(collect())))
