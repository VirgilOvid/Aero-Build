"""A smart trainer and a heart rate strap for the Android emulator.

The emulator's Bluetooth talks to netsim, and Bumble can join it as another
device. So the app scans, connects and controls resistance through Android's
real Bluetooth code, without hardware.

    pip install "bumble[android]==0.0.236"
    python tests/virtual_trainer.py            # joins the running emulator

Every control command is printed. The rider pedals at 88 rpm and the power
follows the ERG target, or stays at 140 W without one.
"""

import asyncio
import struct
import sys
import time

from bumble.core import UUID, AdvertisingData
from bumble.device import Device
from bumble.gatt import Characteristic, CharacteristicValue, Service
from bumble.hci import Address
from bumble.transport import open_transport

COASTING_WATTS = 140  # Far from what a workout starts with, so reaching a target shows.


class Peripheral:
    """One advertised service. Advertises again after a disconnect."""

    def __init__(self, transport, name, address, service, characteristics):
        self.device = Device.with_hci(name, Address(address), transport.source, transport.sink)
        self.device.add_service(Service(service, characteristics))
        self.device.advertising_data = bytes(
            AdvertisingData(
                [
                    (AdvertisingData.FLAGS, bytes([0x06])),
                    (AdvertisingData.COMPLETE_LIST_OF_16_BIT_SERVICE_CLASS_UUIDS, struct.pack("<H", service_number(service))),
                    (AdvertisingData.COMPLETE_LOCAL_NAME, name.encode()),
                ]
            )
        )

    async def start(self):
        await self.device.power_on()
        await self.device.start_advertising(auto_restart=True)


def service_number(uuid):
    return struct.unpack("<H", uuid.to_bytes()[:2])[0]


def uuid(number):
    return UUID.from_16_bits(number)


class Trainer(Peripheral):
    def __init__(self, transport):
        self.target = None
        self.watts = COASTING_WATTS
        self.data = Characteristic(uuid(0x2AD2), Characteristic.Properties.NOTIFY, 0)
        self.control = Characteristic(
            uuid(0x2AD9),
            Characteristic.Properties.WRITE | Characteristic.Properties.INDICATE,
            Characteristic.WRITEABLE,
            CharacteristicValue(write=self.command),
        )
        # Power, resistance, grade and target power supported.
        feature = Characteristic(
            uuid(0x2ACC),
            Characteristic.Properties.READ,
            Characteristic.READABLE,
            struct.pack("<II", 1 << 14, 1 << 2 | 1 << 3 | 1 << 13),
        )
        super().__init__(
            transport, "Aero Test Trainer", "F0:F1:F2:F3:F4:F5", uuid(0x1826), [self.data, self.control, feature]
        )

    def command(self, _connection, frame):
        print(f"{time.time():.1f} command {list(frame)}", flush=True)
        if frame[0] == 5:
            self.target = struct.unpack("<h", frame[1:3])[0]
        elif frame[0] == 8:
            self.target = None
        # The answer is an indication of its own, after the write is confirmed.
        self.tasks = asyncio.create_task(self.device.indicate_subscribers(self.control, bytes([128, frame[0], 1])))

    async def ride(self):
        while True:
            self.watts += round(((self.target or COASTING_WATTS) - self.watts) * 0.6)
            data = struct.pack("<HHHh", 1 << 2 | 1 << 6, 3140, 88 * 2, self.watts)
            await self.device.notify_subscribers(self.data, data)
            await asyncio.sleep(1)


class Strap(Peripheral):
    def __init__(self, transport):
        self.pulse = Characteristic(uuid(0x2A37), Characteristic.Properties.NOTIFY, 0)
        super().__init__(transport, "Aero Test Strap", "F0:F1:F2:F3:F4:F6", uuid(0x180D), [self.pulse])

    async def ride(self):
        while True:
            await self.device.notify_subscribers(self.pulse, bytes([0, 147]))
            await asyncio.sleep(1)


async def main(address):
    # Wait for the emulator to start its radio.
    for attempt in range(60):
        try:
            transports = [await open_transport(address) for _ in (Trainer, Strap)]
            break
        except Exception as error:  # noqa: BLE001 - any failure means not ready yet
            if attempt == 59:
                raise
            print("waiting for the emulator:", error, flush=True)
            await asyncio.sleep(2)
    devices = [kind(transport) for kind, transport in zip((Trainer, Strap), transports, strict=True)]
    for device in devices:
        await device.start()
    print("advertising", flush=True)
    await asyncio.gather(*(device.ride() for device in devices))


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1] if len(sys.argv) > 1 else "android-netsim"))
