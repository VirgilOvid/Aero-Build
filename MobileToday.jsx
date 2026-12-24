// The Today screen of the Android app: the ride of today, then ways to change it. A
// planned ride gets the room. A suggestion only has it on a day without one.
import React, { useState } from "react";
import { CalendarPlus, Check, Play, Shuffle } from "lucide-react";
import { Sheet } from "./AndroidShell";
import { onDay, Shape, title } from "./Desk.jsx";
import { ftpReason } from "./ftp.mjs";
import { ZONES } from "./IntervalProfileChart";
import { PowerChart } from "./PowerChart.jsx";
import { Group, Row } from "./Menu.jsx";
import { COLORS } from "./space/colors.js";
import { useSpaceOn } from "./space/on.jsx";
import { workoutKcal } from "./training.mjs";

const times = ["Any", "30m", "45m", "60m", "90m"];
const focuses = [
  ["any", "Any"],
  ["recovery", "Recovery"],
  ["endurance", "Endurance"],
  ["sweet", "Sweet spot"],
  ["threshold", "Threshold"],
  ["vo2", "VO2 max"],
];
const readiness = {
  GREEN: "Ready to train",
  YELLOW: "Take it easier today",
  RED: "Rest or ride easy",
};

function Chips({ label, options, value, onSelect }) {
  return (
    <div className="chip-row" role="group" aria-label={label}>
      <span>{label}</span>
      {options.map(([id, name]) => (
        <button key={id} type="button" className="chip" aria-pressed={value === id} onClick={() => onSelect(id)}>
          {name}
        </button>
      ))}
    </div>
  );
}

function Workout({ ride, backup, ftp, mode, onSwap, onChange }) {
  const { workout, original, suggested, done, scale } = ride;
  const zone = ZONES[workout.zone];
  const space = useSpaceOn();
  const kcal = workoutKcal(workout, ftp, scale);
  const facts = [
    [workout.durationMin, "min"],
    [kcal, "kcal"],
    !workout.isRampTest && [workout.level, "level"],
    scale !== 100 && [scale + "%", "power"],
  ].filter(Boolean);
  return (
    <section className="today-hero" style={{ borderColor: zone.color + "45", "--zone": zone.color }}>
      <p style={{ color: zone.color }}>
        {done && !ride.short && <Check size={16} strokeWidth={3} aria-hidden="true" />}
        {original ? "Chosen" : ride.kicker} • {workout.isRampTest ? "FTP test" : zone.name}
      </p>
      <h2>{title(workout)}</h2>
      {space ? (
        <p className="hero-facts">
          {facts.map(([value, unit]) => (
            <span key={unit}>
              <b>{value}</b> {unit}
            </span>
          ))}
        </p>
      ) : (
        <p className="menu-note">
          {workout.durationMin} min • {kcal} kcal
          {!workout.isRampTest && ` • Level ${workout.level}`}
          {scale !== 100 && ` • ${scale}%`}
        </p>
      )}
      <PowerChart intervals={workout.intervals} ftp={ftp} scale={scale} height={160} className="hero-chart" />
      <div className="today-actions">
        <button type="button" className="today-start" onClick={ride.onStart}>
          <Play size={20} fill="currentColor" /> {done ? "Ride again" : `Start • ${mode}`}
        </button>
        {!suggested ? (
          <button type="button" className="round-button" aria-label="Change workout" onClick={onChange}>
            <Shuffle size={20} />
          </button>
        ) : (
          backup && (
            <button type="button" className="round-button" aria-label={"Swap for " + title(backup)} onClick={onSwap}>
              <Shuffle size={20} />
            </button>
          )
        )}
        {suggested && (
          <button type="button" className="round-button" aria-label="Schedule" onClick={ride.onSchedule}>
            <CalendarPlus size={20} />
          </button>
        )}
      </div>
    </section>
  );
}

function RestDay({ kicker, event, next }) {
  return (
    <section className="today-hero today-rest">
      {kicker && <p>{kicker}</p>}
      <h2>{event ? "Event day" : "Rest day"}</h2>
      {next && (
        <>
          <p className="menu-note">
            Next: {onDay(next.key, { weekday: "long" })} • {title(next.workout)}
          </p>
          <Shape workout={next.workout} />
        </>
      )}
    </section>
  );
}

const about = (w, ftp) => `${w.durationMin} min • ${workoutKcal(w, ftp)} kcal • Level ${w.level}`;

/** Another workout for today, or another day for this one. */
function ChangeSheet({ ride, ftp, onAlternatives, onClose }) {
  const { workout, original, planned } = ride;
  const pick = (work) => () => {
    onClose();
    work();
  };
  return (
    <Sheet label="Change workout" onClose={onClose}>
      <div className="menu-rows">
        {original && <Row workout={original} label={title(original)} note={`Planned • ${about(original, ftp)}`} onClick={pick(() => ride.onUse(original))} />}
        {ride.options().map(([note, w]) => (
          <Row key={w.id} workout={w} label={title(w)} note={`${note.replace(/\.$/, "")} • ${about(w, ftp)}`} onClick={pick(() => ride.onUse(w))} />
        ))}
        <Row label="Similar workouts" onClick={pick(() => onAlternatives(workout))} />
        <Row label="Choose from Library" onClick={pick(ride.onLibrary)} />
      </div>
      <div className="menu-rows">
        {planned ? (
          <>
            <Row label="Move to another day" onClick={pick(ride.onMove)} />
            <Row label="Skip today" tone="danger" onClick={pick(ride.onSkip)} />
          </>
        ) : (
          <Row label="Schedule" onClick={pick(ride.onSchedule)} />
        )}
      </div>
    </Sheet>
  );
}

