// Sensors, trainer control and controller buttons in the Android app. The
// Devices screen and the ride's quick settings share these lists.
import React, { useState } from "react";
import { Bluetooth, ChevronDown, Gamepad2, Radio, RefreshCw } from "lucide-react";
import { Sheet } from "./AndroidShell";
import Calibration, { calibrates } from "./Calibration.jsx";
import { commands, modes, NOT_CONTROLLED, notControlled, notes, readiness, sourceChoices } from "./Devices";
import { Choice, Field, Group, Row, Stepper } from "./Menu.jsx";
import { availableMeter, meterRoles } from "./meters.mjs";
import { requiredMetric } from "./motion.mjs";
import { PairingHelp, useOrder, usePairing } from "./Pairing";
import { iphone } from "./platform.mjs";
import { speed } from "./services.mjs";
import { buttonNames, defaults, loadControls } from "./shared/controls";

const names = {
  trainer: "Trainer",
  power: "Power meter",
  powerB: "Power meter B",
  powerC: "Power meter C",
  belt: "Heart rate",
  combined: "Speed + cadence",
  cadence: "Cadence",
  speed: "Speed",
  playLeft: "Zwift left",
  playRight: "Zwift right",
  auto: "Automatic",
  rpm: "Cadence only",
  kph: "Speed only",
};
const response = { smooth: "Smooth", balanced: "Balanced", responsive: "Responsive" };
const readings = { watts: "Power", rpm: "Cadence", hr: "Heart rate", kph: "Speed" };
const units = { watts: "W", rpm: "rpm", hr: "bpm" };

/** One meter needs no letter. */
const roleName = (s, kind) =>
  kind === "power" && (s.wanted.powerB || s.wanted.powerC) ? "Power meter A" : names[kind];

const read = (metric, value, imperial) =>
  metric === "kph"
    ? speed(value, imperial) + (imperial ? " mph" : " km/h")
    : Math.round(value) + " " + units[metric];

function Sensor({ kind, id, hw, imperial }) {
  const { state: s, busy } = hw;
  const [open, setOpen] = useState(false);
  const [calibrating, setCalibrating] = useState(false);
  const live = s.devices[kind];
  // The first one stays in view. A trainer sends its speed before its power.
  const raw = s.raw[kind] || {};
  const values = Object.keys(readings)
    .filter((metric) => raw[metric] != null)
    .map((metric) => read(metric, raw[metric], imperial));
  const problem = s.connecting?.includes(kind)
    ? "Connecting…"
    : s.errors[kind] || (!live && "Waiting for signal");
  return (
    <>
      <button
        type="button"
        className="menu-row sensor"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="menu-text">
          <span className="menu-label">{live || s.names?.[kind] || id}</span>
          <span className={"menu-note" + (problem ? " menu-warn" : "")}>
            {roleName(s, kind)}
            {problem && " · " + problem}
          </span>
        </span>
        {live && <span className="menu-value">{values[0] || "Ready"}</span>}
      </button>
      {open && (
        <div className="menu-row sensor-more">
          <span className="menu-text menu-note">
            {[
              id.startsWith("ant:") ? "ANT+" : "Bluetooth",
              ...values.slice(1),
              ...(kind === "trainer"
                ? Object.keys(s.features).filter((k) => s.features[k] && modes[k]).map((k) => modes[k])
                : []),
            ].join(" · ")}
          </span>
          <span className="sensor-actions">
            {live && calibrates(kind) && (
              <button type="button" className="menu-action" disabled={!!busy} onClick={() => setCalibrating(true)}>
                {calibrates(kind)}
              </button>
            )}
            <button
              type="button"
              className="menu-action menu-danger"
              aria-label={"Forget " + roleName(s, kind)}
              disabled={!!busy}
              onClick={() => hw.connect(kind, "")}
            >
              Forget
            </button>
          </span>
        </div>
      )}
      {calibrating && <Calibration kind={kind} imperial={imperial} onClose={() => setCalibrating(false)} />}
    </>
  );
}

