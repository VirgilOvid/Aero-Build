// The desktop's sensors and trainer. Quick settings shows the same during a ride.
import React, { useState } from "react";
import { ChevronDown, Gamepad2, MoreHorizontal, Plus, RefreshCw } from "lucide-react";
import Calibration, { calibrates } from "./Calibration.jsx";
import { Head, Item, Popover } from "./Desk.jsx";
import { modes, NOT_CONTROLLED, notControlled, notes, readiness, roleNames, signalLabel, sourceChoices, telemetry } from "./Devices.jsx";
import { Choice, Field } from "./Menu.jsx";
import { availableMeter, meterRoles } from "./meters.mjs";
import { requiredMetric } from "./motion.mjs";
import { speed } from "./services.mjs";

const units = (imperial) => ({ watts: "W", rpm: "rpm", hr: "bpm", kph: imperial ? "mph" : "km/h" });
const amount = (key, value, imperial) =>
  value == null ? "–" : key === "kph" ? speed(value, imperial) : Math.round(value);
const reading = (key, value, imperial) => amount(key, value, imperial) + " " + units(imperial)[key];
const link = (id) => (id.startsWith("ant:") ? "ANT+" : "Bluetooth");

/** What Aero reads now, and from where. The sources show when the rider asks for them. */
function Readings({ hw, imperial }) {
  const { state: s, busy, route } = hw;
  const [choosing, setChoosing] = useState(false);
  const r = s.route;
  return (
    <section>
      <div className="live">
        {Object.entries(telemetry).map(([key, name]) => {
          const source = s.sources[key];
          const pinned = r[key] !== "auto";
          const noPower = key === "watts" && requiredMetric(r) !== "watts";
          const from = noPower
            ? "Not needed"
            : source
              ? s.devices[source] || roleNames[source]
              : signalLabel(s, pinned ? r[key] : null, key);
          return (
            <div key={key}>
              <small>{name}</small>
              <b>
                {amount(key, s[key], imperial)} <span>{units(imperial)[key]}</span>
              </b>
              <small title={from} className={pinned && !source && !noPower ? "warn" : ""}>
                {from}
              </small>
              {choosing && (
                <select
                  className="field"
                  aria-label={name + " source"}
                  value={r[key]}
                  disabled={!!busy}
                  onChange={(e) => route({ [key]: e.target.value })}
                >
                  {sourceChoices[key]
                    .filter(
                      (role) =>
                        !(key === "watts" && r.mode === "match" && role === "trainer") &&
                        (!["powerB", "powerC"].includes(role) || s.wanted[role] || r[key] === role),
                    )
                    .map((role) => (
                      <option key={role} value={role} data-device={s.devices[role] || undefined}>
                        {roleNames[role]}
                      </option>
                    ))}
                  {key === "watts" && r.mode === "free" && (
                    <>
                      <option value="rpm">Cadence only</option>
                      <option value="kph">Speed only</option>
                    </>
                  )}
                </select>
              )}
            </div>
          );
        })}
      </div>
      <button type="button" className="text-btn" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
        {choosing ? "Hide sources" : "Choose sources"} <ChevronDown size={15} />
      </button>
    </section>
  );
}

const PLAY = ["playLeft", "playRight"];
const rolesOf = (row) => [
  ...new Set(
    row.roles.flatMap((role) =>
      role === "play" ? PLAY : role === "combined" ? ["combined", "cadence", "speed"] : role === "power" ? meterRoles : [role],
    ),
  ),
];

function Nearby({ id, row, hw }) {
  const { wanted } = hw.state;
  const [picked, setPicked] = useState("");
  const roles = rolesOf(row);
  const role =
    picked ||
    ["trainer", availableMeter(wanted) || "power", "belt", "combined", "cadence", "speed", "playLeft"].find((r) =>
      roles.includes(r),
    ) ||
    "";
  const isAnt = id.startsWith("ant:");
  return (
    <li>
      <span className="grow">
        {row.name}
        <small>
          {[roleNames[role] || "Unknown", link(id), row.rssi != null && row.rssi + " dBm", !isAnt && id.slice(-5)]
            .filter(Boolean)
            .join(" · ")}
        </small>
      </span>
      {(!isAnt || roles.includes("power")) && roles.length !== 1 && (
        <select className="field" aria-label={"Role for " + row.name} value={role} onChange={(e) => setPicked(e.target.value)}>
          {!roles.length && <option value="">Use as…</option>}
          {(roles.length ? roles : Object.keys(roleNames).filter((r) => r !== "auto")).map((r) => (
            <option key={r} value={r}>
              {roleNames[r] + (wanted[r] ? " · replace" : "")}
            </option>
          ))}
        </select>
      )}
      <button
        type="button"
        className="btn"
        aria-label={(wanted[role] ? "Replace " + roleNames[role] + " with " : "Connect ") + row.name}
        disabled={!!hw.busy || !role}
        onClick={() => hw.connect(role, id)}
      >
        {wanted[role] ? "Replace" : "Connect"}
      </button>
    </li>
  );
}

