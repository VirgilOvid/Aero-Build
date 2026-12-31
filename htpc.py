"""Supervise one Plex HTPC process on a private pipe from the desktop shell.

Never send keys to the foreground window or take over an existing Plex process.
The helper accepts a small action vocabulary, not raw keystrokes, PIDs or URLs.
"""

import configparser
import ctypes
import json
import os
import queue
import subprocess
import sys
import threading
import time
from contextlib import suppress
from pathlib import Path

# Official Plex HTPC keyboard inputmap. D-pad navigation differs from Plex Web.
# (keysym, Windows VK)
KEYS = {
    "up": ("Up", 0x26),
    "down": ("Down", 0x28),
    "left": ("Left", 0x25),
    "right": ("Right", 0x27),
    "select": ("Return", 0x0D),
    "back": ("Escape", 0x1B),
    "playPause": ("space", 0x20),
    "pauseMedia": ("p", 0x50),
    "stopMedia": ("x", 0x58),
    "home": ("h", 0x48),
    "menuMedia": ("m", 0x4D),
    "subs": ("s", 0x53),
    "audio": ("a", 0x41),
    "info": ("i", 0x49),
    "volumeUp": ("equal", 0xBB),
    "volumeDown": ("minus", 0xBD),
    "previous": ("Page_Down", 0x22),
    "next": ("Page_Up", 0x21),
    "fullscreen": ("F11", 0x7A),
}


def seed_plex_ini(ini_dir, target_size):
    """Pre-seed Plex HTPC's plex.ini window dimensions to match target TV aspect/resolution.

    Prevents Plex HTPC from opening at the laptop's 16:10 viewport and pillarboxing on a 4K 16:9 TV.
    Preserves all existing user settings and authentication sections.
    """
    if not target_size:
        return
    width, height = target_size
    if not (320 <= width <= 16384 and 200 <= height <= 16384):
        return
    ini_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    ini_path = ini_dir / "plex.ini"
    cfg = configparser.RawConfigParser()
    cfg.optionxform = str  # preserve exact camelCase Qt keys
    if ini_path.is_file():
        with suppress(Exception):
            cfg.read(ini_path, encoding="utf8")
    if not cfg.has_section("layout"):
        cfg.add_section("layout")
    cfg.set("layout", "windowWidth", str(width))
    cfg.set("layout", "windowHeight", str(height))
    tmp = ini_path.with_suffix(".tmp")
    with tmp.open("w", encoding="utf8") as f:
        cfg.write(f, space_around_delimiters=False)
    tmp.replace(ini_path)


def player_environment(exe, profile, target_size=None):
    env = os.environ.copy()
    for k in (
        "AERO_SECRET",
        "AERO_PORT",
        "SESSION_MANAGER",
        "PYTHONHOME",
        "PYTHONPATH",
    ):
        env.pop(k, None)
    # Aero alone handles gamepad edges, including the multi-button focus shortcut.
    env.update(
        SDL_GAMECONTROLLER_IGNORE_DEVICES_EXCEPT="0x0000/0x0000",
        SDL_JOYSTICK_HIDAPI="0",
        SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS="0",
    )
    if sys.platform == "win32":
        # Do not make Qt load the frozen service's DLLs.
        if getattr(sys, "frozen", False):
            ctypes.windll.kernel32.SetDllDirectoryW(None)
        if target_size:
            local_app = os.environ.get("LOCALAPPDATA")
            if local_app:
                seed_plex_ini(Path(local_app) / "Plex HTPC", target_size)
        return env
    base = exe.parent.parent
    data = profile / "data"
    cache = profile / "cache"
    for directory in (data, cache, profile / "config"):
        directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    # Equivalent to Plex.sh, using a dedicated, local HTPC profile and the
    # exact executable PID. XWayland provides window-specific key delivery.
    if target_size:
        seed_plex_ini(data, target_size)
    env.update(
        LD_LIBRARY_PATH=f"{base}/lib:{base}",
        LC_ALL="C.UTF-8",
        QT_QPA_PLATFORM="xcb",
        DISABLE_WAYLAND="1",
        QT_AUTO_SCREEN_SCALE_FACTOR="0",
        QT_ENABLE_HIGHDPI_SCALING="0",
        QT_SCALE_FACTOR="1",
        QML_IMPORT_PATH=str(base / "qml"),
        QML2_IMPORT_PATH=str(base / "qml"),
        QT_PLUGIN_PATH=str(base / "plugins"),
        QT_QPA_PLATFORM_PLUGIN_PATH=str(base / "plugins/platforms"),
        QTWEBENGINEPROCESS_PATH=str(base / "bin/QtWebEngineProcess"),
        QTDIR=str(base),
        FONTCONFIG_PATH="/etc/fonts",
        XDG_CONFIG_HOME=str(profile / "config"),
        XDG_DATA_HOME=str(data),
        XDG_CACHE_HOME=str(cache),
        PLEX_USERDATA_DIR=str(data),
        PLEX_STORAGE_INI_DIR=str(data),
        PLEX_LOG_DIR=str(data / "Logs"),
        PLEX_CACHE_DIR=str(cache),
        PLEX_RESOURCE_PATH=str(base / "resources"),
        PLEX_MEDIA_SERVER_RESOURCES=str(base / "resources"),
    )
    return env