/** What a device can be used as. The likeliest comes first. */
function uses(row, wanted) {
  const free = availableMeter(wanted);
  const meters = meterRoles.filter((role) => role === free || wanted[role]);
  const list = (row.roles.length ? row.roles : ["trainer", "power", "belt", "combined", "cadence", "speed"])
    .flatMap((role) =>
      role === "play"
        ? ["playLeft", "playRight"]
        : role === "combined"
          ? ["combined", "cadence", "speed"]
          : role === "power"
            ? meters
            : [role],
    );
  const order = ["trainer", free, "belt", ...Object.keys(names)];
  return [...new Set(list)].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

function Found({ id, row, hw, onConnect }) {
  const { state: s, busy, pending } = hw;
  const [picked, setPicked] = useState("");
  const roles = uses(row, s.wanted);
  const role = picked || (row.roles.length ? roles[0] : "");
  const pick = roles.length > 1 || !role;
  return (
    <div className="menu-row">
      <label className="menu-text menu-pick">
        <span className="menu-label">{row.name}</span>
        <span className="menu-note">
          {role ? roleName(s, role) : "Choose a type"}
          {pick && <ChevronDown size={14} />}
        </span>
        {pick && (
          <select
            aria-label={"Use " + row.name + " as"}
            value={role}
            onChange={(e) => setPicked(e.target.value)}
          >
            {!role && <option value="">Choose a type</option>}
            {roles.map((r) => (
              <option key={r} value={r}>
                {roleName(s, r)}
              </option>
            ))}
          </select>
        )}
      </label>
      <button
        type="button"
        className="menu-action"
        aria-label={
          (s.wanted[role] ? "Replace " + roleName(s, role) + " with " : "Connect ") + row.name
        }
        disabled={!!busy || !role}
        onClick={() => {
          onConnect();
          hw.connect(role, id);
        }}
      >
        {pending === id ? "Connecting…" : s.wanted[role] ? "Replace" : "Connect"}
      </button>
    </div>
  );
}

function Sensors({ hw, imperial }) {
  const { state: s, busy, found } = hw;
  const [scanned, setScanned] = useState("");
  const [all, setAll] = useState(false);
  // A connected sensor leaves the list, but it was found.
  const [joined, setJoined] = useState(false);
  function discover(protocol) {
    setJoined(false);
    setAll(false);
    setScanned(protocol);
    if (protocol === "ble") hw.listen(true);
    else hw.scan(protocol);
  }
  const pairing = usePairing(() => discover("ble"));
  const wanted = Object.entries(s.wanted);
  const nearby = Object.entries(scanned ? found : {})
    .filter(([id]) => !Object.values(s.wanted).includes(id))
    .sort(([, a], [, b]) => (b.rssi ?? -120) - (a.rssi ?? -120));
  const known = nearby.filter(([, row]) => row.roles.length);
  const rows = useOrder(all ? nearby : known);
  const none = !known.length && !joined;
  const others = nearby.length - known.length;
  const play = nearby.filter(
    ([, row]) => row.zwiftKind || row.roles.some((role) => role.startsWith("play")),
  );
  const searchingAnt = busy === "Scanning ANT+";
  const problems = new Set([
    hw.error,
    s.alert,
    s.antError,
    ...Object.entries(s.errors)
      .filter(([kind]) => !s.wanted[kind])
      .map(([kind, text]) => (names[kind] || kind) + ": " + text),
  ]);
  return (
    <>
      {pairing.blocker && <PairingHelp pairing={pairing} busy={busy} />}
      <Group title="Sensors">
        {wanted.map(([kind, id]) => (
          <Sensor key={kind} kind={kind} id={id} hw={hw} imperial={imperial} />
        ))}
        {!pairing.blocker &&
          (s.scanning ? (
            <div className="menu-row">
              <RefreshCw size={22} className="menu-icon animate-spin" />
              <span className="menu-text" role="status">
                <span className="menu-label">Scanning…</span>
                {none && <span className="menu-note">Pedal, or put on the heart rate strap</span>}
              </span>
              <button type="button" className="menu-action" onClick={() => hw.listen(false)}>
                Stop
              </button>
            </div>
          ) : (
            <Row
              icon={Bluetooth}
              label="Scan Bluetooth"
              note={
                scanned === "ble" && !busy && none && !hw.error
                  ? "Nothing found. Close other cycling apps."
                  : undefined
              }
              disabled={!!busy}
              onClick={() => discover("ble")}
            />
          ))}
        {iphone ? null : s.ant ? (
          <Row
            icon={Radio}
            label={searchingAnt ? "Scanning ANT+…" : "Scan ANT+"}
            disabled={!!busy}
            onClick={() => discover("ant")}
          />
        ) : (
          <Row icon={Radio} label="ANT+" value="No USB stick" />
        )}
      </Group>
      {[...problems].filter(Boolean).map((text) => (
        <p key={text} role="alert" className="menu-alert">
          {text}
        </p>
      ))}
      {nearby.length > 0 && (
        <Group title="Nearby">
          {play.length > 1 && (
            <Row
              icon={Gamepad2}
              label="Connect Zwift controllers"
              disabled={!!busy}
              onClick={() => {
                setJoined(true);
                hw.autoLinkZwift();
              }}
            />
          )}
          {rows.map(([id, row]) => (
            <Found key={id} id={id} row={row} hw={hw} onConnect={() => setJoined(true)} />
          ))}
          {others > 0 && !all && (
            <Row label="Other devices" value={others} onClick={() => setAll(true)} />
          )}
        </Group>
      )}
    </>
  );
}

function TrainerControl({ hw }) {
  const { state: s, busy, route } = hw;
  const r = s.route;
  const speedSensor = s.wanted.speed || s.wanted.combined;
  return (
    <Group title="Trainer">
      <Choice
        label="Control"
        note={notes[r.mode]}
        value={r.mode}
        options={Object.entries(modes)}
        disabled={!!busy}
        onChange={(mode) => route({ mode, level: 0 })}
      />
      {notControlled(s) && (
        <Row
          label="Use ERG"
          note="Aero holds the target power"
          disabled={!!busy}
          onClick={() => route({ mode: "erg", level: 0 })}
        />
      )}
      {r.mode === "erg" && meterRoles.includes(r.watts) && (
        <Row
          label="Use PowerMatch"
          note="Holds the target, using the power meter"
          disabled={!!busy}
          onClick={() => route({ mode: "match" })}
        />
      )}
      {r.mode === "match" && (
        <Choice
          label="Response"
          value={r.sensitivity ?? "balanced"}
          options={Object.entries(response)}
          disabled={!!busy || !!s.owner}
          onChange={(sensitivity) => route({ sensitivity })}
        />
      )}
      {r.mode === "grade" && (
        <Stepper label="Grade" unit="%" value={r.level} min={-10} max={15} step={0.5} onChange={(level) => route({ level })} />
      )}
      {r.mode === "resistance" && (
        <Stepper label="Resistance" unit="%" value={r.level} min={0} max={100} step={5} onChange={(level) => route({ level })} />
      )}
      {speedSensor && (
        <Field
          label="Wheel size"
          unit="mm"
          value={r.wheel}
          min={500}
          max={3000}
          disabled={!!busy}
          onChange={(wheel) => route({ wheel })}
        />
      )}
    </Group>
  );
}

function Sources({ hw, imperial }) {
  const { state: s, busy, route } = hw;
  const r = s.route;
  return (
    <Group title="Readings">
      {Object.entries(sourceChoices).map(([metric, all]) => {
        const source = s.sources[metric];
        const options = all.filter(
          (o) =>
            (metric !== "watts" || r.mode !== "match" || o !== "trainer") &&
            (!["powerB", "powerC"].includes(o) || s.wanted[o] || r[metric] === o),
        );
        if (metric === "watts" && r.mode === "free") options.push("rpm", "kph");
        // "Heart rate: 147 bpm · Heart rate" says nothing new.
        const from = r[metric] === "auto" && source ? roleName(s, source) : "";
        const off = metric === "watts" && requiredMetric(r) !== "watts";
        return (
          <Choice
            key={metric}
            label={readings[metric]}
            note={
              off
                ? "The ride gets no power or TSS"
                : s[metric] == null
                  ? "No signal"
                  : read(metric, s[metric], imperial) +
                    (from && from !== readings[metric] ? " · " + from : "")
            }
            value={r[metric]}
            options={options.map((o) => [o, roleName(s, o)])}
            disabled={!!busy}
            onChange={(value) => route({ [metric]: value })}
          />
        );
      })}
    </Group>
  );
}

const { switch: _, ...actions } = commands;

/** What each controller button does during a ride. A press marks its row. */
export function ControllerButtons({ hw }) {
  const { workoutMap } = loadControls(hw.desktop.config);
  return (
    <Group
      title="Buttons"
      action={
        <button type="button" onClick={() => hw.configure({ workoutMap: defaults })}>
          Reset
        </button>
      }
    >
      {Object.entries(buttonNames).map(([key, name]) => (
        <Choice
          key={key}
          label={name}
          note={hw.lastKey === key ? "Pressed" : undefined}
          value={workoutMap[key]}
          options={Object.entries(actions)}
          onChange={(action) => hw.configure({ workoutMap: { ...workoutMap, [key]: action } })}
        />
      ))}
    </Group>
  );
}

const connected = (s) => Object.values(s.controllers).join(", ");

function Controller({ hw }) {
  const { state: s } = hw;
  const [open, setOpen] = useState(false);
  const name = connected(s);
  return (
    <>
      <Group title="Controller">
        <Row
          icon={Gamepad2}
          label={name || "None connected"}
          note={s.inputError || (name ? "Buttons" : "Scan for Zwift controllers. Pair others in Bluetooth settings.")}
          onClick={() => setOpen(true)}
        />
      </Group>
      {open && (
        <Sheet label="Controller" onClose={() => setOpen(false)}>
          <ControllerButtons hw={hw} />
        </Sheet>
      )}
    </>
  );
}

export default function MobileDevices({ hw, imperial, quick = false }) {
  const waiting = readiness(hw.state);
  return (
    <div className={"menus" + (quick ? "" : " menus-wide")}>
      <div className="menus-column">
        <p role="status" className={"menu-state" + (waiting || notControlled(hw.state) ? " menu-warn" : "")}>
          {waiting || (notControlled(hw.state) ? NOT_CONTROLLED : "Ready to ride")}
        </p>
        <Sensors hw={hw} imperial={imperial} />
      </div>
      <div className="menus-column">
        <TrainerControl hw={hw} />
        <Sources hw={hw} imperial={imperial} />
        {!quick && <Controller hw={hw} />}
      </div>
    </div>
  );
}
