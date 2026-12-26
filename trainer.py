"""Transport-independent source selection and trainer control for one local rider."""

import asyncio
import json
import struct
import time
from contextlib import suppress

from bleak import BleakClient, BleakScanner
from bleak.exc import BleakBluetoothNotAvailableError, BleakError
from bleak.uuids import normalize_uuid_16

from ant import AntLink, Radio
from calibration import Calibration
from diagnostics import elapsed, health, report
from inputs import ZWIFT_COMPANY_ID, ZWIFT_DEVICE_IDS, Controllers, connect_play
from sensors import (
    CSC,
    METER_ROLES,
    POWER,
    ROLES,
    Asleep,
    PowerBuffer,
    PowerMatch,
    Revolutions,
    known,
    rotates,
    sensor_profile,
)

BIKE = normalize_uuid_16(0x2AD2)
CONTROL = normalize_uuid_16(0x2AD9)
HEART = normalize_uuid_16(0x2A37)


def bike_data(data):
    (flags,) = struct.unpack_from("<H", data)
    i = 2 if flags & 1 else 4
    values = {}
    for bit, size, key in [
        (1, 2, None),
        (2, 2, "rpm"),
        (3, 2, None),
        (4, 3, None),
        (5, 2, None),
        (6, 2, "watts"),
        (7, 2, None),
        (8, 5, None),
        (9, 1, "hr"),
    ]:
        if flags & (1 << bit):
            if i + size > len(data):
                raise ValueError("Short packet")
            if key:
                value = int.from_bytes(
                    data[i : i + size], "little", signed=key == "watts"
                )
                values[key] = max(0, round(value / 2) if key == "rpm" else value)
            i += size
    return values


def scan_failure(e):
    """Why nothing was found. A Mac asks the rider once whether Aero may use Bluetooth."""
    if not isinstance(e, BleakBluetoothNotAvailableError):
        return f"Bluetooth scan: {e}"
    if e.reason.name.startswith("DENIED"):
        return "Bluetooth scan: allow Bluetooth for Aero in System Settings → Privacy & Security"
    return f"Bluetooth scan: {e.args[0]}"


# Holding an assignment while the rider prepares is independent of live sample
# expiry and of the active trainer's dead-man timer.
SETUP_WINDOW = 20 * 60
# Opening an ANT+ stick takes a second or two. The rider's settings wait this long for it.
SETUP_WAIT = 10
# The rider's scan goes on for this long, or until they stop it.
LIVE_SCAN = 120
# Its results stay on the list a while longer.
FOUND_AGE = 60
SIGNAL_MAX_AGE = 4
CONTROL_MAX_AGE = 4
KINDS = (
    "trainer",
    "belt",
    *METER_ROLES,
    "combined",
    "cadence",
    "speed",
    "playLeft",
    "playRight",
)


