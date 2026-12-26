"""Controller input independent of the browser's focus and gamepad policies."""

import asyncio
import ctypes as ct
import json
import struct
import sys
from collections import defaultdict

BUTTONS = (
    "a",
    "b",
    "x",
    "y",
    "back",
    None,
    "menu",
    None,
    None,
    "lb",
    "rb",
    "up",
    "down",
    "left",
    "right",
)
XINPUT = {
    1: "up",
    2: "down",
    4: "left",
    8: "right",
    16: "menu",
    32: "back",
    256: "lb",
    512: "rb",
    4096: "a",
    8192: "b",
    16384: "x",
    32768: "y",
}
STICK_DEADZONE = 16000  # ~49% deflection of signed 16-bit thumbstick axis


def stick_directions(lx, ly, y_up_positive=True):
    """Map left analog stick (signed int16) to D-pad directions."""
    dirs = set()
    if lx <= -STICK_DEADZONE:
        dirs.add("left")
    elif lx >= STICK_DEADZONE:
        dirs.add("right")
    if y_up_positive:
        if ly >= STICK_DEADZONE:
            dirs.add("up")
        elif ly <= -STICK_DEADZONE:
            dirs.add("down")
    else:
        if ly <= -STICK_DEADZONE:
            dirs.add("up")
        elif ly >= STICK_DEADZONE:
            dirs.add("down")
    return dirs


def report(data):
    print("AERO_EVENT " + json.dumps(data), flush=True)


def _load_xinput():
    for dll in ("xinput1_4", "xinput9_1_0", "xinput1_3"):
        try:
            lib = getattr(ct.windll, dll)
            fn = lib.XInputGetState
            fn.argtypes = [ct.c_uint32, ct.c_void_p]
            fn.restype = ct.c_uint32
            return fn
        except OSError:
            continue
    raise OSError("XInput DLL unavailable (xinput1_4 / xinput9_1_0)")


class Controllers:
    def __init__(self):
        self.states = defaultdict(set)
        self.names = {}
        self.error = ""

    def update(self, identifier, name, buttons):
        if self.states[identifier] == buttons and self.names.get(identifier) == name:
            return
        if name:
            self.names[identifier] = name
        else:
            self.names.pop(identifier, None)
        self.states[identifier] = buttons
        report(
            {"type": "pad", "id": identifier, "name": name, "buttons": sorted(buttons)}
        )

    async def poll(self):
        try:
            if sys.platform == "win32":
                get = _load_xinput()
                state = ct.create_string_buffer(16)
                while True:
                    for i in range(4):
                        live = get(i, ct.byref(state)) == 0
                        if live:
                            bits = int.from_bytes(state.raw[4:6], "little")
                            lx, ly = struct.unpack_from("<hh", state.raw, 8)
                            pressed = {
                                b for mask, b in XINPUT.items() if bits & mask
                            } | stick_directions(lx, ly, y_up_positive=True)
                        else:
                            pressed = set()
                        self.update(
                            f"xinput{i}",
                            f"Xbox {i + 1}" if live else None,
                            pressed,
                        )
                    await asyncio.sleep(0.02)
            else:
                mac = sys.platform == "darwin"
                s = ct.CDLL("libSDL3.dylib" if mac else "libSDL3.so.0")
                if mac:
                    # Apple's own gamepad framework expects an app with a window.
                    s.SDL_SetHint(b"SDL_JOYSTICK_MFI", b"0")
                s.SDL_SetHint(b"SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS", b"1")
                s.SDL_Init.restype = ct.c_bool
                if not s.SDL_Init(0x2000):
                    raise RuntimeError("Could not start SDL gamepad input")
                s.SDL_GetGamepads.restype = ct.POINTER(ct.c_uint32)
                s.SDL_OpenGamepad.restype = ct.c_void_p
                s.SDL_GetGamepadName.restype = ct.c_char_p
                s.SDL_GetGamepadButton.restype = ct.c_bool
                has_axis = hasattr(s, "SDL_GetGamepadAxis")
                if has_axis:
                    s.SDL_GetGamepadAxis.argtypes = [ct.c_void_p, ct.c_int]
                    s.SDL_GetGamepadAxis.restype = ct.c_int16
                handles = {}
                tick = 0
                try:
                    while True:
                        s.SDL_PumpEvents()
                        if not tick % 40:
                            count = ct.c_int()
                            devices = s.SDL_GetGamepads(ct.byref(count))
                            ids = {devices[i] for i in range(count.value)}
                            s.SDL_free(devices)
                            for i in set(handles) - ids:
                                s.SDL_CloseGamepad(handles.pop(i)[0])
                                self.update(f"sdl{i}", None, set())
                            for i in ids - set(handles):
                                h = ct.c_void_p(s.SDL_OpenGamepad(i))
                                if h:
                                    handles[i] = (
                                        h,
                                        (s.SDL_GetGamepadName(h) or b"Gamepad").decode(
                                            errors="replace"
                                        ),
                                    )
                        for i, (h, name) in handles.items():
                            pressed = {
                                b
                                for n, b in enumerate(BUTTONS)
                                if b and s.SDL_GetGamepadButton(h, n)
                            }
                            if has_axis:
                                # SDL3: Axis 0 = LEFTX (+right), Axis 1 = LEFTY (+down)
                                lx = s.SDL_GetGamepadAxis(h, 0)
                                ly = s.SDL_GetGamepadAxis(h, 1)
                                pressed |= stick_directions(lx, ly, y_up_positive=False)
                            self.update(f"sdl{i}", name, pressed)
                        tick += 1
                        await asyncio.sleep(0.02)
                finally:
                    s.SDL_Quit()
        except (OSError, AttributeError, RuntimeError) as e:
            self.error = str(e)


