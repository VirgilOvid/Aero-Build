// The desktop's ride screen: the target in the middle, what the rider does around
// it, and the workout below. The two bars rest while riding (rideBars.mjs).
// WorkoutHUD.jsx keeps all ride state.
import React from "react";
import { Bluetooth, Check, FastForward, Minus, PictureInPicture2, Pause, Play, Plus, Settings2 } from "lucide-react";
import { title } from "./Desk.jsx";
import { modes } from "./Devices";
import { formatTime, IntervalProfileChart, Key } from "./IntervalProfileChart";
import { meterNames } from "./meters.mjs";
import { requiredMetric } from "./motion.mjs";
import { RidePaused } from "./RidePaused.jsx";
import { controlLabel } from "./shared/controls";
import { Earning } from "./space/Earning.jsx";
import { Flight } from "./space/Flight.jsx";
import { wattsOf } from "./training.mjs";
import { useHeld } from "./useHeld.js";

const Box = ({ label, value, unit, name, color, children, ...rest }) => (
  <div className={"ride-box " + (name || "")} {...rest}>
    <span className="under">{label}</span>
    <b className={String(value).length > (name === "time" ? 5 : 3) ? "long" : ""} style={{ color }}>
      {value}
      {unit && <span> {unit}</span>}
    </b>
    {children}
  </div>
);

