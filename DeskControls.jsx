// The desktop's screens, Plex, shortcuts and troubleshooting: in the settings, and
// in Quick settings during a ride.
import React, { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { Tabs } from "./Desk.jsx";
import { contextInfo, htpcCommands, mediaCommands } from "./Devices.jsx";
import { Choice, Row, Status, Switch } from "./Menu.jsx";
import { video } from "./services.mjs";
import { accelerator, bindKey, buttonNames, controlDefaults, controlLabel, keyLabel, loadControls } from "./shared/controls";

export function MediaPanel({ hw }) {
  const { desktop: d, configure } = hw;
  const c = d.config;
  const on = c.plexEnabled !== false;
  const tv = d.playerKind === "htpc";
  const actual = d.assignment || {};
  const screens = Object.fromEntries(d.displays.map((m, i) => [m.key, `${i + 1} · ${m.label} ${m.width}×${m.height}`]));
  const options = (role) => [
    ["", "Automatic" + (screens[actual[role]] ? " · " + screens[actual[role]] : "")],
    ...Object.entries(screens),
    ...(c[role] && !screens[c[role]] ? [[c[role], (c[role + "Label"] || "Saved screen") + " · not connected"]] : []),
  ];
  function choose(role, key) {
    const other = role === "media" ? "workout" : "media";
    configure({
      [role]: key,
      ...(key && key === c[other] ? { [other]: actual[role] === key ? "" : actual[role] } : {}),
    });
  }
  const remote = tv
    ? ["select", "back", "up", "down", "left", "right", "playPause", "volumeDown", "volumeUp"]
    : ["playPause", "left", "right", "mute"];
  return (
    <div className="stack">
      <div className="menu-rows">
        <Switch
          label="Use a second screen for Plex"
          checked={on}
          onChange={(plexEnabled) => configure({ plexEnabled })}
        />
        {(on || d.open) && (
          <div className="menu-row">
            <span className="menu-text">
              <span className="menu-label">Plex</span>
              <span className="menu-note">{d.mediaStatus || "Closed"}</span>
            </span>
            {d.open && !hw.quick && (
              <button type="button" className="btn" title={"Switch controls: " + c.combo} onClick={() => window.aero.toggle()}>
                {controlLabel(d.mediaFocus)}
              </button>
            )}
            <button type="button" className="btn" onClick={() => (d.open ? window.aero.closeMedia() : video(hw.notify))}>
              {d.open ? "Close Plex" : "Open Plex"}
            </button>
          </div>
        )}
        <Choice
          label="Workout screen"
          value={c.workout || ""}
          options={options("workout")}
          onChange={(key) => choose("workout", key)}
        />
        {on && (
          <>
            <Choice label="Plex screen" value={c.media || ""} options={options("media")} onChange={(key) => choose("media", key)} />
            {d.htpcSupported !== false && (
              <Choice
                label="Player"
                note={
                  d.open
                    ? "Close Plex to change it"
                    : !d.htpcAvailable && c.player === "htpc"
                      ? "Install Plex HTPC first"
                      : ""
                }
                value={c.player || "auto"}
                disabled={d.open}
                options={[
                  ["auto", "Automatic · " + (d.htpcAvailable ? "Plex HTPC" : "Plex Web")],
                  ["htpc", "Plex HTPC"],
                  ["web", "Plex Web"],
                ]}
                onChange={(player) => configure({ player })}
              />
            )}
          </>
        )}
        {d.displays.length > 1 && (
          <Switch
            label="Fullscreen on two screens"
            checked={c.fullscreen}
            onChange={(fullscreen) => configure({ fullscreen })}
          />
        )}
        {on && (
          <Switch
            label="Pause Plex with the ride"
            checked={c.syncPause}
            onChange={(syncPause) => configure({ syncPause })}
          />
        )}
      </div>
      <div className="line wrap">
        {on && d.displays.length > 1 && (
          <button
            type="button"
            className="btn"
            onClick={() => configure({ workout: actual.media, media: actual.workout })}
          >
            Swap screens
          </button>
        )}
        <button type="button" className="btn" onClick={() => window.aero.identify()}>
          Show screen numbers
        </button>
        <button type="button" className="btn" onClick={() => window.aero.screen("workout")}>
          Workout fullscreen
        </button>
        {d.open && (
          <button type="button" className="btn" onClick={() => window.aero.screen("media")}>
            Plex fullscreen
          </button>
        )}
      </div>
      {on && d.displays.length === 1 && <p className="sub">One screen found. For Plex on a TV, extend the desktop.</p>}
      {d.open && (
        <div className="line wrap" role="group" aria-label="Plex remote">
          {remote.map((key) => (
            <button type="button" className="btn" key={key} onClick={() => window.aero.media(key)}>
              {(tv ? htpcCommands : mediaCommands)[key]}
            </button>
          ))}
        </div>
      )}
      <Status text={hw.message} />
    </div>
  );
}

function Shortcut({ title, code, choose, clearable = true }) {
  const [active, record] = useState(false);
  const [error, warn] = useState("");
  useEffect(() => {
    if (!active) return;
    window.aero?.recordShortcut(true);
    const cancel = () => record(false);
    function capture(e) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return cancel();
      if (["Shift", "Control", "Alt", "Meta"].includes(e.key) || e.repeat) return;
      try {
        if (e.metaKey) throw Error("Choose a shortcut without the system key.");
        choose(accelerator(e.code, e.ctrlKey, e.altKey, e.shiftKey));
        warn("");
      } catch (err) {
        warn(err.message);
      }
      cancel();
    }
    const timer = setTimeout(cancel, 12000);
    window.addEventListener("keydown", capture, true);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("keydown", capture, true);
      window.removeEventListener("blur", cancel);
      clearTimeout(timer);
      window.aero?.recordShortcut(false);
    };
  }, [active, choose]);
  return (
    <>
      <button
        type="button"
        className="key"
        aria-label={title}
        aria-pressed={active}
        onClick={() => {
          warn("");
          record(!active);
        }}
        onBlur={() => record(false)}
      >
        {active ? "Press keys…" : keyLabel(code)}
      </button>
      {clearable && (
        <button
          type="button"
          className="text-btn clear"
          aria-label={"Clear " + title}
          title="Remove the shortcut"
          disabled={!code}
          onClick={() => {
            warn("");
            choose("");
          }}
        >
          <X size={15} />
        </button>
      )}
      {error && (
        <small role="alert" className="warn">
          {error}
        </small>
      )}
    </>
  );
}