function state(s, kind) {
  if (s.devices[kind]) return ["Connected", "on"];
  if (s.connecting?.includes(kind)) return ["Connecting…", ""];
  if (s.manualRetry?.includes(kind)) return ["Retry needed", "warn"];
  if (s.waiting?.[kind] != null) return ["Looking…", ""];
  return ["Offline", "warn"];
}

/** The sensors that are in use, and those nearby while Aero looks for them. */
function Sensors({ hw, imperial, finding, stop }) {
  const { state: s, busy, found } = hw;
  const [all, setAll] = useState(false);
  const [calibrating, setCalibrating] = useState("");
  const r = s.route;
  const wanted = Object.entries(s.wanted);
  const nearby = Object.entries(found)
    .filter(([id]) => !Object.values(s.wanted).includes(id))
    .sort(([, a], [, b]) => (b.rssi ?? -120) - (a.rssi ?? -120));
  const known = nearby.filter(([, row]) => row.roles.length);
  const rows = all ? nearby : known;
  const problems = [
    ...new Set([hw.error, s.alert, s.antError, ...Object.entries(s.errors).map(([k, v]) => roleNames[k] + ": " + v)]),
  ].filter(Boolean);
  const meters = meterRoles.filter((role) => s.wanted[role]);
  return (
    <>
      {(finding || s.scanning || nearby.length > 0) && (
        <section>
          <div className="line">
            <h2 className="grow">Nearby</h2>
            {(s.scanning || busy) && (
              <small role="status" className="line">
                <RefreshCw size={14} className="animate-spin" /> {busy || "Looking for sensors"}…
              </small>
            )}
            {s.scanning && (
              <button type="button" className="btn" disabled={!!busy} onClick={stop}>
                Stop
              </button>
            )}
          </div>
          <ul className="list">
            {rows.map(([id, row]) => (
              <Nearby key={id} id={id} row={row} hw={hw} />
            ))}
          </ul>
          {!rows.length && (
            <p className="sub">
              {s.scanning || busy
                ? "Pedal, or put on the heart rate strap"
                : "Nothing found. Close other cycling apps."}
            </p>
          )}
          <div className="line">
            {nearby.some(([, row]) => row.zwiftKind || row.roles.some((role) => role.startsWith("play"))) && (
              <button type="button" className="text-btn" disabled={!!busy} onClick={hw.autoLinkZwift}>
                <Gamepad2 size={16} /> Connect both Zwift controllers
              </button>
            )}
            {nearby.length > known.length && (
              <button type="button" className="text-btn" onClick={() => setAll(!all)}>
                {all ? "Show only cycling sensors" : `Show all devices (${nearby.length})`}
              </button>
            )}
          </div>
        </section>
      )}
      {problems.map((text) => (
        <p key={text} role="alert" className="warn">
          {text}
        </p>
      ))}
      <section>
        <h2>Sensors</h2>
        {!wanted.length && <p className="sub">No trainer yet</p>}
        <ul className="list">
          {wanted.map(([kind, id]) => {
            const [text, tone] = state(s, kind);
            const live = Object.entries(s.raw[kind] || {})
              .filter(([k, v]) => telemetry[k] && v != null)
              .map(([k, v]) => reading(k, v, imperial))
              .join(" · ");
            const use =
              meterRoles.includes(kind) && meters.length > 1 ? (kind === r.watts ? "in use" : "to compare") : "";
            return (
              <li key={kind}>
                <span className="grow">
                  {s.devices[kind] || s.names?.[kind] || id}
                  <small>{[roleNames[kind], use, link(id), live].filter(Boolean).join(" · ")}</small>
                </span>
                <small className={"state " + tone}>{text}</small>
                {!s.devices[kind] && !id.startsWith("ant:") && (
                  <button type="button" className="btn" disabled={!!busy} onClick={() => hw.connect(kind, id)}>
                    Retry
                  </button>
                )}
                <Popover name={"Options for " + roleNames[kind]} label="" icon={<MoreHorizontal size={18} />} disabled={!!busy}>
                  {(close) => (
                    <>
                      {calibrates(kind) && (
                        <Item
                          label={calibrates(kind)}
                          note={s.devices[kind] ? "Takes a minute" : "Connect it first"}
                          disabled={!s.devices[kind]}
                          onClick={() => {
                            close();
                            setCalibrating(kind);
                          }}
                        />
                      )}
                      <Item
                        label="Disconnect"
                        note="Removes it from Aero"
                        onClick={() => {
                          close();
                          hw.connect(kind, "");
                        }}
                      />
                    </>
                  )}
                </Popover>
              </li>
            );
          })}
        </ul>
      </section>
      {calibrating && <Calibration kind={calibrating} imperial={imperial} onClose={() => setCalibrating("")} />}
    </>
  );
}