export default function MobileToday({
  ride,
  coach,
  matches,
  suggestion,
  backup,
  profile,
  mode,
  onSwap,
  onMatches,
  onAlternatives,
  onOverride,
  time,
  focus,
  onAdjust,
  load,
  light,
  hasPlan,
  onPlan,
  offerIntervals,
  onConnect,
  findFtp,
  onRampTest,
  onKeepFtp,
  away,
  onShowAway,
  onKeepAway,
  offUntil,
  onBack,
  change,
  onShowChange,
  onKeepPlan,
  newFtp,
  onNewFtp,
  onKeepOldFtp,
}) {
  const ready = readiness[light.state];
  const color = COLORS.ready[light.state];
  // The numbers belong to Intervals.icu. Without it, `load` is false.
  const facts = !load ? [] : [
    ["Fitness", load.ctl],
    ["Fatigue", load.atl],
    ["Form", load.tsb > 0 ? "+" + load.tsb : load.tsb],
    ["Sleep", load.sleepHrs, " h"],
    ["HRV", load.hrv],
    ["Rest HR", load.rhr],
  ].filter(([, value]) => value !== "—");
  const { workout, suggested, rest, planned, hint } = ride;
  const [changing, setChanging] = useState(false);

  return (
    <div className="menus menus-wide">
      <div className="menus">
        {findFtp && (
          <div className="menu-rows">
            <Row label="FTP" note={`${profile.ftp} W is an estimate`} />
            <div className="menu-row">
              <button type="button" className="menu-action" onClick={onRampTest}>
                Ramp test
              </button>
              <button type="button" className="menu-action" onClick={onKeepFtp}>
                Keep {profile.ftp} W
              </button>
            </div>
          </div>
        )}
        {away && (
          <div className="menu-rows">
            <Row label="Ease back in?" note={away} />
            <div className="menu-row">
              <button type="button" className="menu-action" onClick={onShowAway}>
                Show
              </button>
              <button type="button" className="menu-action" onClick={onKeepAway}>
                Keep as is
              </button>
            </div>
          </div>
        )}
        {offUntil && (
          <div className="menu-rows">
            <Row label="Plan paused" note={`Until ${offUntil}`}>
              <button type="button" className="menu-action" onClick={onBack}>
                Resume
              </button>
            </Row>
          </div>
        )}
        {change && (
          <div className="menu-rows">
            <Row label={change.ask} note={change.note} />
            <div className="menu-row">
              <button type="button" className="menu-action" onClick={onShowChange}>
                Show
              </button>
              <button type="button" className="menu-action" onClick={onKeepPlan}>
                Keep as is
              </button>
            </div>
          </div>
        )}
        {newFtp && (
          <div className="menu-rows">
            <Row label={`${newFtp.up ? "Raise" : "Lower"} FTP?`} note={ftpReason(newFtp)} />
            <div className="menu-row">
              <button type="button" className="menu-action" onClick={onNewFtp}>
                Use {newFtp.ftp} W
              </button>
              <button type="button" className="menu-action" onClick={onKeepOldFtp}>
                Keep {profile.ftp} W
              </button>
            </div>
          </div>
        )}
        {workout ? (
          <Workout
            ride={ride}
            backup={backup}
            ftp={profile.ftp}
            mode={mode}
            onSwap={onSwap}
            onChange={() => setChanging(true)}
          />
        ) : rest ? (
          <RestDay kicker={ride.kicker} event={ride.event} next={ride.next} />
        ) : (
          <p className="menu-status">No workout fits</p>
        )}
        {planned && hint && (
          <div className="menu-rows">
            <Row label={hint.label} note={hint.text} onClick={hint.run} />
          </div>
        )}
      </div>
      {changing && workout && (
        <ChangeSheet ride={ride} ftp={profile.ftp} onAlternatives={onAlternatives} onClose={() => setChanging(false)} />
      )}

      <div className="menus">
        <Group title={suggested || (!rest && !workout) ? undefined : "Something else"}>
          <Chips
            label="Time"
            options={times.map((t) => [t, t === "Any" ? t : t.slice(0, -1) + " min"])}
            value={time}
            onSelect={(id) => onAdjust("time", id)}
          />
          <Chips label="Focus" options={focuses} value={focus} onSelect={(id) => onAdjust("focus", id)} />
          {!suggested && suggestion && suggestion.id !== workout?.id && (
            <Row workout={suggestion} label={title(suggestion)} note={about(suggestion, profile.ftp)}>
              <button type="button" className="menu-action" onClick={() => ride.onUse(suggestion)}>
                Choose
              </button>
            </Row>
          )}
          <Row
            label={matches + (matches === 1 ? " match" : " matches")}
            note={coach.summary}
            onClick={onMatches}
          />
          {suggested && <Row label="Similar workouts" onClick={() => onAlternatives(workout)} />}
          {coach.reason && (
            <Row
              label={coach.recovery ? "Easier ride suggested" : "Suggestion ignored"}
              value={coach.recovery ? "Ignore" : "Undo"}
              onClick={onOverride}
            />
          )}
        </Group>
        <Group title={load ? "Readiness" : "Plan"}>
          {load && (
            <Row label={ready} note={light.brief}>
              <i className="zone-dot" style={{ background: color }} />
            </Row>
          )}
          {facts.length > 0 && (
            <dl className="ride-facts">
              {facts.map(([name, value, unit]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>
                    {value}
                    {unit}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {offerIntervals && (
            <Row label="Connect Intervals.icu" note="Adds fitness, sleep and HRV" onClick={onConnect} />
          )}
          <Row label={hasPlan ? "Plan" : "Make a plan"} onClick={onPlan} />
        </Group>
      </div>
    </div>
  );
}
