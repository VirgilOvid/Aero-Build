// The Android ride screen. One set of elements, placed by the .ride grids in
// styles.css, so turning the phone never restarts anything. WorkoutHUD.jsx
// keeps all ride state and the desktop layout.
import React from "react";
import { Bluetooth, Check, FastForward, Minus, Pause, PictureInPicture2, Play, Plus, Settings2 } from "lucide-react";
import { modes } from "./Devices";
import { formatTime, IntervalProfileChart, Key } from "./IntervalProfileChart";
import { title } from "./Desk.jsx";
import { meterNames } from "./meters.mjs";
import { requiredMetric } from "./motion.mjs";
import { RidePaused } from "./RidePaused.jsx";
import { haptic, iphone } from "./platform.mjs";
import { COLORS } from "./space/colors.js";
import { Earning } from "./space/Earning.jsx";
import { Flight } from "./space/Flight.jsx";
import { wattsOf } from "./training.mjs";
import { useHeld } from "./useHeld.js";

function Tile({ label, value, unit, color, children, ...rest }) {
  const Tag = rest.onClick ? "button" : "div";
  return (
    <Tag className="ride-tile" {...rest}>
      <span className="ride-label">{label}</span>
      <span className={"ride-value" + (String(value).length > 5 ? " ride-hours" : "")}>
        {value}
        {unit && (
          <small className="ride-unit" style={{ color }}>
            {unit}
          </small>
        )}
      </span>
      {children}
    </Tag>
  );
}