function TrainerControl({ hw }) {
  const { state: s, busy, route } = hw;
  const r = s.route;
  const issue = readiness(s);
  return (
    <section>
      <div className="line">
        <h2 className="grow">Trainer control</h2>
        <small className={issue || notControlled(s) ? "warn" : "ok"}>{issue || (notControlled(s) ? NOT_CONTROLLED : "Ready to ride")}</small>
      </div>
      <div className="menu-rows">
        <Choice
          label="Mode"
          note={notes[r.mode]}
          value={r.mode}
          options={Object.entries(modes)}
          disabled={!!busy}
          onChange={(mode) => route({ mode, level: 0 })}
        />
        {notControlled(s) && (
          <div className="menu-row">
            <span className="menu-text">
              <span className="menu-label">Let Aero hold the target power</span>
            </span>
            <button type="button" className="btn" disabled={!!busy} onClick={() => route({ mode: "erg", level: 0 })}>
              Use ERG
            </button>
          </div>
        )}
        {r.mode === "erg" && meterRoles.includes(r.watts) && (
          <div className="menu-row">
            <span className="menu-text">
              <span className="menu-label">Follow the power meter</span>
            </span>
            <button type="button" className="btn" disabled={!!busy} onClick={() => route({ mode: "match" })}>
              Use PowerMatch
            </button>
          </div>
        )}
        {r.mode === "match" && (
          <Choice
            label="PowerMatch response"
            note={
              { smooth: "Small changes", responsive: "Faster, easier to feel" }[r.sensitivity] ||
              "Good for most rides"
            }
            value={r.sensitivity ?? "balanced"}
            options={[
              ["smooth", "Smooth"],
              ["balanced", "Balanced"],
              ["responsive", "Responsive"],
            ]}
            disabled={!!busy || !!s.owner}
            onChange={(sensitivity) => route({ sensitivity })}
          />
        )}
        {["grade", "resistance"].includes(r.mode) && (
          <Field
            key={r.mode}
            label={modes[r.mode]}
            unit="%"
            min={r.mode === "grade" ? -10 : 0}
            max={r.mode === "grade" ? 15 : 100}
            step={0.5}
            value={r.level}
            onChange={(level) => route({ level })}
          />
        )}
        {(s.wanted.speed || s.wanted.combined) && (
          <Field
            label="Wheel circumference"
            note="For speed sensors"
            unit="mm"
            min={500}
            max={3000}
            value={r.wheel}
            onChange={(wheel) => route({ wheel })}
          />
        )}
      </div>
    </section>
  );
}

/** Finds Bluetooth and ANT+ sensors with one button. */
function useFinder(hw) {
  const [finding, setFinding] = useState(false);
  return {
    finding,
    stop: () => hw.listen(false),
    async find() {
      setFinding(true);
      await hw.listen(true);
      if (hw.state.ant) await hw.scan("ant");
    },
  };
}
const AddSensor = ({ hw, find, main }) => (
  <button type="button" className={"btn" + (main ? " go" : "")} disabled={!!hw.busy || hw.state.scanning} onClick={find}>
    <Plus size={17} /> Add a sensor
  </button>
);

export function SensorPanel({ hw, imperial }) {
  const { find, ...finder } = useFinder(hw);
  return (
    <div className="stack">
      <Readings hw={hw} imperial={imperial} />
      <Sensors hw={hw} imperial={imperial} {...finder} />
      <div>
        <AddSensor hw={hw} find={find} />
      </div>
      <TrainerControl hw={hw} />
    </div>
  );
}

export default function DeskDevices({ hw, imperial }) {
  const { find, ...finder } = useFinder(hw);
  return (
    <>
      <Head title="Devices">
        <AddSensor hw={hw} find={find} main />
      </Head>
      <Readings hw={hw} imperial={imperial} />
      <Sensors hw={hw} imperial={imperial} {...finder} />
      <TrainerControl hw={hw} />
      <small className="sub">{hw.state.ant ? "ANT+ receiver connected" : "No ANT+ receiver"}</small>
    </>
  );
}