export function InputPanel({ hw }) {
  const {
    desktop: { config: c },
    configure,
    state: s,
  } = hw;
  const [context, setContext] = useState("workout");
  const [part, setPart] = useState("Keyboard");
  const [notice, info] = useState("");
  const names = Object.values(s.controllers);
  const cfg = useMemo(() => loadControls(c), [c]);
  const [label, actions] = contextInfo[context];
  const map = context + "Map",
    keys = context + "Keys",
    chord = cfg.padCombo.split("+");
  const byKey = part === "Keyboard";
  const plex = c.plexEnabled !== false;
  function changeKey(action, key) {
    const next = bindKey(cfg, context, action, key);
    const cleared = Object.keys(contextInfo).flatMap((ctx) =>
      Object.keys(cfg[ctx + "Keys"])
        .filter((name) => name !== action && cfg[ctx + "Keys"][name] && !next[ctx + "Keys"][name])
        .map((name) => contextInfo[ctx][0] + ": " + contextInfo[ctx][1][name]),
    );
    info(cleared.length ? `${keyLabel(key)} moved here. Now without a key: ${cleared.join(", ")}` : "");
    configure(next);
  }
  return (
    <div className="stack">
      <div className="line wrap">
        {plex && (
          <Tabs
            label="Used in"
            value={context}
            options={Object.entries(contextInfo).map(([id, [name]]) => [id, name])}
            onChange={(id) => {
              info("");
              setContext(id);
            }}
          />
        )}
        <Tabs
          label="Input"
          value={part}
          options={[
            ["Keyboard", "Keyboard"],
            ["Controller", "Controller"],
          ]}
          onChange={(id) => {
            info("");
            setPart(id);
          }}
        />
      </div>
      <p className="sub">
        {byKey
          ? "Select a key, then press the new one. Esc cancels."
          : (names.join(" · ") || "No controller found") +
            (hw.lastKey ? " · Last pressed: " + (buttonNames[hw.lastKey] || "Switch focus") : "")}
      </p>
      <Status text={s.inputError || notice} />
      <div className="binds">
        {Object.keys(cfg[byKey ? keys : map]).map((k) => (
          <div key={k}>
            <span className="grow">{byKey ? actions[k] : buttonNames[k]}</span>
            {byKey ? (
              <Shortcut title={`${label} ${actions[k]} shortcut`} code={cfg[keys][k]} choose={(key) => changeKey(k, key)} />
            ) : (
              <select
                className="field"
                aria-label={`${label} ${buttonNames[k]} action`}
                value={cfg[map][k]}
                onChange={(e) => configure({ [map]: { ...cfg[map], [k]: e.target.value } })}
              >
                {Object.entries(actions).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </div>
        ))}
        {plex && (
          <div>
            <span className="grow">
              Switch between ride and Plex
              {!byKey && <small>Press both together</small>}
            </span>
            {byKey ? (
              <Shortcut title="Keyboard focus switch" code={cfg.combo} choose={(key) => changeKey("switch", key)} clearable={false} />
            ) : (
              chord.map((k, i) => (
                <select
                  key={i}
                  className="field"
                  aria-label={i ? "+ Second button" : "First button"}
                  value={k}
                  onChange={(e) => configure({ padCombo: chord.map((old, n) => (n === i ? e.target.value : old)).join("+") })}
                >
                  {Object.entries(buttonNames)
                    .filter(([name]) => name !== chord[1 - i])
                    .map(([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                </select>
              ))
            )}
          </div>
        )}
      </div>
      <div>
        <button
          type="button"
          className="text-btn"
          onClick={() => {
            configure(controlDefaults);
            info("All controls are back to normal.");
          }}
        >
          Reset all controls
        </button>
      </div>
    </div>
  );
}

export function Diagnostics({ hw }) {
  const on = hw.desktop.config.diagnostics !== false;
  const [feedback, setFeedback] = useState("");
  return (
    <>
      <div className="menu-rows">
        <Switch
          label="Keep troubleshooting events"
          note="On this computer. No readings, keys or notes."
          checked={on}
          onChange={(diagnostics) => hw.configure({ diagnostics })}
        />
        <Row
          label="Save a troubleshooting file"
          note="Aero sends nothing"
          onClick={async () => {
            try {
              if (await window.aero.diagnostics("export")) setFeedback("File saved");
            } catch {
              setFeedback("Could not save the file");
            }
          }}
        />
        <Row
          label="Clear the events"
          onClick={async () => {
            if (!confirm("Clear saved diagnostic events?")) return;
            await window.aero.diagnostics("clear");
            setFeedback("Events cleared");
          }}
        />
      </div>
      <Status text={feedback} />
    </>
  );
}