ZAP_SUFFIX = "-19ca-4651-86e5-fa29dcdd09d1"
ZAP = "00000001" + ZAP_SUFFIX
# Zwift Ride firmware (Jan 2025+) switched BLE Service UUID to 16-bit 0xFC82
ZWIFT_RIDE_SVC = "0000fc82-0000-1000-8000-00805f9b34fb"
ZWIFT_ASYNC_CHAR = "00000002" + ZAP_SUFFIX
ZWIFT_SYNC_RX_CHAR = "00000003" + ZAP_SUFFIX
ZWIFT_SYNC_TX_CHAR = "00000004" + ZAP_SUFFIX
ZWIFT_COMPANY_ID = 0x094A

# BLE Manufacturer Specific Data (0x094A) Device ID byte -> (display_label, role, zwift_kind)
ZWIFT_DEVICE_IDS = {
    0x02: ("Zwift Play (Right)", "playRight", "playRight"),
    0x03: ("Zwift Play (Left)", "playLeft", "playLeft"),
    0x07: ("Zwift Ride (Right)", "playRight", "rideRight"),
    0x08: ("Zwift Ride (Left • Primary)", "playLeft", "rideLeft"),
    0x09: ("Zwift Click", "playRight", "click"),
}

# Zwift Ride 0x23 RideKeyPadStatus active-low ButtonMap bitmask
RIDE_BUTTON_BITS = (
    (0x00001, "left"),   # LEFT_BTN
    (0x00002, "up"),     # UP_BTN
    (0x00004, "right"),  # RIGHT_BTN
    (0x00008, "down"),   # DOWN_BTN
    (0x00010, "a"),      # A_BTN
    (0x00020, "b"),      # B_BTN
    (0x00040, "y"),      # Y_BTN
    (0x00100, "x"),      # Z_BTN (maps to X for parity with Xbox / Play)
    (0x00200, "lb"),     # SHFT_UP_L_BTN
    (0x00400, "lb"),     # SHFT_DN_L_BTN
    (0x00800, "back"),   # POWERUP_L_BTN
    (0x01000, "back"),   # ONOFF_L_BTN
    (0x02000, "rb"),     # SHFT_UP_R_BTN
    (0x04000, "rb"),     # SHFT_DN_R_BTN
    (0x10000, "menu"),   # POWERUP_R_BTN
    (0x20000, "menu"),   # ONOFF_R_BTN
)


def _decode_proto_varints(data):
    """Parse top-level protobuf fields, returning dict of field_num -> varint value."""
    source = iter(data)

    def number():
        n = 0
        for shift in range(0, 70, 7):
            b = next(source)
            n |= (b & 127) << shift
            if b < 128:
                return n
        raise ValueError("Invalid varint")

    fields = {}
    for tag in source:
        wire = tag & 7
        field_num = tag >> 3
        if wire == 0:
            fields[field_num] = number()
        elif wire == 2:
            length = number()
            for _ in range(length):
                next(source)
        elif wire == 1:
            for _ in range(8):
                next(source)
        elif wire == 5:
            for _ in range(4):
                next(source)
        else:
            raise ValueError("Unsupported Zwift protobuf wire type")
    return fields


def play_buttons(data):
    """Zwift Play 0x07 notification. Fields 1-7 are active-low protobuf varints."""
    fields = _decode_proto_varints(data)
    right = fields.get(1) == 0
    keys = (
        ("y", "x", "a", "b", "menu", "rb")
        if right
        else ("up", "left", "right", "down", "back", "lb")
    )
    return {key for i, key in enumerate(keys, 2) if fields.get(i) == 0}


def ride_buttons(data):
    """Zwift Ride 0x23 RideKeyPadStatus notification.

    Field 1 is an active-low 32-bit ButtonMap covering BOTH left and right handlebars
    tunneled over the single Left controller BLE link (bit == 0 means pressed).
    """
    fields = _decode_proto_varints(data)
    if 1 not in fields:
        return set()
    bitmap = fields[1]
    return {action for mask, action in RIDE_BUTTON_BITS if (bitmap & mask) == 0}