class XWindow:
    def __init__(self, pid):
        from Xlib import display

        self.pid = pid
        self.d = display.Display()
        self.root = self.d.screen().root
        self.atom = self.d.intern_atom
        self.window = None

    def owned(self, w):
        from Xlib import Xatom

        prop = w.get_full_property(self.atom("_NET_WM_PID"), Xatom.CARDINAL)
        return prop is not None and list(prop.value) == [self.pid]

    def find(self):
        from Xlib import X, Xatom, error

        ids = self.root.get_full_property(self.atom("_NET_CLIENT_LIST"), Xatom.WINDOW)
        windows = (
            [self.d.create_resource_object("window", i) for i in ids.value]
            if ids and len(ids.value)
            else self.root.query_tree().children
        )
        for w in windows:
            try:
                if not self.owned(w) or w.get_attributes().map_state != X.IsViewable:
                    continue
                size = w.get_geometry()
                if size.width < 320 or size.height < 200:
                    continue
                self.window = w
                return True
            except error.BadWindow:
                continue
        return False

    def _message(self, kind, data, to_root=False):
        from Xlib import X, protocol

        ev = protocol.event.ClientMessage(
            window=self.window, client_type=self.atom(kind), data=(32, data)
        )
        if to_root:
            self.root.send_event(
                ev, event_mask=X.SubstructureNotifyMask | X.SubstructureRedirectMask
            )
        else:
            self.window.send_event(ev)
        self.d.flush()

    def place(self, bounds, fullscreen):
        if not self.owned(self.window):
            return
        x, y, width, height = bounds
        self._message(
            "_NET_WM_STATE", [0, self.atom("_NET_WM_STATE_FULLSCREEN"), 0, 1, 0], True
        )
        self.d.sync()
        time.sleep(0.08)
        self.window.configure(x=x, y=y, width=width, height=height)
        self.d.sync()
        if fullscreen:
            time.sleep(0.08)
            self._message(
                "_NET_WM_STATE",
                [1, self.atom("_NET_WM_STATE_FULLSCREEN"), 0, 1, 0],
                True,
            )
            self.d.sync()

    def key(self, action):
        from Xlib import XK, X, protocol

        if not self.owned(self.window):
            return
        code = self.d.keysym_to_keycode(XK.string_to_keysym(KEYS[action][0]))
        if not code:
            raise ValueError("Key unavailable")
        for cls, mask in (
            (protocol.event.KeyPress, X.KeyPressMask),
            (protocol.event.KeyRelease, X.KeyReleaseMask),
        ):
            event = cls(
                time=X.CurrentTime,
                root=self.root,
                window=self.window,
                child=X.NONE,
                root_x=1,
                root_y=1,
                event_x=1,
                event_y=1,
                detail=code,
                state=X.ControlMask if action == "pauseMedia" else 0,
                same_screen=1,
            )
            self.window.send_event(event, event_mask=mask)
        self.d.sync()

    def close(self):
        if self.window and self.owned(self.window):
            self._message("WM_PROTOCOLS", [self.atom("WM_DELETE_WINDOW"), 0, 0, 0, 0])


