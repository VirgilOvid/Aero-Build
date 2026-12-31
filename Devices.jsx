import { meterNames, meterRoles } from "./meters.mjs";
import { requiredMetric } from "./motion.mjs";
import { own } from "./own.mjs";
import { android } from "./platform.mjs";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./services.mjs";

export const modes = {
  erg: "ERG",
  match: "PowerMatch",
  free: "Free ride",
  grade: "Grade",
  resistance: "Resistance",
};
export const roleNames = {
  trainer: "Trainer",
  ...meterNames,
  belt: "Heart rate",
  combined: "Speed + cadence",
  cadence: "Cadence",
  speed: "Speed",
  playLeft: "Zwift Ride / Play • Left",
  playRight: "Zwift Ride / Play • Right",
  auto: "Automatic",
};
export const notes = {
  erg: "Trainer holds the target power",
  match: "Trainer holds the target, using the power meter",
  free: "Trainer not controlled",
  grade: "Like a steady hill",
  resistance: "Always the same resistance",
};
export const telemetry = {
  watts: "Power",
  rpm: "Cadence",
  hr: "Heart rate",
  kph: "Speed",
};
export const sourceChoices = {
  watts: ["trainer", ...meterRoles],
  rpm: ["auto", "trainer", ...meterRoles, "combined", "cadence"],
  hr: ["auto", "belt", "trainer"],
  kph: ["auto", "trainer", "speed", "combined", ...meterRoles],
};
const empty = {
  devices: {},
  raw: {},
  wanted: {},
  errors: {},
  sources: {},
  controllers: {},
  route: {
    mode: "erg",
    sensitivity: "balanced",
    watts: "trainer",
    rpm: "auto",
    hr: "auto",
    kph: "auto",
    wheel: 2105,
    level: 0,
  },
  features: {},
};
/** What the service answers while a sensor connects. */
const BUSY = "Pause before changing sources";
function saved(key, fallback) {
  try {
    return JSON.parse(own.getItem("aero:" + key)) || fallback;
  } catch {
    return fallback;
  }
}
function remember(key, data) {
  try {
    own.setItem("aero:" + key, JSON.stringify(data));
    window.aero?.savePreference(key,data).catch(()=>{});
  } catch {}
}
export function useHardware(notify, active) {
  const [state, setState] = useState(empty);
  const [busy, setBusy] = useState("");
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [found, setFound] = useState({});
  const scanExpiry = useRef(null);
  useEffect(() => () => clearTimeout(scanExpiry.current), []);
  const [desktop, setDesktop] = useState({
    displays: [],
    config: {},
    open: false,
  });
  const [lastKey, setLastKey] = useState("");
  const [message, setMessage] = useState("");
  const serial = useRef(0);
  /** The mode and the sources from the last time, until the service has them. */
  const unsent = useRef(undefined),
    sending = useRef(false);
  const update = useCallback((value) => {
    serial.current++;
    setState(value);
  }, []);
  const refresh = useCallback(async () => {
    const n = serial.current;
    try {
      const data = await api("status");
      if (n === serial.current) setState(data);
      return data;
    } catch (e) {
      if (n === serial.current)
        setState({
          ...empty,
          alert: "Can’t reach the sensors. Restart Aero.",
        });
      throw e;
    }
  }, []);
  const restore = useCallback(async () => {
    if (unsent.current === undefined) unsent.current = saved("route", null);
    if (!unsent.current || sending.current) return;
    sending.current = true;
    const sent = unsent.current;
    try {
      const data = await api("route", sent);
      if (unsent.current === sent) unsent.current = null;
      update(data);
      setError((old) => (old.includes(BUSY) ? "" : old));
    } catch (e) {
      // While a sensor connects, it's only too early. Without another try, the trainer
      // would stay in ERG mode, whatever the rider chose.
      if (!e.message.includes(BUSY)) unsent.current = null;
      setError(e.message);
    } finally {
      sending.current = false;
    }
  }, [update]);
  useEffect(() => {
    let stop = false,
      t;
    async function poll() {
      let live = active;
      void restore();
      try {
        const { scanning, connecting } = await refresh();
        live ||= scanning || connecting.length > 0;
      } catch {}
      if (!stop) t = setTimeout(poll, live ? 900 : 3000);
    }
    poll();
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [refresh, active, restore]);
  useEffect(() => {
    if (!window.aero) return;
    window.aero.displays().then(setDesktop);
    let timeout;
    const off = window.aero.listen((m) => {
      if (m.type === "desktop") setDesktop(m);
      if (m.type === "button") setLastKey(m.key);
      if (m.type === "focus")
        setDesktop((d) => ({ ...d, mediaFocus: m.mediaFocus }));
      if (["focus", "notice", "transport"].includes(m.type)) {
        const msg =
          m.error ||
          m.text ||
          {
            playPause: m.playing ? "Playing" : "Paused",
            up: "Volume " + Math.round(m.volume * 100) + "%",
            down: "Volume " + Math.round(m.volume * 100) + "%",
            left: "Back 15s",
            right: "Forward 15s",
            mute: m.volume ? "Sound on" : "Muted",
          }[m.action] ||
          "Plex • " + m.action;
        setMessage(msg);
        clearTimeout(timeout);
        timeout = setTimeout(() => setMessage(""), 2400);
      }
    });
    return () => {
      off();
      clearTimeout(timeout);
    };
  }, []);
  // Back at the app, or on the way into a ride: look for lost sensors again.
  useEffect(() => {
    const seek = () => {
      if (document.visibilityState === "visible") api("seek").then(update).catch(() => {});
    };
    if (active) seek();
    window.addEventListener("focus", seek);
    document.addEventListener("visibilitychange", seek);
    return () => {
      window.removeEventListener("focus", seek);
      document.removeEventListener("visibilitychange", seek);
    };
  }, [active, update]);
  const lock = useRef(false);
  async function work(label, fn) {
    if (lock.current) return;
    setError("");
    lock.current = true;
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      setError(e.message);
      refresh().catch(() => {});
    } finally {
      setBusy("");
      lock.current = false;
    }
  }
  // Devices arrive in the status while the scan goes on.
  async function listen(on) {
    setError("");
    try {
      update(await api("scan", { protocol: "ble", on }));
    } catch (e) {
      setError(e.message);
    }
  }
  function scan(protocol) {
    return work(
      "Scanning " + (protocol === "ble" ? "Bluetooth" : "ANT+"),
      async () => {
        clearTimeout(scanExpiry.current);
        setFound({});
        const rows = await api("scan", { protocol });
        setFound(rows);
        scanExpiry.current = setTimeout(() => setFound({}), 60000);
        if (!Object.keys(rows).length)
          setError(
            "Nothing found. Close other cycling apps.",
          );
      },
    );
  }
  function route(patch) {
    return work("Updating sources", async () => {
      const data = await api("route", { ...unsent.current, ...patch });
      unsent.current = null;
      remember("route", data.route);
      update(data);
    });
  }
  function connect(kind, address) {
    return work(
      (address ? "Connecting " : "Disconnecting ") + roleNames[kind],
      async () => {
        setPending(address);
        const data = await api("connect", { kind, address }).finally(() => setPending(""));
        update(data);
        if (address) setFound((rows) => {
          const next = { ...rows };
          delete next[address];
          return next;
        });
      },
    );
  }
  async function configure(patch) {
    try {
      await window.aero.configure({ ...desktop.config, ...patch });
    } catch (e) {
      notify(e.message);
    }
  }
  function autoLinkZwift() {
    return work("Linking Zwift controllers", async () => {
      const data = await api("connect-zwift", {});
      update(data);
      if (data.linked?.length)
        notify("Controllers • " + data.linked.join(" + "));
    });
  }
  return {
    state,
    busy,
    pending,
    error,
    scan,
    listen,
    route,
    connect,
    autoLinkZwift,
    found: { ...found, ...state.found },
    desktop,
    lastKey,
    configure,
    notify,
    message,
    refresh,
    update,
  };
}