export default function MobileRide({
  workout,
  intervals,
  currentIdx,
  currentBlock,
  part,
  partLeft,
  elapsedSec,
  totalSec,
  remaining,
  ends,
  onToggleTotal,
  watts,
  targetWatts,
  intensityPct,
  ftp,
  zone,
  lock,
  hold,
  ride,
  hw,
  profile,
  message,
  waiting,
  ask,
  inRamp,
  canAdd,
  unpaired,
  act,
  bars,
}) {
  const { state } = hw;
  const { route } = state;
  const measured = requiredMetric(route) === "watts";
  const command =
    state.target != null && (route.mode === "match" || meterNames[route.watts])
      ? " • Trainer " + state.target + " W"
      : "";
  const press = (action) => () => {
    haptic();
    act(action);
  };
  // The first step can be felt, and not all that follow while it's held.
  const turn = (action) => (count) => (count ? act(action) : press(action)());
  const less = useHeld(turn("less"), intensityPct <= 50);
  const more = useHeld(turn("more"), intensityPct >= 150);
  const nextSoon = ride.isPlaying && partLeft <= 10;
  // The ride over other apps, where Android adds its own buttons (DevicePlugin.java).
  const mini = (
    <section className="ride-mini">
      {(ask || (!ride.isPlaying && message)) && <p>{ask || message}</p>}
      <RidePaused waiting={waiting} />
      <div hidden={!!waiting}>
        <span>Power</span>
        <span>Target</span>
        <span>{nextSoon && part.next ? wattsOf(part.next, ftp, intensityPct) : `Step ${part.at}/${part.of}`}</span>
        <b style={{ color: ride.isPlaying && watts != null ? lock.color : undefined }}>{watts ?? "–"}</b>
        <b className={targetWatts > 999 ? "long" : undefined}>{targetWatts}</b>
        <b className={partLeft >= 3600 ? "long" : undefined}>{formatTime(partLeft)}</b>
      </div>
      <footer>
        <span>{state.hr ?? "–"} bpm</span>
        <span>{state.rpm ?? "–"} rpm</span>
        <span>{formatTime(totalSec - elapsedSec)}</span>
      </footer>
      <i style={{ width: (100 * elapsedSec) / totalSec + "%" }} />
    </section>
  );
  return (
    <div className="ride tabular" data-bars={bars} onContextMenu={(e) => e.preventDefault()}>
      <header className="ride-head">
        <div className="min-w-0 flex-1">
          <h1>{title(workout)}</h1>
          <p>
            <b
              className={"zone-mark" + ([1, 3, 4].includes(zone.id) ? " zone-mark-light" : "")}
              style={{ "--zone": zone.color }}
            >
              {zone.short}
            </b> Step {part.at} of {part.of}
            {part.name ? " • " + part.name : ""}
          </p>
        </div>
        <Earning samples={ride.samples} />
        {!iphone && (
          <button className="icon-button" aria-label="Mini window" onClick={press("mini")}>
            <PictureInPicture2 size={22} />
          </button>
        )}
        <button className="icon-button" aria-label="Quick settings" onClick={ride.settings}>
          <Settings2 size={24} />
        </button>
      </header>

      <p className={"ride-status" + (ride.isPlaying ? " ride-status-live" : "")} role="status">
        <span>
          {ride.isPlaying
            ? modes[route.mode] + command + (route.mode === "match" ? " • " + (state.matchPhase || "settling") : "")
            : message}
        </span>
      </p>

      <RidePaused waiting={waiting} />

      <section className="ride-power">
        <span className="ride-label">
          Power{profile.smoothing > 1 ? " • " + profile.smoothing + " s" : ""} •{" "}
          {measured ? meterNames[route.watts] || "Trainer" : "Sensor only"}
        </span>
        <span
          className="ride-watts"
          style={{ color: watts == null ? COLORS.noWatts : lock.color, "--fit": watts >= 1000 ? 0.75 : 1 }}
        >
          {watts ?? "– –"}
          <small className="ride-unit">W</small>
        </span>
        <div className="ride-lock">
          <span className="ride-lock-zone" style={{ insetInline: 50 - lock.zone + "%" }} />
          <span
            className="ride-lock-dot"
            style={{ left: lock.pos + "%", backgroundColor: lock.color }}
          />
        </div>
        <span className="ride-target">
          <span className="ride-label">Target</span>
          <b>
            {targetWatts}
            <small className="ride-unit">W</small>
          </b>
          <span style={{ color: lock.color }}>
            {watts == null
              ? measured
                ? "No signal"
                : "Free ride"
              : (lock.diff >= 0 ? "+" : "−") + Math.abs(lock.diff) + " W"}
          </span>
        </span>
      </section>

      <section className="ride-time">
        <Tile label="Interval" value={formatTime(partLeft)} />
        <Tile
          label={
            <>
              {remaining ? "Left" : "Ridden"}
              {ends && <i>Ends {ends}</i>}
            </>
          }
          value={formatTime(remaining ? totalSec - elapsedSec : elapsedSec)}
          onClick={onToggleTotal}
        />
      </section>

      <section className="ride-body">
        <Tile label={<><Key line="hr" /> Heart rate</>} value={state.hr ?? "–"} unit="bpm" />
        <Tile
          label={
            <>
              <Key line="rpm" /> Cadence <span className="whitespace-nowrap">{currentBlock?.cadenceTarget}</span>
            </>
          }
          value={state.rpm ?? "–"}
          unit="rpm"
        />
        <Tile label="Calories" value={ride.kcal ?? "–"} unit="kcal" color="#a5b4fc" />
      </section>

      <section className="ride-chart">
        <p className={nextSoon ? "ride-next ride-next-soon" : "ride-next"}>
          {part.next
            ? `Next • ${formatTime(part.next.durationSec)} ${part.next.name} • ${wattsOf(part.next, ftp, intensityPct)}`
            : "Final interval"}
        </p>
        <Flight seconds={totalSec} elapsed={elapsedSec} moving={ride.isPlaying} />
        <div className="flex-1 min-h-0">
          <IntervalProfileChart
            intervals={intervals}
            ftp={ftp}
            intensityScale={intensityPct}
            mode="live"
            elapsedSec={elapsedSec}
            currentIdx={currentIdx}
            tracePoints={ride.tracePoints}
          />
        </div>
      </section>

      <section className="ride-controls">
        <div className="ride-intensity" role="group" aria-label="Intensity">
          <button aria-label="Less intensity" {...less}>
            <Minus size={22} />
          </button>
          <button aria-label="Reset intensity to 100 percent" onClick={press("reset")}>
            <b>{intensityPct}%</b>
            <small>Intensity</small>
          </button>
          <button aria-label="More intensity" {...more}>
            <Plus size={22} />
          </button>
        </div>
        <div className="ride-steps">
          <button aria-label="One more minute" onClick={press("left")}>
            <b>+1</b>
            <small>min</small>
          </button>
          {canAdd && (
            <button aria-label="One more interval" onClick={press("again")}>
              <b>+1</b>
              <small>interval</small>
            </button>
          )}
          <button aria-label={inRamp ? "Done" : "Skip interval"} onClick={press("right")}>
            {inRamp ? <Check size={18} /> : <FastForward size={18} />}
            <small>{inRamp ? "Done" : "Skip"}</small>
          </button>
        </div>
        <button
          className={"ride-play " + (ride.isPlaying ? "ride-pause" : "")}
          disabled={ride.releasing}
          onClick={(e) => {
            e.currentTarget.blur(); // Or a key would press it again.
            if (unpaired) ride.settings();
            else press("playPause")();
          }}
        >
          {unpaired ? (
            <Bluetooth size={24} />
          ) : ride.isPlaying ? (
            <Pause size={26} className="fill-current" />
          ) : (
            <Play size={26} className="fill-current" />
          )}
          {unpaired ? "Connect" : ride.isPlaying ? "Pause" : ride.hasPoints ? "Resume" : "Start"}
        </button>
        <button
          className="ride-end"
          onPointerDown={hold.start}
          onPointerUp={hold.cancel}
          onPointerLeave={hold.cancel}
          onPointerCancel={hold.cancel}
          onBlur={hold.cancel}
        >
          <span className="ride-end-fill" style={{ width: hold.progress + "%" }} />
          <span className="relative">Hold to end</span>
        </button>
      </section>
      {mini}
    </div>
  );
}