class Trainer:
    def __init__(self):
        self.devices = {}
        self.last_seen = {}
        self.ble_lock = asyncio.Lock()
        self.ble_retry = None
        self.live_scan = self.live_pass = None
        self.found = {}
        self.found_until = 0
        self.file = None
        self.own = None
        self.failed_setup = set()
        self.listing = {}
        self.clients = {}
        self.samples = {}
        self.power_buffers = {}
        self.frame_start = None
        self.match_pair = None
        self.match_context = None
        self.sub_samples = {}
        self.lock = asyncio.Lock()
        # An optional sensor pairing must never delay a workout heartbeat or stop.
        self.setup_lock = asyncio.Lock()
        self.pending = None
        self.target = self.owner = None
        self.last = 0
        self.route = {
            "watts": "trainer",
            "rpm": "auto",
            "kph": "auto",
            "hr": "auto",
            "mode": "erg",
            "sensitivity": "balanced",
            "level": 0,
            "wheel": 2105,
        }
        self.match = PowerMatch()
        self.pads = Controllers()
        self.radio = Radio()
        self.calibration = Calibration(self)
        self.alert = ""
        self.release_unconfirmed = False
        self.next_release = 0
        self.errors = {}
        self.wanted = {}
        self.features = {}
        self.connecting = set()
        self.next_retry = {}
        self.waiting_since = {}
        self.sent = None
        self.ant_time = 0

    def remember(self, file):
        """Start with the sensors in this file, and keep it up to date."""
        self.file = file
        self.recall(file, KINDS)

    async def belong(self, own):
        """Another rider, whose heart rate belt is in the file `own`. All other sensors stay
        connected. The first rider's belt is in the same file as those."""
        if not self.file or own == self.own:
            return
        file, self.file = self.file, None  # The belt only leaves. It isn't forgotten.
        try:
            if self.wanted.get("belt"):
                await self.connect("belt", "")
        finally:
            self.file = file
        self.own = own
        self.recall(own or file, ("belt",))

    def recall(self, file, kinds):
        with suppress(OSError, ValueError, TypeError, KeyError, AttributeError):
            for kind, row in json.loads(file.read_text()).items():
                if kind in kinds and isinstance(row["address"], str):
                    self.listing[row["address"]] = {
                        "name": str(row["name"]),
                        "roles": list(row["roles"]),
                        "source": "Remembered",
                        "rssi": None,
                        **{k: row[k] for k in ("zwiftKind",) if k in row},
                    }
                    self.wanted[kind] = row["address"]

    def save_sensors(self):
        if not self.file:
            return
        rows = {}
        for kind, address in self.wanted.items():
            row = self.listing.get(address, {})
            rows[kind] = {
                "address": address,
                "name": row.get("name", address),
                "roles": row.get("roles", []),
                **{k: row[k] for k in ("zwiftKind",) if k in row},
            }
        files = {self.file: rows}
        if self.own:
            files[self.own] = {k: rows.pop(k) for k in ("belt",) if k in rows}
            with suppress(OSError, ValueError, KeyError):
                rows["belt"] = json.loads(self.file.read_text())["belt"]
        for file, rows in files.items():
            with suppress(OSError):
                file.parent.mkdir(parents=True, exist_ok=True)
                temp = file.with_suffix(".tmp")
                temp.write_text(json.dumps(rows))
                temp.replace(file)

    async def foreground(self):
        # A user scan, replacement or disconnect outranks a sleeping device.
        # Cancel only the child task, never the maintenance or workout loop.
        for task in (self.ble_retry, self.live_pass):
            if task and not task.done():
                if not task.cancelling():
                    task.cancel()
                await asyncio.gather(task, return_exceptions=True)

    async def set_up(self):
        """Waits while a sensor connects, but not forever."""
        with suppress(TimeoutError):
            async with asyncio.timeout(SETUP_WAIT), self.setup_lock:
                pass

    async def listen(self, on):
        """The rider's Bluetooth scan. Results show up in the status as it goes on."""
        task, self.live_scan = self.live_scan, None
        if task and not task.done():
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        if on:
            if self.owner:
                raise ValueError("Pause before scanning")
            self.found = {}
            self.live_scan = asyncio.create_task(self._listen())

    async def _listen(self):
        start = time.monotonic()
        try:
            while time.monotonic() - start < LIVE_SCAN and not self.owner:
                self.live_pass = asyncio.create_task(self._pass())
                try:
                    await self.live_pass
                except asyncio.CancelledError:
                    if asyncio.current_task().cancelling():
                        self.live_pass.cancel()
                        raise
                # Another step may be waiting for the radio.
                await asyncio.sleep(0.2)
                while self.setup_lock.locked():
                    await asyncio.sleep(0.2)
        except ValueError as e:
            self.alert = str(e)
        finally:
            self.found_until = time.monotonic() + FOUND_AGE
            report(
                "sensor-scan",
                transport="ble",
                count=len(self.found),
                elapsedMs=elapsed(start),
            )

    async def _pass(self):
        async with self.ble_lock:
            rows = await self._scan("ble", live=True)
        self.found.update(rows)
        self.woke(rows)

    def seek(self):
        """The rider is back. Look again for sensors that Aero had given up on."""
        for kind in self.wanted:
            if self.next_retry.get(kind) == float("inf"):
                self.next_retry.pop(kind)
                self.waiting_since.pop(kind, None)
                self.errors.pop(kind, None)

    def same(self, kind, address, name, roles):
        """Whether this is the rider's watch under a new address."""
        known = self.wanted.get(kind, "")
        return (
            kind == "belt"
            and address != known
            and rotates(address)
            and rotates(known)
            and name == self.listing.get(known, {}).get("name")
            and "belt" in roles
        )

    def moved(self, kind, address):
        """Keep the watch under its new address."""
        old = self.wanted[kind]
        self.listing[address] = {**self.listing[address], **self.listing.pop(old)}
        self.wanted[kind] = address
        self.save_sensors()

    async def hear(self, kind, address):
        """Listen for one sensor, for a moment."""
        if not (kind == "belt" and rotates(address)):
            return await BleakScanner.find_device_by_address(address, timeout=3)
        return await BleakScanner.find_device_by_filter(
            lambda d, ad: d.address == address
            or self.same(
                kind,
                d.address,
                ad.local_name or d.name,
                [ROLES.get(u.lower()) for u in ad.service_uuids],
            ),
            timeout=3,
        )

    def woke(self, rows):
        """Sensors that Aero waits for connect as soon as a scan hears them."""
        for kind, address in list(self.wanted.items()):
            for other, row in rows.items():
                if address not in rows and self.same(kind, other, row["name"], row["roles"]):
                    self.moved(kind, other)
                    address = other
            client = self.clients.get(kind)
            if (
                address in rows
                and kind not in self.failed_setup
                and not (client and client.is_connected)
            ):
                self.next_retry.pop(kind, None)
                self.waiting_since[kind] = time.monotonic()

    async def scan(self, protocol="ble"):
        if self.owner:
            raise ValueError("Pause before scanning")
        await self.foreground()
        async with self.ble_lock:
            rows = await self._scan(protocol)
        self.woke(rows)
        return rows

    async def _scan(self, protocol, live=False):
        start = time.monotonic()
        if self.owner:
            raise ValueError("Pause before scanning")
        handles = {}
        if protocol == "ant":
            try:
                rows = await self.radio.discover()
            except Exception as e:
                raise ValueError(
                    f"ANT+ scan failed. Check USB permissions or WinUSB. {e}"
                ) from e
        else:
            rows = {}
            if self.alert.startswith(
                ("OS device list", "Showing connected", "Bluetooth scan")
            ):
                self.alert = ""

            def add(dev, uuids, source, rssi=None, mfg=None, local_name=None):
                if source not in ("Live", "OS connected"):
                    return
                roles = sorted({ROLES[u.lower()] for u in uuids if u.lower() in ROLES})
                previous = rows.get(dev.address, {})
                name = local_name or dev.name or dev.address
                zwift_kind = previous.get("zwiftKind", "")
                if mfg and ZWIFT_COMPANY_ID in mfg and len(mfg[ZWIFT_COMPANY_ID]) >= 1:
                    dev_id = mfg[ZWIFT_COMPANY_ID][0]
                    if dev_id in ZWIFT_DEVICE_IDS:
                        z_label, z_role, zwift_kind = ZWIFT_DEVICE_IDS[dev_id]
                        roles = [r if r != "play" else z_role for r in roles] or [
                            z_role
                        ]
                        short_addr = dev.address[-5:].replace(":", "")
                        name = f"{z_label} • {short_addr}"
                elif "zwift sf2" in name.lower() or "zwift ride" in name.lower():
                    if (
                        "play" not in roles
                        and "playLeft" not in roles
                        and "playRight" not in roles
                    ):
                        roles = sorted(set(roles) | {"play"})
                    if not zwift_kind:
                        zwift_kind = "rideUnknown"
                if not roles and not (dev.name or local_name):
                    return
                handles[dev.address] = dev
                rows[dev.address] = {
                    "name": name,
                    "roles": sorted(set(roles) | set(previous.get("roles", []))),
                    "source": source,
                    "rssi": rssi,
                    **({"zwiftKind": zwift_kind} if zwift_kind else {}),
                }

            try:
                async for dev, uuids, source in known():
                    add(dev, uuids, source)
            except Exception as e:  # noqa: BLE001 - allow active scanning if OS discovery fails
                self.alert = f"OS device list unavailable: {e}"
            try:
                result = await BleakScanner.discover(timeout=6, return_adv=True)
                for dev, ad in result.values():
                    add(
                        dev,
                        ad.service_uuids,
                        "Live",
                        ad.rssi,
                        getattr(ad, "manufacturer_data", None),
                        getattr(ad, "local_name", None),
                    )
            except (BleakError, OSError) as e:
                if not rows:
                    raise ValueError(scan_failure(e)) from e
                self.alert = f"Showing connected devices only: {e}"
        if not live:
            report(
                "sensor-scan",
                transport=protocol,
                count=len(rows),
                elapsedMs=elapsed(start),
            )
        # Never offer a sleeping, remembered device as a current scan result.
        for key in list(self.listing):
            if (
                key.startswith("ant:") == (protocol == "ant")
                and key not in rows
                and not (live and key in self.found)
                and key not in self.wanted.values()
            ):
                self.listing.pop(key)
                self.last_seen.pop(key, None)
                self.devices.pop(key, None)
        # Commit the displayed rows and their exact BLEDevice objects together.
        # A second scan must replace handles, not delete the ones just found.
        self.devices.update(handles)
        self.last_seen.update(dict.fromkeys(handles, time.monotonic()))
        self.listing.update(rows)
        return rows

    def configure(self, route):
        if self.owner or self.lock.locked() or self.setup_lock.locked():
            raise ValueError("Pause before changing sources")
        if not isinstance(route, dict) or route.keys() - self.route.keys():
            raise ValueError("Invalid sensor settings")
        r = {**self.route, **route}
        if type(r["level"]) not in (int, float) or type(r["wheel"]) != int:
            raise ValueError("Invalid level or wheel circumference")
        allowed = {
            "watts": ["trainer", *METER_ROLES, "rpm", "kph"],
            "rpm": ["auto", *METER_ROLES, "trainer", "combined", "cadence"],
            "hr": ["auto", "belt", "trainer"],
            "kph": ["auto", *METER_ROLES, "trainer", "speed", "combined"],
            "mode": ["erg", "free", "match", "grade", "resistance"],
            "sensitivity": tuple(PowerMatch.profiles),
        }
        if any(r[k] not in options for k, options in allowed.items()):
            raise ValueError("Unknown source")
        if not 500 <= r["wheel"] <= 3000:
            raise ValueError("Enter wheel circumference in mm (500–3000)")
        if r["mode"] != "free" and r["watts"] in ("rpm", "kph"):
            if "watts" in route and route["watts"] in ("rpm", "kph"):
                raise ValueError("Recording without power requires Free ride")
            r["watts"] = "trainer"
        if r["mode"] == "match" and r["watts"] not in METER_ROLES:
            r["watts"] = next((k for k in METER_ROLES if k in self.clients), "power")
        if r["mode"] == "resistance" and not 0 <= r["level"] <= 100:
            raise ValueError("Resistance must be 0–100%")
        if r["mode"] == "grade" and not -10 <= r["level"] <= 15:
            raise ValueError("Grade must be −10 to 15%")
        report("route", **r)
        changed = any(
            r[key] != self.route[key] for key in ("mode", "watts", "sensitivity")
        )
        self.route = r
        if changed:
            self.reset_match()
        self.radio.wheel = r["wheel"] / 1000

    def devices_name(self, c):
        name = self.listing.get(c.address, {}).get("name", c.address)
        maker = getattr(c, "maker", "")
        return f"{maker} • {name}" if maker and not name.startswith(maker) else name

    def status(self):
        now = time.monotonic()
        devices = {
            k: self.devices_name(c) for k, c in self.clients.items() if c.is_connected
        }
        raw = {}
        ages = {}
        for key, (v, t) in self.samples.copy().items():
            if now - t >= SIGNAL_MAX_AGE:
                continue
            if key == "belt":
                kind, metric = "belt", "hr"
            elif "." in key:
                kind, metric = key.split(".")
            else:
                kind, metric = "trainer", key
            if kind in devices:
                raw.setdefault(kind, {})[metric] = v
                ages[kind, metric] = round((now - t) * 1000)
        values = {}
        sources = {}
        for metric, priority in {
            "watts": ["trainer"],
            "rpm": ["cadence", "combined", "power", "trainer"],
            "hr": ["belt", "trainer"],
            "kph": ["speed", "combined", "trainer", "power"],
        }.items():
            choice = self.route[metric]
            if metric == "watts" and choice in ("rpm", "kph"):
                continue
            # Only Automatic may substitute another device. A pinned source
            # that drops out must leave a gap instead of inventing continuity.
            candidates = priority if choice == "auto" else [choice]
            for kind in candidates:
                if metric in raw.get(kind, {}):
                    values[metric] = raw[kind][metric]
                    sources[metric] = kind
                    break
        waiting = {
            k: max(0, round(SETUP_WINDOW - now + t))
            for k, t in self.waiting_since.items()
            if k not in devices
            and k in self.wanted
            and self.next_retry.get(k) != float("inf")
        }
        scanning = bool(self.live_scan and not self.live_scan.done())
        client = self.clients.get("trainer")
        if isinstance(client, AntLink) and client.capabilities:
            self.features = client.capabilities
        return dict(
            **values,
            waiting=waiting,
            setupSeconds=SETUP_WINDOW,
            devices=devices,
            raw=raw,
            sources=sources,
            powerAgeMs={
                kind: ages[kind, "watts"]
                for kind in ("trainer", *METER_ROLES)
                if (kind, "watts") in ages
            },
            matchPhase=self.match.phase if self.route["mode"] == "match" else None,
            matchPair=self.match_pair,
            ageMs={m: ages[k, m] for m, k in sources.items()},
            route=self.route,
            features=self.features,
            target=self.target,
            owner=bool(self.owner),
            ant=self.radio.present,
            antError=self.radio.error,
            calibration=self.calibration.state,
            controllers=self.pads.names,
            inputError=self.pads.error,
            alert=(
                "Release not confirmed. Check the trainer before continuing."
                if self.release_unconfirmed
                else self.alert
            ),
            releaseUnconfirmed=self.release_unconfirmed,
            errors=self.errors,
            connecting=sorted(self.connecting),
            manualRetry=sorted(
                k for k in self.failed_setup if self.next_retry.get(k) == float("inf")
            ),
            wanted=self.wanted,
            names={k: self.listing.get(a, {}).get("name", a) for k, a in self.wanted.items()},
            scanning=scanning,
            found=self.found if scanning or now < self.found_until else {},
        )

    def store(self, kind, values, channel=""):
        now = time.monotonic()
        for key, v in values.items():
            if v is None:
                continue
            if (
                key in ("kph", "rpm", "watts")
                and not 0 <= v <= {"kph": 200, "rpm": 260, "watts": 5000}[key]
            ):
                continue
            if key == "hr" and not 0 < v < 255:
                continue
            if kind == "trainer" and channel:
                self.sub_samples[(channel, key)] = (v, now)
                # A KICKR can publish both FTMS and Cycling Power. Alternating
                # streams can mix different reporting delays and smoothing.
                if channel == "power" and key == "watts":
                    ftms = self.sub_samples.get(("ftms", key))
                    if ftms and now - ftms[1] < 1.8:
                        continue
                if key in ("rpm", "kph") and v == 0:
                    other_live = any(
                        ov > 0 and now - ot < SIGNAL_MAX_AGE
                        for (ch, mk), (ov, ot) in self.sub_samples.items()
                        if mk == key and ch != channel
                    )
                    if other_live:
                        continue
            field = (
                key
                if kind == "trainer"
                else "belt"
                if kind == "belt"
                else kind + "." + key
            )
            self.samples[field] = (v, now)
            if key == "watts":
                if kind not in self.power_buffers:
                    self.power_buffers[kind] = PowerBuffer()
                self.power_buffers[kind].add(now, v)

    def update(self, _, data):
        try:
            values = bike_data(data)
            if not data[0] & 1:
                values["kph"] = struct.unpack_from("<H", data, 2)[0] / 100
            self.store("trainer", values, channel="ftms")
        except (ValueError, IndexError, struct.error):
            self.errors["trainer"] = "Incomplete Indoor Bike Data packet"

    def pulse(self, _, data):
        if len(data) >= 2 + (data[0] & 1):
            self.store(
                "belt", {"hr": int.from_bytes(data[1 : 2 + (data[0] & 1)], "little")}
            )

    def response(self, _, data):
        if (
            self.pending
            and not self.pending.done()
            and len(data) >= 3
            and data[:2] == bytes([128, self.op])
        ):
            self.pending.set_result(bytes(data[2:]))

    def lost(self, kind, client):
        if self.clients.get(kind) is not client:
            return
        report("sensor-attach", role=kind, transport="ble", status="lost")
        self.waiting_since.setdefault(kind, time.monotonic())
        self.errors[kind] = "Signal lost • reconnecting"
        if kind.startswith("play"):
            self.pads.update(kind, None, set())

    async def notify(self, kind, client, characteristic, callback):
        # Bluetooth stacks can deliver queued packets after a disconnect. Only
        # the current assignment can supply measurements or acknowledge a write.
        def current(sender, data):
            if self.clients.get(kind) is client and client.is_connected:
                callback(sender, data)

        await client.start_notify(characteristic, current)

    async def subscribe(self, kind, client):
        if kind.startswith("play"):
            z_kind = self.listing.get(client.address, {}).get("zwiftKind", "")
            await connect_play(client, kind, self.pads, zwift_kind=z_kind)
            return
        required = {
            "trainer": BIKE,
            "belt": HEART,
            "power": POWER,
            "combined": CSC,
            "speed": CSC,
            "cadence": CSC,
        }[sensor_profile(kind)]
        if not client.services.get_characteristic(required):
            if client.services.get_characteristic(POWER):
                raise ValueError(
                    "This device offers Cycling Power. Connect as Power meter and choose Free ride for an uncontrolled trainer."
                )
            raise ValueError(f"No {kind} service. Select the role matching the device.")
        if kind == "trainer":
            await self.notify(kind, client, BIKE, self.update)
            if not client.services.get_characteristic(CONTROL):
                self.features = {"erg": False, "grade": False, "resistance": False}
                return
            await self.notify(kind, client, CONTROL, self.response)
            fc = client.services.get_characteristic(normalize_uuid_16(0x2ACC))
            if fc:
                try:
                    data = await client.read_gatt_char(fc)
                except BleakError:
                    data = b""
                targets = int.from_bytes(data[4:8], "little")
                if len(data) >= 8:
                    self.features = {
                        "erg": bool(targets & 8),
                        "grade": bool(targets & (1 << 13)),
                        "resistance": bool(targets & 4),
                    }
            if client.services.get_characteristic(POWER):
                with suppress(BleakError):
                    await self.subscribe_meter(client, kind, POWER, channel="power")
            if client.services.get_characteristic(CSC):
                with suppress(BleakError):
                    await self.subscribe_meter(client, kind, CSC, channel="csc")
        elif kind == "belt":
            await self.notify(kind, client, HEART, self.pulse)
        else:
            await self.subscribe_meter(client, kind, required)

    async def subscribe_meter(self, client, kind, char, channel=""):
        counter = Revolutions()

        def packet(_, data):
            try:
                self.store(
                    kind,
                    counter.parse(data, char == POWER, self.radio.wheel),
                    channel=channel,
                )
            except (IndexError, struct.error):
                self.errors[kind] = "Invalid cycling measurement"

        await self.notify(kind, client, char, packet)

    def reset_match(self):
        self.match_context = None
        self.match_pair = None
        self.match = PowerMatch(self.route["sensitivity"])

    def clear_samples(self, kind, preserve_features=False):
        self.power_buffers.pop(kind, None)
        if kind in ("trainer", self.route["watts"]):
            self.match_pair = None
            self.match.pause()
        if kind == "trainer":
            if not preserve_features:
                self.features = {}
            self.sub_samples.clear()
        for key in list(self.samples):
            if (
                key.startswith(kind + ".")
                or key == kind
                or (kind == "trainer" and "." not in key and key != "belt")
            ):
                self.samples.pop(key, None)

    def busy(self, kind, auto=True):
        """A ride goes on without a lost strap or cadence sensor, so these may come back
        during one. Only a pause lets go of the trainer and the power source."""
        optional = auto and kind not in ("trainer", self.route["watts"])
        riding = self.owner or self.lock.locked()
        return self.setup_lock.locked() or bool(riding and not optional)

    async def connect(self, kind, address, auto=False):
        if kind not in KINDS:
            raise ValueError("Select a sensor role")
        if not auto and not self.owner:
            await self.calibration.stop()
            await self.foreground()
        if self.busy(kind, auto):
            raise ValueError("Wait for pause or connection to finish")
        if address and any(a == address and k != kind for k, a in self.wanted.items()):
            raise ValueError(
                "Device already assigned. Choose it from the source selectors instead."
            )
        if (
            address
            and address.startswith("ant:")
            and sensor_profile(kind)
            not in self.listing.get(address, {}).get("roles", [])
        ):
            raise ValueError("Choose a compatible ANT+ device")
        async with self.setup_lock:
            start = time.monotonic()
            previous = self.wanted.get(kind)
            if not auto:
                self.waiting_since.pop(kind, None)
                self.next_retry.pop(kind, None)
                self.failed_setup.discard(kind)
            transport = (
                "ant"
                if (address or self.wanted.get(kind, "")).startswith("ant:")
                else "ble"
            )
            report(
                "sensor-attach",
                role=kind,
                transport=transport,
                action="retry" if auto else "connect" if address else "disconnect",
            )
            self.connecting.add(kind)
            self.errors.pop(kind, None)
            client = None
            replacing = False
            features = self.features
            try:
                # Preserve the working sensor until its BLE replacement has
                # subscribed. Old callbacks are fenced by client identity.
                old = self.clients.get(kind)
                replacing = bool(
                    old
                    and old.is_connected
                    and transport == "ble"
                    and address
                    and address != old.address
                    and not kind.startswith("play")
                )
                if not replacing:
                    self.clients.pop(kind, None)
                if not auto and not replacing:
                    self.wanted.pop(kind, None)
                if old and not replacing:
                    with suppress(Exception):
                        await old.disconnect()
                if kind.startswith("play"):
                    self.pads.update(kind, None, set())
                if not replacing:
                    self.clear_samples(kind)
                if not address:
                    if kind in ("trainer", self.route["watts"]):
                        self.reset_match()
                    return
                if address.startswith("ant:"):
                    client = await self.radio.subscribe(
                        kind,
                        address,
                        lambda c, v: (
                            self.store(kind, v) if self.clients.get(kind) is c else None
                        ),
                    )
                else:
                    async with self.ble_lock:
                        # After a restart, Aero knows a sensor before it hears it.
                        if address not in self.devices and (auto or address != previous):
                            raise ValueError("Scan Bluetooth again")
                        # Refresh old scan handles. Stop discovery before GATT
                        # setup so radios without concurrent scanning can link.
                        if (
                            not auto
                            and (
                                address not in self.devices
                                or time.monotonic() - self.last_seen.get(address, start) > 12
                            )
                            and self.listing.get(address, {}).get("source")
                            != "OS connected"
                        ):
                            seen = await BleakScanner.find_device_by_address(
                                address, timeout=4
                            )
                            if not seen:
                                raise Asleep("No recent advertisement")
                            self.devices[address] = seen
                            self.last_seen[address] = time.monotonic()
                        client = BleakClient(
                            self.devices[address],
                            timeout=35,
                            disconnected_callback=lambda c: self.lost(kind, c),
                        )
                        async with asyncio.timeout(48):
                            await client.connect()
                            report(
                                "sensor-attach",
                                role=kind,
                                transport="ble",
                                status="connected",
                                elapsedMs=elapsed(start),
                            )
                            if replacing and kind == "trainer":
                                self.features = {}
                            await self.subscribe(kind, client)
                            if not client.is_connected:
                                raise BleakError("Disconnected during setup")
                if replacing:
                    self.clear_samples(kind, preserve_features=True)
                if kind in ("trainer", self.route["watts"]) and self.match_context:
                    _, previous_trainer, _, previous_meter = self.match_context
                    previous = previous_trainer if kind == "trainer" else previous_meter
                    if client.address != previous:
                        self.reset_match()
                self.failed_setup.discard(kind)
                self.clients[kind] = client
                self.wanted[kind] = address
                if replacing:
                    with suppress(Exception):
                        await old.disconnect()
                if client.is_connected:
                    self.waiting_since.pop(kind, None)
                else:
                    self.waiting_since.setdefault(kind, start)
                report(
                    "sensor-attach",
                    role=kind,
                    status="subscribed",
                    elapsedMs=elapsed(start),
                )
                self.alert = ""
            except asyncio.CancelledError:
                if client is not None:
                    with suppress(Exception):
                        await client.disconnect()
                if replacing:
                    self.features = features
                if auto:
                    self.next_retry[kind] = time.monotonic() + 30
                    self.errors[kind] = "Reconnect deferred • retry when ready"
                    report(
                        "sensor-attach",
                        role=kind,
                        transport=transport,
                        status="deferred",
                    )
                raise
            except Exception as e:
                if client:
                    with suppress(Exception):
                        await client.disconnect()
                if replacing:
                    self.features = features
                    report(
                        "sensor-attach",
                        role=kind,
                        transport=transport,
                        status="failed",
                        reason=type(e).__name__,
                        elapsedMs=elapsed(start),
                    )
                    raise ValueError(
                        "Replacement unavailable. Previous assignment retained. Wake the sensor and rescan."
                    ) from e
                # A sensor that has worked before is never forgotten here.
                retryable = (
                    auto
                    or address == previous
                    or (
                        not address.startswith("ant:")
                        and isinstance(e, (TimeoutError, BleakError, OSError))
                        and address in self.devices
                    )
                )
                if retryable:
                    self.wanted[kind] = address
                    self.waiting_since.setdefault(kind, start)
                    # Allow one automatic retry of a failed initial setup.
                    # Previously working sensors retain reconnect-on-loss.
                    asleep = isinstance(e, Asleep)
                    if transport == "ble" and not auto and not asleep:
                        self.failed_setup.add(kind)
                    exhausted = auto and kind in self.failed_setup
                    self.next_retry[kind] = (
                        float("inf")
                        if exhausted
                        else time.monotonic() + (30 if auto else 15)
                    )
                    self.errors[kind] = (
                        "Waiting for ANT+ • check the USB receiver"
                        if transport == "ant"
                        else "Bluetooth setup failed twice • choose Retry or disconnect"
                        if exhausted
                        else "No signal • wake the sensor"
                        if asleep
                        else "Waiting for Bluetooth • wake the sensor, free its Bluetooth connection or use ANT+"
                    )
                    report(
                        "sensor-attach",
                        role=kind,
                        transport=transport,
                        reason=type(e).__name__,
                        status="waiting",
                        elapsedMs=elapsed(start),
                    )
                    return
                msg = (
                    "Connection timed out. Wake the sensor, bring it closer and close other apps."
                    if isinstance(e, TimeoutError)
                    else str(e) or type(e).__name__
                )
                report(
                    "sensor-attach",
                    role=kind,
                    reason=type(e).__name__,
                    status="failed",
                    elapsedMs=elapsed(start),
                )
                self.errors[kind] = msg
                raise ValueError(msg) from e
            finally:
                self.connecting.discard(kind)
                if not auto:
                    # The sensor before stays until another one has taken its place.
                    if address and previous:
                        self.wanted.setdefault(kind, previous)
                    self.save_sensors()

    async def command(self, op, payload=b""):
        self.op = op
        self.pending = asyncio.get_running_loop().create_future()
        async with asyncio.timeout(3):
            await self.clients["trainer"].write_gatt_char(
                CONTROL, bytes([op]) + payload, response=True
            )
            result, *values = await self.pending
        report("ble-response", opcode=op, code=result)
        if result != 1:
            raise ValueError(f"Trainer rejected command {op} (result {result})")
        return bytes(values)

    async def stop(self, *, pause=False):
        if self.owner:
            report("command", action="stop", mode=self.route["mode"])
        try:
            if self.owner and self.route["mode"] != "free":
                client = self.clients["trainer"]
                if isinstance(client, AntLink):
                    await client.send("resistance", 0)
                else:
                    await self.command(8, b"\x01")
                self.release_unconfirmed = False
        except BaseException:
            self.release_unconfirmed = True
            raise
        finally:
            self.owner = self.target = self.sent = None
            self.frame_start = None
            self.match_pair = None
            if pause and not self.release_unconfirmed:
                self.match.pause()
            else:
                self.reset_match()

    async def release_again(self):
        """A trainer that was lost may still hold its last target when it is back. No ride
        owns it any more, so nothing else would let go of it."""
        now = time.monotonic()
        if self.owner or self.lock.locked() or now < self.next_release:
            return
        self.next_release = now + 10
        async with self.lock:
            report("command", action="stop", mode=self.route["mode"])
            try:
                client = self.clients["trainer"]
                if isinstance(client, AntLink):
                    await client.send("resistance", 0)
                else:
                    # A new connection has to ask for control first.
                    await self.command(0)
                    await self.command(8, b"\x01")
            except Exception as error:  # noqa: BLE001 - it tries again, and the warning stays
                report("control-error", mode=self.route["mode"], reason=type(error).__name__)
                return
            self.release_unconfirmed = False

    def power_frame(self, state, now):
        start = self.frame_start
        self.frame_start = now
        if start is None:
            return None
        frame = {
            role: buffer.frame(start, now)
            for role, buffer in self.power_buffers.items()
            if "watts" in state["raw"].get(role, {})
        }
        frame["durationMs"] = round(1000 * (now - start))
        return frame

    def matched_target(self, target, state, now):
        role = self.route["watts"]
        trainer = state["raw"]["trainer"].get("watts")
        if trainer is None:
            raise ValueError("PowerMatch needs both trainer and meter watts")
        meter = state["watts"]
        stamps = (self.samples["watts"][1], self.samples[role + ".watts"][1])
        # End both integrations at the older notification. Never extrapolate
        # a lagging sensor to the newer one, or learn from a stale pair.
        end = min(stamps)
        pair = [
            self.power_buffers[k].average(end - 1, end)
            if k in self.power_buffers
            else None
            for k in ("trainer", role)
        ]
        aligned = None not in pair and min(trainer, meter) >= 30
        self.match_pair = None
        if aligned:
            trainer, meter = pair
            self.match_pair = [
                round(trainer, 1),
                round(meter, 1),
                round(1000 * (now - end)),
            ]
        return self.match.correct(
            target,
            trainer,
            meter,
            now,
            stamps=stamps,
            aligned=aligned,
            cadence=state["raw"][role].get("rpm", state["raw"]["trainer"].get("rpm")),
        )

    async def control(self, owner, watts, *, start=False, motion=None):
        required = {self.route["watts"]}
        if self.route["mode"] != "free":
            required.add("trainer")
        if required.intersection(self.connecting) and watts is not None:
            raise ValueError("Wait for sensor setup to finish")
        if start is True and self.calibration.active:
            # Pedaling for a spin down must not start the ride.
            if motion is not None:
                raise ValueError("Finish the calibration first")
            await self.calibration.stop()
        if start is True and self.live_scan:
            self.live_scan.cancel()
        async with self.lock:
            if self.owner and self.owner != owner:
                raise ValueError("Another session controls the trainer")
            if watts is None:
                return await self.stop(
                    pause=bool(self.owner) and self.route["mode"] == "match"
                )
            # Only a new Play action can acquire control. A late heartbeat
            # after a pause or a watchdog stop must never reapply resistance.
            if not self.owner and start is not True:
                raise ValueError("Ride paused. Press Play to resume.")
            if self.owner and time.monotonic() - self.last > CONTROL_MAX_AGE:
                await self.stop()
                raise ValueError("Workout heartbeat expired. Press Play to resume.")
            if not owner or type(watts) is not int or not 1 <= watts <= 2000:
                await self.stop()
                raise ValueError("Invalid ERG target")
            state = self.status()
            now = time.monotonic()
            mode = self.route["mode"]
            try:
                metric = (
                    self.route["watts"]
                    if self.route["watts"] in ("rpm", "kph")
                    else "watts"
                )
                if motion is not None:
                    limits = {"rpm": 10, "watts": 5, "kph": 2}
                    keys = ("watts", "rpm") if motion == "both" else (motion,)
                    if (
                        not start
                        or self.owner
                        or self.release_unconfirmed
                        or self.connecting
                        or state["ageMs"].get(metric, 9999) >= 2200
                        or any(
                            k not in limits
                            or state.get(k, 0) < limits[k]
                            or state["ageMs"].get(k, 9999) >= 2200
                            for k in keys
                        )
                    ):
                        raise ValueError(
                            "Motion signal changed. Press Play to restart."
                        )
                if metric != "watts" and (mode != "free" or metric not in state):
                    raise ValueError("Free ride sensor signal missing")
                if metric == "watts" and "watts" not in state:
                    raise ValueError(
                        "No signal from selected power source. Pedal and check Connections."
                    )
                if not self.owner:
                    report("command", action="start", mode=mode)
                frame = self.power_frame(state, now)
                if mode != "free":
                    if self.features.get("erg" if mode == "match" else mode) is False:
                        raise ValueError(
                            "Unsupported trainer mode. Choose Free ride or a supported mode."
                        )
                    if "trainer" not in state["devices"] or not state["raw"].get(
                        "trainer"
                    ):
                        raise ValueError("Trainer signal missing. Check Connections.")
                    if mode == "match":
                        # Keep device identities private. match_pair is numeric
                        # feedback for the rider's local recording only.
                        role = self.route["watts"]
                        context = (
                            owner,
                            self.clients["trainer"].address,
                            role,
                            self.clients[role].address,
                        )
                        if context != self.match_context:
                            self.reset_match()
                            self.match_context = context
                        watts = self.matched_target(watts, state, now)
                        mode = "erg"
                    value = watts if mode == "erg" else self.route["level"]
                    client = self.clients["trainer"]
                    if isinstance(client, AntLink):
                        self.owner = owner
                        if self.sent != value or now - self.ant_time >= 2:
                            await client.send(mode, value)
                            self.ant_time = now
                    else:
                        if not self.owner:
                            await self.command(0)
                            self.owner = owner
                            await self.command(7)
                        if self.sent != value:
                            if mode == "grade":
                                await self.command(
                                    17,
                                    struct.pack("<hhBB", 0, round(value * 100), 40, 51),
                                )
                            elif mode == "resistance":
                                await self.command(
                                    4, struct.pack("<h", round(value * 10))
                                )
                            else:
                                await self.command(5, struct.pack("<h", value))
                    if self.sent != value:
                        report("command", action="target", mode=mode)
                    self.sent = value
                    self.target = value
                    self.release_unconfirmed = False
                self.last = time.monotonic()
                self.alert = ""
                self.owner = owner
                return frame
            except BaseException as e:
                report("control-error", mode=mode, reason=type(e).__name__)
                await self.stop()
                raise

    async def watchdog(self):
        while True:
            await asyncio.sleep(0.5)
            async with self.lock:
                if self.owner and time.monotonic() - self.last > CONTROL_MAX_AGE:
                    report("watchdog", reason="heartbeat", elapsedMs=elapsed(self.last))
                    with suppress(Exception):
                        await self.stop()

    async def monitor(self):
        last = None
        while True:
            current = health(self.status())
            if current != last:
                report("sensor-health", **current)
                last = current
            await asyncio.sleep(1)

    async def maintain_links(self):
        now = time.monotonic()
        for kind, address in list(self.wanted.items()):
            if self.setup_lock.locked() or self.calibration.active:
                return
            if self.busy(kind):
                continue
            client = self.clients.get(kind)
            if client and client.is_connected:
                if (
                    isinstance(client, AntLink)
                    and kind == "trainer"
                    and client.capabilities is None
                    and not client.probed
                ):
                    # Read-only, requested once after finding a real trainer.
                    # Older FE-C devices may not answer. Lack of this optional
                    # information must never fail or release a ride.
                    client.probed = True
                    with suppress(ValueError, OSError):
                        await client.request_page(54)
                    if self.clients.get(kind) is not client or self.owner:
                        return
                if self.waiting_since.pop(kind, None) is not None:
                    report("sensor-attach", role=kind, status="ready")
                    self.errors.pop(kind, None)
                if kind == "trainer" and self.release_unconfirmed:
                    await self.release_again()
                continue
            if self.wanted.get(kind) != address:
                continue
            if self.next_retry.get(kind) == float("inf"):
                continue
            since = self.waiting_since.setdefault(kind, now)
            tired = now - since >= SETUP_WINDOW
            if tired and address.startswith("ant:"):
                # Free its ANT+ channel. It stays on the list, and Aero looks
                # again when the rider returns or a scan hears it.
                self.clients.pop(kind, None)
                self.next_retry[kind] = float("inf")
                if client:
                    with suppress(Exception):
                        await client.disconnect()
                report("sensor-attach", role=kind, status="expired")
                self.errors[kind] = "No signal for 20 minutes • scan to reconnect"
                continue
            if now < self.next_retry.get(kind, 0):
                continue
            if address.startswith("ant:"):
                # A full tracking channel with infinite search handles sensor sleep.
                # Rebind only if the USB receiver itself has disappeared and returned.
                if not self.radio.present or kind in self.radio.links:
                    continue
            else:
                # Do not occupy the control lock for the duration of sensor sleep.
                # During a ride, the radio is there for the trainer first.
                self.next_retry[kind] = now + (60 if tired else 20 if self.owner else 12)
                # The rider's scan has just heard this one.
                heard = (
                    self.devices.get(address)
                    if now - self.last_seen.get(address, -60) < 10
                    else None
                )
                try:
                    seen = heard
                    if not seen:
                        async with self.ble_lock:
                            if self.busy(kind):
                                return
                            seen = await self.hear(kind, address)
                    if not seen:
                        async for d, _, source in known():
                            if d.address == address and source == "OS connected":
                                seen = d
                                break
                except (BleakError, OSError, TimeoutError):
                    continue
                if not seen:
                    continue
                if self.busy(kind) or self.wanted.get(kind) != address:
                    return
                if rotates(address) and seen.address != address:
                    address = seen.address
                    self.listing.setdefault(address, {})
                    self.moved(kind, address)
                self.devices[address] = seen
            if self.busy(kind) or self.wanted.get(kind) != address:
                return
            self.next_retry[kind] = now + 15
            if address.startswith("ant:"):
                with suppress(ValueError):
                    await self.connect(kind, address, True)
            else:
                self.ble_retry = asyncio.create_task(self.connect(kind, address, True))
                try:
                    await self.ble_retry
                except asyncio.CancelledError:
                    if asyncio.current_task().cancelling():
                        raise
                except ValueError:
                    pass
                finally:
                    self.ble_retry = None
            break

    async def maintenance(self):
        while True:
            await asyncio.to_thread(self.radio.detect)
            idle = (
                not self.radio.links
                and time.monotonic() - self.radio.used >= SETUP_WINDOW
            )
            if (
                (idle or not self.radio.present)
                and self.radio.node
                and not self.owner
                and not self.lock.locked()
                and not self.radio.lock.locked()
            ):
                await self.radio.shutdown()
            try:
                await self.maintain_links()
            except Exception as error:  # noqa: BLE001 - isolate driver failures between retries
                report("sensor-attach", reason=type(error).__name__, status="retry")
            await asyncio.sleep(2)

    async def auto_link_zwift(self):
        """Auto-detect and link Zwift Ride (Left primary tunnels both sides) or Zwift Play Left+Right."""
        by_kind = {}
        unknown_zwift = []
        for addr, info in self.listing.items():
            if addr.startswith("ant:"):
                continue
            zk = info.get("zwiftKind", "")
            if zk and zk != "rideUnknown":
                by_kind.setdefault(zk, addr)
            elif any(
                r in ("play", "playLeft", "playRight") for r in info.get("roles", [])
            ):
                unknown_zwift.append(addr)

        assignments = {}
        if "rideLeft" in by_kind:
            assignments["playLeft"] = (by_kind["rideLeft"], "Zwift Ride (Left + Right)")
        else:
            for zk, role, label in (
                ("playLeft", "playLeft", "Zwift Play (Left)"),
                ("playRight", "playRight", "Zwift Play (Right)"),
                ("rideRight", "playRight", "Zwift Ride (Right)"),
                ("click", "playRight", "Zwift Click"),
            ):
                if zk in by_kind:
                    assignments.setdefault(role, (by_kind[zk], label))
            for addr in unknown_zwift:
                for role in ("playLeft", "playRight"):
                    if role not in assignments and self.wanted.get(role, addr) == addr:
                        assignments[role] = (addr, "Zwift controller (" + role + ")")
                        break

        linked = []
        for role, (addr, label) in assignments.items():
            if self.wanted.get(role) != addr:
                await self.connect(role, addr)
            if not getattr(self.clients.get(role), "is_connected", False):
                label += " (waiting for connection)"
            linked.append(label)

        if not linked:
            raise ValueError(
                "No Zwift Ride or Play controllers found. Wake both handlebars and scan Bluetooth first."
            )
        return linked