export function signalLabel(s, selected, metric) {
  if (!selected) return "No signal";
  if (s.connecting?.includes(selected)) return "Connecting…";
  if (s.devices[selected])
    return metric === "watts"
      ? "Pedal to see power"
      : "No data yet";
  if (s.manualRetry?.includes(selected)) return "Connection failed · Retry";
  if (s.wanted?.[selected]) return "Not found";
  if (s.errors?.[selected]) return "Connection failed";
  return roleNames[selected] + " not connected";
}

/** Aero could control this trainer, and Free ride doesn't. A rider may have chosen it once
 * without a trainer, and it stays. */
export const notControlled = (s) => s.route.mode === "free" && !!s.devices.trainer && s.features?.erg !== false;
export const NOT_CONTROLLED = "Free ride: the trainer isn’t controlled";

export function readiness(s) {
  const { mode } = s.route;
  if (
    s.connecting?.some(
      (k) => k === s.route.watts || (mode !== "free" && k === "trainer"),
    )
  )
    return "Connecting sensors…";
  if (android && mode !== "free" && !s.devices.trainer && s.wanted.trainer)
    return "Waiting for " + s.names.trainer;
  if (mode !== "free" && !s.devices.trainer && s.errors?.trainer)
    return s.wanted?.trainer
      ? "Trainer not found. Press Retry in Sensors."
      : "Trainer didn’t connect. Scan again.";
  if (mode !== "free" && !s.devices.trainer && s.wanted?.trainer)
    return "Waiting for " + (s.names?.trainer || "the trainer");
  const sensor = [...meterRoles, "cadence", "speed", "combined"].some((role) => s.devices[role]);
  if (mode !== "free" && !s.devices.trainer)
    return sensor ? "Connect a trainer or choose Free ride" : "Connect a trainer, or a sensor for Free ride";
  if (mode !== "free" && !s.raw.trainer)
    return "Pedal to wake the trainer";
  if (mode !== "free" && s.features[mode === "match" ? "erg" : mode] === false)
    return "This trainer can’t do " + modes[mode];
  if (mode === "free" && !s.devices.trainer && !sensor && !s.wanted?.[s.route.watts])
    return "Connect a sensor for power, cadence or speed";
  const metric = requiredMetric(s.route);
  if (metric === "watts" && s.watts == null && !s.devices[s.route.watts] && !s.wanted?.[s.route.watts])
    return "Choose another source for power";
  if (metric !== "watts")
    return s[metric] == null
      ? "Waiting for " + telemetry[metric].toLowerCase()
      : "";
  if (s.watts == null)
    return "Waiting for power from " + roleNames[s.route.watts].toLowerCase();
  if (mode === "match" && s.raw.trainer?.watts == null)
    return "Waiting for trainer power";
  return "";
}
export const commands = {
  playPause: "Play / pause",
  back: "Back",
  left: "Add 1 min",
  again: "Add 1 interval",
  right: "Skip interval",
  up: "Intensity +5%",
  down: "Intensity −5%",
  less: "Intensity −1%",
  more: "Intensity +1%",
  reset: "Intensity 100%",
  previous: "Previous interval",
  ...(!android && { mini: "Mini window" }),
  settings: "Quick settings",
  pause: "Pause workout",
  switch: "Switch focus",
  "": "Do nothing",
};
export const mediaCommands = {
  playPause: "Play / pause",
  back: "Back",
  left: "Back 15 s",
  right: "Forward 15 s",
  up: "Volume +",
  down: "Volume −",
  mute: "Mute",
  subs: "Subtitles",
  previous: "Previous",
  next: "Next",
  settings: "Quick settings",
  pause: "Pause workout",
  switch: "Switch focus",
  "": "Do nothing",
};
export const htpcCommands = {
  playPause: "Play / pause",
  select: "Select",
  back: "Back",
  menuMedia: "Menu",
  home: "Home",
  up: "Navigate up",
  down: "Navigate down",
  left: "Navigate left",
  right: "Navigate right",
  previous: "Page / seek back",
  next: "Page / seek forward",
  volumeUp: "Volume +",
  volumeDown: "Volume −",
  subs: "Subtitles",
  audio: "Cycle audio",
  info: "Info",
  stopMedia: "Stop playback",
  pause: "Pause workout",
  settings: "Quick settings",
  switch: "Switch focus",
  "": "Do nothing",
};
export const contextInfo = {
  workout: ["Workout", commands],
  htpc: ["Plex HTPC", htpcCommands],
  media: ["Plex Web", mediaCommands],
};