export default function DeskRide({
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
  inRamp,
  canAdd,
  unpaired,
  act,
  wide,
  bars,
}) {
  const { state: s, desktop } = hw;
  const { route } = s;
  const less = useHeld(() => act("less"), intensityPct <= 50);
  const more = useHeld(() => act("more"), intensityPct >= 150);
  const measured = requiredMetric(route) === "watts";
  const meter = meterNames[route.watts];
  const match = route.mode === "match";
  const trainer = s.target == null ? "" : `Trainer ${s.target} W` + (match ? `, ${s.matchPhase || "settling"}` : "");
  // Every row stays, also while it is empty. Otherwise the numbers would move the chart.
  const second = measured && (match || (route.mode === "erg" && !!meter));
  const hrZone = s.hr != null && profile.maxHr ? Math.round((s.hr / profile.maxHr) * 100) + "% of max" : "";
  const hrFrom = s.sources.hr && (s.sources.hr === "belt" ? "Strap" : "Trainer");
  const rpmFrom = s.sources.rpm && (s.devices[s.sources.rpm] || s.sources.rpm);
  const noCadence = route.rpm !== "auto" && !s.sources.rpm;
  const soon = ride.isPlaying && partLeft <= 10 && part.next;
  return (
    <div className="desk ride-desk" data-wide={wide || undefined}>
      <div className="ride-frame" data-bars={bars}>
        <header className="line">
          <h1 title={workout.name}>{title(workout)}</h1>
          <span className="pill" data-ready={ride.isPlaying}>
            {modes[route.mode]} · {ride.isPlaying ? "Live" : "Paused"}
          </span>
          <span className="grow ride-prompt" role="status">
            {!ride.isPlaying && message}
          </span>
          <Earning samples={ride.samples} />
          {desktop.open && (
            <button
              type="button"
              className="btn"
              aria-pressed={!!desktop.mediaFocus}
              title={"Switch controls: " + desktop.config.combo}
              onClick={() => window.aero.toggle()}
            >
              {controlLabel(desktop.mediaFocus)}
            </button>
          )}
          {window.aero && (
            <button type="button" className="btn" title="Small window over other apps" onClick={() => act("mini")}>
              <PictureInPicture2 size={17} /> Mini
            </button>
          )}
          <button type="button" className="btn" onClick={ride.settings}>
            <Settings2 size={17} /> Quick settings
          </button>
          <button
            type="button"
            className="btn hold"
            onMouseDown={hold.start}
            onMouseUp={hold.cancel}
            onMouseLeave={hold.cancel}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.repeat) hold.start();
            }}
            onKeyUp={hold.cancel}
            onBlur={hold.cancel}
            onTouchCancel={hold.cancel}
            onTouchStart={hold.start}
            onTouchEnd={hold.cancel}
          >
            <i style={{ width: hold.progress + "%" }} />
            <span>Hold to end</span>
          </button>
        </header>
        <div className="ride-main">
        <RidePaused waiting={waiting} />
        <div className="ride-mid">
          <div className="ride-boxes">
            <Box label={<><Key line="hr" /> Heart rate</>} title={hrFrom} value={s.hr ?? "–"} unit="bpm">
              <span className="under">{hrZone}</span>
            </Box>
            <Box
              name="power"
              label={"Power" + (profile.smoothing > 1 ? `, ${profile.smoothing} s` : "")}
              value={watts ?? "–"}
              unit="W"
              color={ride.isPlaying && watts != null ? lock.color : undefined}
            >
              <span className="under">
                {watts == null ? (measured ? "No power yet" : "Free ride") : measured ? meter || "Trainer" : "No power"}
              </span>
            </Box>
            <Box
              name="target"
              label={
                <>
                  Target <i style={{ "--zone": zone.color }}>{zone.short}</i>
                </>
              }
              value={targetWatts}
              unit="W"
            >
              <span className="lock" aria-hidden="true">
                {ride.isPlaying && <i style={{ left: lock.pos + "%", background: lock.color }} />}
              </span>
              <span className="under" style={{ color: lock.color }}>
                {watts != null && ride.isPlaying && lock.text}
              </span>
            </Box>
            <Box name="time" label={`Step ${part.at} of ${part.of}`} value={formatTime(partLeft)}>
              <span className="under">{part.name}</span>
            </Box>
            <Box label={<><Key line="rpm" /> Cadence</>} title={rpmFrom} value={s.rpm ?? "–"} unit="rpm">
              <span className="under">
                {noCadence ? "Waiting for the sensor" : currentBlock.cadenceTarget && "Target " + currentBlock.cadenceTarget}
              </span>
            </Box>
          </div>
          <div className="ride-sums">
            <button type="button" className="text-btn" title="Show the other time" onClick={onToggleTotal}>
              <strong>{formatTime(remaining ? totalSec - elapsedSec : elapsedSec)}</strong> {remaining ? "left" : "ridden"}
            </button>
            {ends && (
              <span>
                Ends <strong>{ends}</strong>
              </span>
            )}
            <span>
              <strong>{ride.kcal ?? "–"}</strong> kcal
            </span>
            {second && (
              <span title={trainer}>
                {[trainer, meter && ride.tenSecondPower != null && `10 s: ${ride.tenSecondPower} W`].filter(Boolean).join(" · ") || "\u00a0"}
              </span>
            )}
          </div>
        </div>
        <div className="ride-plot">
          <p className={soon ? "soon" : ""}>
            {part.next ? (
              <>
                Next: <b>{wattsOf(part.next, ftp, intensityPct)}</b> for {formatTime(part.next.durationSec)} · {part.next.name}
              </>
            ) : (
              "Last interval"
            )}
          </p>
          <Flight seconds={totalSec} elapsed={elapsedSec} moving={ride.isPlaying} />
          <div>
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
        </div>
        </div>
        <footer>
          <div className="ride-tune" role="group" aria-label="Workout intensity">
            <p>
              Workout intensity
              {intensityPct !== 100 && (
                <button type="button" className="text-btn" onClick={() => act("reset")}>
                  Reset
                </button>
              )}
            </p>
            <div>
              <button type="button" className="btn" aria-label="Less intensity" {...less}>
                <Minus size={22} />
              </button>
              <output>{intensityPct}%</output>
              <button type="button" className="btn" aria-label="More intensity" {...more}>
                <Plus size={22} />
              </button>
            </div>
          </div>
          <button type="button" className="btn go" disabled={ride.releasing} onClick={(e) => {
            e.currentTarget.blur(); // Or Enter would press it again.
            if (unpaired) ride.settings();
            else ride.toggle();
          }}>
            {unpaired ? <Bluetooth size={20} /> : ride.isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
            {unpaired ? "Connect" : ride.isPlaying ? "Pause" : ride.hasPoints ? "Resume" : "Start"}
          </button>
          <div className="ride-tune" role="group" aria-label="Interval">
            <p>Interval</p>
            <div>
              <button type="button" className="btn" onClick={() => act("left")}>
                +1 min
              </button>
              {canAdd && (
                <button type="button" className="btn" onClick={() => act("again")}>
                  +1 interval
                </button>
              )}
              <button type="button" className={inRamp ? "btn main" : "btn"} onClick={() => act("right")}>
                {inRamp ? <Check size={18} /> : <FastForward size={18} />} {inRamp ? "Done" : "Skip"}
              </button>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