def click_buttons(data):
    """Zwift Click 0x37 notification. Field 1 = Plus (rb), Field 2 = Minus (lb), active low."""
    fields = _decode_proto_varints(data)
    out = set()
    if fields.get(1) == 0:
        out.add("rb")
    if fields.get(2) == 0:
        out.add("lb")
    return out


def _find_zwift_chars(client):
    """Locate Zwift async-notify, sync-write, and sync-indicate characteristics across 0x0001 and 0xFC82."""
    async_ch = client.services.get_characteristic(ZWIFT_ASYNC_CHAR)
    rx_ch = client.services.get_characteristic(ZWIFT_SYNC_RX_CHAR)
    tx_ch = client.services.get_characteristic(ZWIFT_SYNC_TX_CHAR)
    if async_ch and rx_ch and tx_ch:
        return async_ch, rx_ch, tx_ch
    for svc_uuid in (ZWIFT_RIDE_SVC, ZAP):
        svc = client.services.get_service(svc_uuid)
        if not svc:
            continue
        for ch in svc.characteristics:
            props = set(ch.properties)
            if not rx_ch and ("write" in props or "write-without-response" in props):
                rx_ch = ch
            elif not tx_ch and "indicate" in props:
                tx_ch = ch
            elif not async_ch and "notify" in props:
                async_ch = ch
    return async_ch, rx_ch, tx_ch


async def connect_play(client, kind, controllers, zwift_kind=""):
    """Connect and decode Zwift Ride (0xFC82/0x0001, msg 0x23), Zwift Play (msg 0x07), and Zwift Click (msg 0x37)."""
    from cryptography.exceptions import InvalidTag
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.ciphers.aead import AESCCM
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF

    private = ec.generate_private_key(ec.SECP256R1())
    public = private.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )[1:]
    ready = asyncio.Event()
    cipher = iv = None
    unencrypted = False

    is_ride_or_fc82 = zwift_kind in ("rideLeft", "rideRight", "click") or bool(
        client.services.get_service(ZWIFT_RIDE_SVC)
    )
    display_name = (
        "Zwift Ride (Left + Right)"
        if zwift_kind == "rideLeft"
        else "Zwift Ride (Right)"
        if zwift_kind == "rideRight"
        else "Zwift Click"
        if zwift_kind == "click"
        else kind
    )

    def dispatch_plain(plain):
        if not plain:
            return
        msg_id = plain[0]
        if msg_id == 0x23:
            controllers.update(kind, display_name, ride_buttons(plain[1:]))
        elif msg_id == 0x07:
            controllers.update(kind, display_name, play_buttons(plain[1:]))
        elif msg_id == 0x37:
            controllers.update(kind, display_name, click_buttons(plain[1:]))

    def message(_, packet):
        nonlocal cipher, iv, unencrypted
        data = bytes(packet)
        try:
            if (
                data.startswith((b"RideOn\x01\x03", b"RideOn\x01\x01"))
                and len(data) >= 72
            ):
                peer = data[8:72]
                point = ec.EllipticCurvePublicKey.from_encoded_point(
                    ec.SECP256R1(), b"\x04" + peer
                )
                secret = private.exchange(ec.ECDH(), point)
                material = HKDF(hashes.SHA256(), 36, peer + public, b"").derive(secret)
                cipher = AESCCM(material[:32], tag_length=4)
                iv = material[32:]
                unencrypted = False
                ready.set()
            elif data.startswith(b"RideOn"):
                unencrypted = True
                cipher = iv = None
                ready.set()
            elif cipher and len(data) > 8:
                plain = cipher.decrypt(iv + data[:4], data[4:], None)
                dispatch_plain(plain)
            elif (unencrypted or not cipher) and len(data) > 1 and data[0] in (0x23, 0x07, 0x37):
                unencrypted = True
                ready.set()
                dispatch_plain(data)
        except (ValueError, InvalidTag, StopIteration, IndexError):
            controllers.error = (
                "Can’t read the Zwift controller. Update it in the Zwift app."
            )

    async_ch, rx_ch, tx_ch = _find_zwift_chars(client)
    if not rx_ch or not (async_ch or tx_ch):
        raise ValueError("This Zwift controller doesn’t work with Aero")
    if async_ch:
        await client.start_notify(async_ch, message)
    if tx_ch and tx_ch != async_ch:
        await client.start_notify(tx_ch, message)

    use_response = "write" in rx_ch.properties
    first_hs = b"RideOn" if is_ride_or_fc82 else (b"RideOn\x00\x09" + public)
    fallback_hs = (b"RideOn\x00\x09" + public) if is_ride_or_fc82 else b"RideOn"
    await client.write_gatt_char(rx_ch, first_hs, response=use_response)
    try:
        await asyncio.wait_for(ready.wait(), 2.5)
    except TimeoutError:
        await client.write_gatt_char(rx_ch, fallback_hs, response=use_response)
        await asyncio.wait_for(ready.wait(), 3.5)
    controllers.update(kind, display_name, set())