class WindowsWindow:
    def __init__(self, pid):
        from ctypes import wintypes as w

        self.pid = pid
        self.window = None
        self.user = ctypes.windll.user32
        self.w = w
        self.enum = ctypes.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
        self.user.GetWindowThreadProcessId.argtypes = [w.HWND, ctypes.POINTER(w.DWORD)]
        self.user.PostMessageW.argtypes = [w.HWND, w.UINT, w.WPARAM, w.LPARAM]
        self.user.SetWindowPos.argtypes = [
            w.HWND,
            w.HWND,
            ctypes.c_int,
            ctypes.c_int,
            ctypes.c_int,
            ctypes.c_int,
            w.UINT,
        ]
        self.user.IsWindowVisible.argtypes = [w.HWND]
        self.user.GetWindowRect.argtypes = [w.HWND, ctypes.POINTER(w.RECT)]
        with suppress(AttributeError):
            self.user.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))

    def owned(self, w):
        pid = self.w.DWORD()
        self.user.GetWindowThreadProcessId(w, ctypes.byref(pid))
        return self.pid == pid.value

    def find(self):
        found = []

        def check(w, _):
            if self.owned(w) and self.user.IsWindowVisible(w):
                rect = self.w.RECT()
                self.user.GetWindowRect(w, ctypes.byref(rect))
                if rect.right - rect.left >= 320 and rect.bottom - rect.top >= 200:
                    found.append(
                        ((rect.right - rect.left) * (rect.bottom - rect.top), w)
                    )
            return True

        self.user.EnumWindows(self.enum(check), 0)
        if not found:
            return False
        self.window = max(found)[1]
        return True

    def place(self, bounds, fullscreen):
        if not self.owned(self.window):
            return
        # If Plex HTPC is already borderless/fullscreen on another display, exit
        # fullscreen first so Qt recalculates DPI and aspect ratio on the target TV.
        style = self.user.GetWindowLongW(self.w.HWND(self.window), -16)
        was_fullscreen = not bool(style & 0x00C00000)
        if was_fullscreen:
            self.key("fullscreen")
            time.sleep(0.15)
        # First SetWindowPos moves the window to the target monitor (triggering WM_DPICHANGED);
        # second SetWindowPos enforces the exact physical 4K bounds after Qt rescales.
        if not self.user.SetWindowPos(self.window, None, *bounds, 0x0014):
            raise OSError("Could not position Plex")
        time.sleep(0.12)
        if not self.user.SetWindowPos(self.window, None, *bounds, 0x0014):
            raise OSError("Could not position Plex")
        time.sleep(0.08)
        style = self.user.GetWindowLongW(self.w.HWND(self.window), -16)
        if fullscreen == bool(style & 0x00C00000):
            self.key("fullscreen")

    def key(self, action):
        if not self.owned(self.window):
            return
        if action == "pauseMedia":
            # APPCOMMAND_MEDIA_PAUSE, never a toggle.
            self.user.PostMessageW(self.window, 0x0319, self.window, 47 << 16)
            return
        vk = KEYS[action][1]
        flags = 1 | (self.user.MapVirtualKeyW(vk, 0) << 16)
        if 0x21 <= vk <= 0x28:
            flags |= 0x01000000
        self.user.PostMessageW(self.window, 0x100, vk, flags)
        self.user.PostMessageW(self.window, 0x101, vk, flags | 0xC0000000)

    def close(self):
        if self.window and self.owned(self.window):
            self.user.PostMessageW(self.window, 0x10, 0, 0)


def parse_target_size(spec):
    if not spec or "x" not in spec:
        return None
    try:
        w, h = spec.lower().split("x", 1)
        return (int(w), int(h))
    except ValueError:
        return None


def supervise(exe, profile, target_size=None):
    messages = queue.Queue()

    def read():
        try:
            with os.fdopen(os.dup(sys.stdin.fileno()), "r", encoding="utf8") as pipe:
                for line in pipe:
                    messages.put(json.loads(line))
        finally:
            messages.put({"action": "close"})

    threading.Thread(target=read, daemon=True).start()
    child = subprocess.Popen(
        [str(exe)],
        cwd=exe.parent,
        env=player_environment(exe, profile, target_size=parse_target_size(target_size) if isinstance(target_size, str) else target_size),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    window = None
    try:
        window = (WindowsWindow if sys.platform == "win32" else XWindow)(child.pid)
        deadline = time.monotonic() + 25
        ready = False
        while child.poll() is None:
            if not ready and window.find():
                print(json.dumps({"ready": True, "pid": child.pid}), flush=True)
                ready = True
            if not ready and time.monotonic() > deadline:
                raise TimeoutError()
            try:
                msg = messages.get(timeout=0.15)
            except queue.Empty:
                continue
            action = msg.get("action")
            if action == "close":
                return
            if not ready:
                continue
            if action in KEYS:
                window.key(action)
            elif action == "place":
                bounds = msg.get("bounds", [])
                if len(bounds) == 4 and all(
                    type(v) is int and -32768 <= v <= 32767 for v in bounds
                ):
                    window.place(bounds, bool(msg.get("fullscreen")))
    finally:
        if child.poll() is None:
            if window:
                with suppress(Exception):
                    window.close()
            try:
                child.wait(timeout=3)
            except subprocess.TimeoutExpired:
                child.terminate()
                try:
                    child.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()


if __name__ == "__main__":
    supervise(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3] if len(sys.argv) > 3 else None)
